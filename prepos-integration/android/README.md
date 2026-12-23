# PrepOS Android / Gemma bridge

This Kotlin plugin starter is copied into the existing Plan-X Android package:

`android/app/src/main/java/com/madhyamikfocus/app/ai/GemmaRuntimePlugin.kt`

The JavaScript contract in `src/lib/ai.ts` expects:

- `getStatus()`
- `pickModel()` — opens Android's document picker and copies a `.litertlm` file into app-private storage
- `loadModel({ modelPath? })`
- `unloadModel()`
- `generate({ prompt, systemInstruction?, maxTokens? })`

The integration script also registers the plugin in the existing `MainActivity.java` without removing `StudyAlarm`.

## Host build compatibility starting point

Plan-X was inspected at AGP 8.13.0 / Gradle 8.14.3 / minSdk 24. The integration script adds Kotlin Gradle plugin 2.5.0 and `com.google.ai.edge.litertlm:litertlm-android:0.21.0`. These versions are an initial compatible pairing; the actual Android build must be run and any API/compiler errors fixed.

Official docs:

- https://developers.google.com/edge/litert-lm/android
- https://developers.google.com/edge/litert-lm/models/gemma-4
- https://kotlinlang.org/docs/gradle-configure-project.html

## Model requirement

The plugin only accepts a compatible `.litertlm` artifact. A differently packaged model from a separate app/runner may not load. Do not bundle large weights in the base APK. Import separately, check free space, and use app-private storage.

## Status

The Kotlin source is a starter and has not been compiled or executed against the target Android project. Do not claim the native Gemma feature is operational until Android compilation, model loading and Bengali/English device tests pass.