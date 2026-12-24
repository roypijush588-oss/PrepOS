package com.madhyamikfocus.app.ai

import android.app.Activity
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors

/**
 * Android-only on-device model bridge for PrepOS.
 * Model files are selected by Android's Storage Access Framework and copied into
 * app-private storage. Nothing is uploaded and the model is never bundled in the APK.
 *
 * NOTE: Validate this plugin against the exact LiteRT-LM and Kotlin versions selected
 * in the host Plan-X Android project before calling the integration production-ready.
 */
@CapacitorPlugin(name = "GemmaRuntime")
class GemmaRuntimePlugin : Plugin() {
    private val worker = Executors.newSingleThreadExecutor()
    @Volatile private var engine: Engine? = null
    @Volatile private var conversation: Conversation? = null
    @Volatile private var loadedModelName: String? = null
    @Volatile private var isLoading: Boolean = false

    private val prefs by lazy { context.getSharedPreferences("prepos_gemma", 0) }
    private val savedPathKey = "model_path"

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val path = prefs.getString(savedPathKey, null)
        val file = path?.let(::File)
        val loaded = engine != null && conversation != null
        call.resolve(
            JSObject()
                .put("available", true)
                .put("loaded", loaded)
                .put("modelName", loadedModelName ?: file?.name)
                .put("modelPath", file?.absolutePath)
                .put("modelSizeBytes", file?.takeIf { it.exists() }?.length())
                .put("message", when {
                    isLoading -> "Loading the local model…"
                    loaded -> "Local model is loaded."
                    file == null || !file.exists() -> "Choose a compatible .litertlm model file."
                    else -> "Model file is imported. Tap Load model to initialize it."
                })
        )
    }

    @PluginMethod
    fun pickModel(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/octet-stream", "application/x-binary", "*/*"))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivityForResult(call, intent, "handleModelPickerResult")
    }

    @ActivityCallback
    private fun handleModelPickerResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.reject("Model selection was cancelled.")
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            call.reject("Android did not return a model file.")
            return
        }
        worker.execute {
            try {
                val displayName = queryDisplayName(uri) ?: "prepos-model.litertlm"
                if (!displayName.endsWith(".litertlm", ignoreCase = true)) {
                    call.reject("Unsupported file. Select a compatible .litertlm model artifact.")
                    return@execute
                }
                val destinationDir = File(context.filesDir, "prepos-models")
                if (!destinationDir.exists() && !destinationDir.mkdirs()) {
                    call.reject("Could not create private model storage.")
                    return@execute
                }
                val declaredSize = queryDisplaySize(uri)
                if (declaredSize > 0L && destinationDir.usableSpace > 0L && declaredSize + (128L * 1024L * 1024L) > destinationDir.usableSpace) {
                    call.reject("Not enough free storage on this device to import this model file.")
                    return@execute
                }
                val safeName = displayName.replace(Regex("[^A-Za-z0-9._-]"), "_")
                val destination = File(destinationDir, safeName)
                val temporary = File(destinationDir, "$safeName.importing")
                context.contentResolver.openInputStream(uri)?.use { input ->
                    FileOutputStream(temporary).use { output -> input.copyTo(output, bufferSize = 1024 * 1024) }
                } ?: throw IllegalStateException("Android could not read the selected file.")
                if (!temporary.renameTo(destination)) {
                    temporary.copyTo(destination, overwrite = true)
                    temporary.delete()
                }
                prefs.edit().putString(savedPathKey, destination.absolutePath).apply()
                call.resolve(
                    JSObject()
                        .put("modelPath", destination.absolutePath)
                        .put("modelName", destination.name)
                        .put("sizeBytes", destination.length())
                )
            } catch (error: Exception) {
                call.reject(error.message ?: "Could not import the selected model file.", error)
            }
        }
    }

    private fun queryDisplayName(uri: Uri): String? {
        var cursor: Cursor? = null
        return try {
            cursor = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            if (cursor != null && cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0) cursor.getString(index) else null
            } else null
        } finally {
            cursor?.close()
        }
    }

    private fun queryDisplaySize(uri: Uri): Long {
        var cursor: Cursor? = null
        return try {
            cursor = context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)
            if (cursor != null && cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (index >= 0 && !cursor.isNull(index)) cursor.getLong(index) else -1L
            } else -1L
        } catch (_: Throwable) {
            -1L
        } finally {
            cursor?.close()
        }
    }

    @PluginMethod
    fun loadModel(call: PluginCall) {
        val requestedPath = call.getString("modelPath")?.trim().orEmpty()
        val modelPath = requestedPath.ifBlank { prefs.getString(savedPathKey, null).orEmpty() }
        if (modelPath.isBlank()) {
            call.reject("Import a compatible .litertlm model file first.")
            return
        }
        val modelFile = File(modelPath)
        if (!modelFile.exists() || !modelFile.isFile || !modelFile.canRead()) {
            call.reject("The selected model file does not exist or cannot be read.")
            return
        }
        if (!modelFile.name.endsWith(".litertlm", ignoreCase = true)) {
            call.reject("This runtime expects a compatible .litertlm model artifact.")
            return
        }

        isLoading = true
        worker.execute {
            var nextEngine: Engine? = null
            try {
                // Free old resources before opening a second multi-gigabyte model.
                try { conversation?.close() } catch (_: Throwable) { }
                try { engine?.close() } catch (_: Throwable) { }
                conversation = null
                engine = null

                nextEngine = Engine(
                    EngineConfig(
                        modelPath = modelFile.absolutePath,
                        backend = Backend.CPU(),
                        visionBackend = Backend.CPU(),
                        cacheDir = context.cacheDir.absolutePath
                    )
                )
                // LiteRT-LM initialization is deliberately off the Android main thread.
                nextEngine.initialize()
                val nextConversation = nextEngine.createConversation(
                    ConversationConfig(
                        systemInstruction = Contents.of(
                            "You are PrepOS, a careful, age-appropriate WBBSE Class 10 study tutor. " +
                                "Explain concepts clearly in the requested language. Do not invent textbook facts, " +
                                "exam guarantees or citations. Ask for source context when needed."
                        )
                    )
                )

                conversation = nextConversation
                engine = nextEngine
                loadedModelName = modelFile.name
                prefs.edit().putString(savedPathKey, modelFile.absolutePath).apply()
                call.resolve(
                    JSObject()
                        .put("available", true)
                        .put("loaded", true)
                        .put("modelName", loadedModelName)
                        .put("modelPath", modelFile.absolutePath)
                        .put("modelSizeBytes", modelFile.length())
                        .put("message", "Local model loaded successfully.")
                )
            } catch (error: Exception) {
                try { nextEngine?.close() } catch (_: Throwable) { }
                call.reject(error.message ?: "Could not initialize the local model.", error)
            } finally {
                isLoading = false
            }
        }
    }

    @PluginMethod
    fun unloadModel(call: PluginCall) {
        worker.execute {
            try { conversation?.close() } catch (_: Throwable) { }
            try { engine?.close() } catch (_: Throwable) { }
            conversation = null
            engine = null
            loadedModelName = null
            call.resolve(
                JSObject()
                    .put("available", true)
                    .put("loaded", false)
                    .put("modelName", prefs.getString(savedPathKey, null)?.let { File(it).name })
                    .put("message", "Local model unloaded. The imported file is kept on this device.")
            )
        }
    }

    @PluginMethod
    fun generate(call: PluginCall) {
        val prompt = call.getString("prompt")?.trim().orEmpty()
        val systemInstruction = call.getString("systemInstruction")?.trim().orEmpty()
        val requestedMaxTokens = call.getInt("maxTokens") ?: 700
        val safeMaxTokens = requestedMaxTokens.coerceIn(64, 2400)
        val imageBase64 = call.getString("imageBase64")?.trim().orEmpty()
        if (prompt.isBlank()) {
            call.reject("prompt is required.")
            return
        }
        worker.execute {
            var tempImage: File? = null
            try {
                val activeConversation = conversation
                if (activeConversation == null) {
                    call.reject("No local model is loaded. Import and load a compatible .litertlm file first.")
                    return@execute
                }
                val fullPrompt = buildString {
                    if (systemInstruction.isNotBlank()) {
                        append("Tutor instructions:\n")
                        append(systemInstruction)
                        append("\n\n")
                    }
                    append(prompt)
                }
                val response = if (imageBase64.isNotBlank()) {
                    // Multimodal turn: Gemma 4 E2B-IT accepts an image together with the text prompt.
                    val imageFile = saveBase64Image(imageBase64)
                    tempImage = imageFile
                    activeConversation.sendMessage(
                        Contents.of(
                            Content.ImageFile(imageFile.absolutePath),
                            Content.Text(fullPrompt)
                        )
                    )
                } else {
                    activeConversation.sendMessage(
                        text = fullPrompt,
                        maxOutputToken = safeMaxTokens
                    )
                }
                val responseText = response.contents.contents
                    .filterIsInstance<Content.Text>()
                    .joinToString(separator = "") { it.text }
                    .ifBlank { response.toString() }
                call.resolve(JSObject().put("text", responseText))
            } catch (error: Exception) {
                call.reject(error.message ?: "Local generation failed.", error)
            } finally {
                try { tempImage?.delete() } catch (_: Throwable) { }
            }
        }
    }

    private fun saveBase64Image(imageBase64: String): File {
        val cleaned = imageBase64.substringAfter("base64,", imageBase64).replace("\\s".toRegex(), "")
        val extension = if (imageBase64.startsWith("data:image/png", ignoreCase = true)) "png" else "jpg"
        val bytes = android.util.Base64.decode(cleaned, android.util.Base64.DEFAULT)
        val imageFile = File(context.cacheDir, "prepos-input-${System.currentTimeMillis()}.$extension")
        FileOutputStream(imageFile).use { output -> output.write(bytes) }
        return imageFile
    }

    override fun handleOnDestroy() {
        try { conversation?.close() } catch (_: Throwable) { }
        try { engine?.close() } catch (_: Throwable) { }
        conversation = null
        engine = null
        worker.shutdown()
        super.handleOnDestroy()
    }
}