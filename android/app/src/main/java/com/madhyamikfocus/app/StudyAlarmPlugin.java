package com.madhyamikfocus.app;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "StudyAlarm",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class StudyAlarmPlugin extends Plugin {

    private static final long PREVIEW_MAX_DURATION_MS = 4000L;

    private BroadcastReceiver alarmEventReceiver;
    private MediaPlayer previewPlayer;
    private final Handler previewHandler = new Handler(Looper.getMainLooper());
    private Runnable previewStopRunnable;

    @Override
    public void load() {
        super.load();
        Context appContext = getContext().getApplicationContext();
        AlarmNotificationHelper.ensureNotificationChannels(appContext);
        AlarmNotificationHelper.restoreAlarms(appContext);

        alarmEventReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                if (intent == null) return;
                JSObject payload = buildStatePayload(ctx);
                payload.put(
                    "eventKind",
                    intent.getStringExtra(AlarmNotificationHelper.EXTRA_EVENT_KIND)
                );
                payload.put(
                    "eventAlarmType",
                    intent.getStringExtra(AlarmNotificationHelper.EXTRA_ALARM_TYPE)
                );
                payload.put("title", intent.getStringExtra(AlarmNotificationHelper.EXTRA_TITLE));
                payload.put("body", intent.getStringExtra(AlarmNotificationHelper.EXTRA_BODY));
                notifyListeners("alarmEvent", payload, true);
            }
        };

        IntentFilter filter = new IntentFilter(AlarmNotificationHelper.ACTION_ALARM_EVENT);
        ContextCompat.registerReceiver(
            appContext,
            alarmEventReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        Context context = getContext();
        AlarmNotificationHelper.ensureNotificationChannels(context);
        notifyListeners("alarmStateSynced", buildStatePayload(context), true);
    }

    @Override
    protected void handleOnPause() {
        stopPreviewInternal();
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        stopPreviewInternal();
        if (alarmEventReceiver != null) {
            try {
                getContext().getApplicationContext().unregisterReceiver(alarmEventReceiver);
            } catch (IllegalArgumentException ignored) {}
            alarmEventReceiver = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        call.resolve(buildPermissionPayload(getContext()));
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
                return;
            }
        }
        call.resolve(buildPermissionPayload(getContext()));
    }

    @PermissionCallback
    private void notificationsPermsCallback(PluginCall call) {
        if (call == null) return;
        call.resolve(buildPermissionPayload(getContext()));
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        Context context = getContext();
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            !AlarmNotificationHelper.canScheduleExactAlarms(context)
        ) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            try {
                startActivityForResult(call, intent, "exactAlarmResultCallback");
                return;
            } catch (RuntimeException e) {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + context.getPackageName()));
                try {
                    startActivityForResult(call, fallback, "exactAlarmResultCallback");
                    return;
                } catch (RuntimeException ignored) {
                    // Fall through and resolve current permission state
                }
            }
        }
        call.resolve(buildPermissionPayload(context));
    }

    @ActivityCallback
    private void exactAlarmResultCallback(PluginCall call, ActivityResult result) {
        if (call == null) return;
        call.resolve(buildPermissionPayload(getContext()));
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
        }
        try {
            startActivityForResult(call, intent, "appSettingsResultCallback");
        } catch (RuntimeException e) {
            Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            fallback.setData(Uri.parse("package:" + context.getPackageName()));
            try {
                startActivityForResult(call, fallback, "appSettingsResultCallback");
            } catch (RuntimeException ignored) {
                call.resolve(buildPermissionPayload(context));
            }
        }
    }

    @ActivityCallback
    private void appSettingsResultCallback(PluginCall call, ActivityResult result) {
        if (call == null) return;
        call.resolve(buildPermissionPayload(getContext()));
    }

    @PluginMethod
    public void requestBatteryOptimizationExemption(PluginCall call) {
        Context context = getContext();
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            !AlarmNotificationHelper.isIgnoringBatteryOptimizations(context)
        ) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            try {
                startActivityForResult(call, intent, "batteryOptResultCallback");
                return;
            } catch (RuntimeException e) {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                try {
                    startActivityForResult(call, fallback, "batteryOptResultCallback");
                    return;
                } catch (RuntimeException ignored) {
                    // Fall through and resolve current permission state
                }
            }
        }
        call.resolve(buildPermissionPayload(context));
    }

    @ActivityCallback
    private void batteryOptResultCallback(PluginCall call, ActivityResult result) {
        if (call == null) return;
        call.resolve(buildPermissionPayload(getContext()));
    }

    @PluginMethod
    public void scheduleFocusTimer(PluginCall call) {
        Context context = getContext();
        long triggerAtMillis = call.getData().optLong("triggerAtMillis", 0L);
        int durationSec = Math.max(1, call.getData().optInt("durationSec", 1500));
        String subject = call.getString("subject", "Study");
        String topic = call.getString("topic", "");

        if (triggerAtMillis <= System.currentTimeMillis()) {
            call.reject("triggerAtMillis must be a future timestamp");
            return;
        }

        AlarmNotificationHelper.scheduleFocusTimerAlarm(
            context,
            triggerAtMillis,
            durationSec,
            subject,
            topic
        );

        JSObject ret = buildStatePayload(context);
        ret.put("scheduled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelFocusTimer(PluginCall call) {
        Context context = getContext();
        AlarmNotificationHelper.cancelFocusTimerAlarm(context);
        call.resolve(buildStatePayload(context));
    }

    @PluginMethod
    public void scheduleDailyReminder(PluginCall call) {
        Context context = getContext();
        String time = call.getString("time", "19:00");
        Boolean enabled = call.getBoolean("enabled", true);

        if (Boolean.FALSE.equals(enabled)) {
            AlarmNotificationHelper.cancelDailyReminderAlarm(context);
        } else {
            AlarmNotificationHelper.scheduleDailyReminderAlarm(context, time);
        }

        JSObject ret = buildStatePayload(context);
        ret.put("scheduled", Boolean.TRUE.equals(enabled));
        call.resolve(ret);
    }

    @PluginMethod
    public void dismissAlarm(PluginCall call) {
        Context context = getContext();
        AlarmStore.clearRinging(context);
        context.stopService(new Intent(context, AlarmService.class));
        NotificationManagerCompat nm = NotificationManagerCompat.from(context);
        nm.cancel(AlarmNotificationHelper.NOTIF_ID_FOCUS_ALARM);
        nm.cancel(AlarmNotificationHelper.NOTIF_ID_DAILY_REMINDER);
        nm.cancel(AlarmNotificationHelper.NOTIF_ID_TEST_ALARM);
        call.resolve(buildStatePayload(context));
    }

    @PluginMethod
    public void getAlarmState(PluginCall call) {
        call.resolve(buildStatePayload(getContext()));
    }

    @PluginMethod
    public void markTimerSessionRecorded(PluginCall call) {
        Context context = getContext();
        AlarmStore.markFocusTimerSessionRecorded(context);
        call.resolve(buildStatePayload(context));
    }

    @PluginMethod
    public void syncTaskReminders(PluginCall call) {
        Context context = getContext();
        JSArray tasksArray = call.getArray("tasks");
        List<AlarmStore.ScheduledTaskItem> parsed = new ArrayList<>();
        if (tasksArray != null) {
            for (int i = 0; i < tasksArray.length(); i++) {
                JSONObject obj = tasksArray.optJSONObject(i);
                if (obj == null) continue;
                AlarmStore.ScheduledTaskItem item = new AlarmStore.ScheduledTaskItem();
                item.id = obj.optLong("id", 0L);
                item.title = obj.optString("title", "").trim();
                item.subject = obj.optString("subject", "Study");
                item.date = obj.optString("date", "");
                item.time = obj.optString("time", "");
                item.triggerAtMillis = obj.optLong("triggerAtMillis", 0L);
                if (item.id != 0L && !item.title.isEmpty() && item.triggerAtMillis > 0L) {
                    parsed.add(item);
                }
            }
        }
        AlarmNotificationHelper.syncTaskReminders(context, parsed);
        call.resolve(buildStatePayload(context));
    }

    @PluginMethod
    public void setMotivationalNotifications(PluginCall call) {
        Context context = getContext();
        boolean enabled = !Boolean.FALSE.equals(call.getBoolean("enabled", true));
        AlarmNotificationHelper.setMotivationalEnabledAndSync(context, enabled);
        call.resolve(buildStatePayload(context));
    }

    @PluginMethod
    public void setAlarmSound(PluginCall call) {
        Context context = getContext();
        String soundId = call.getString("soundId", AlarmNotificationHelper.SOUND_CLASSIC_CHIME);
        String customUri = call.getString("customUri", "");
        String customLabel = call.getString("customLabel", "");
        AlarmStore.setAlarmSound(context, soundId, customUri, customLabel);
        call.resolve(buildStatePayload(context));
    }

    @PluginMethod
    public void previewAlarmSound(PluginCall call) {
        Context context = getContext();
        String soundId = call.getString("soundId", AlarmStore.getAlarmSoundId(context));
        String customUri = call.getString("customUri", AlarmStore.getCustomAlarmSoundUri(context));
        Uri primaryUri = AlarmNotificationHelper.resolveAlarmSoundUri(context, soundId, customUri);
        Uri fallbackUri = AlarmNotificationHelper.getBundledAlarmUri(context);

        stopPreviewInternal();
        boolean started = startPreviewPlayer(context, primaryUri);
        if (!started && !primaryUri.equals(fallbackUri)) {
            started = startPreviewPlayer(context, fallbackUri);
        }

        JSObject ret = new JSObject();
        ret.put("playing", started);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopPreviewSound(PluginCall call) {
        stopPreviewInternal();
        JSObject ret = new JSObject();
        ret.put("playing", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickDeviceAlarmSound(PluginCall call) {
        Context context = getContext();
        stopPreviewInternal();

        Intent intent = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALL);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Choose Alarm Sound");

        String existingCustom = AlarmStore.getCustomAlarmSoundUri(context);
        if (existingCustom != null && !existingCustom.trim().isEmpty()) {
            try {
                intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, Uri.parse(existingCustom));
            } catch (RuntimeException ignored) {}
        }

        try {
            startActivityForResult(call, intent, "ringtonePickerCallback");
        } catch (RuntimeException e) {
            JSObject ret = buildStatePayload(context);
            ret.put("picked", false);
            call.resolve(ret);
        }
    }

    @ActivityCallback
    @SuppressWarnings("deprecation")
    private void ringtonePickerCallback(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Context context = getContext();
        Intent data = result != null ? result.getData() : null;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || data == null) {
            JSObject ret = buildStatePayload(context);
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }

        Uri pickedUri;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pickedUri = data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri.class);
        } else {
            pickedUri = data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
        }

        if (pickedUri == null) {
            JSObject ret = buildStatePayload(context);
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }

        String label = "Custom Phone Ringtone";
        try {
            Ringtone ringtone = RingtoneManager.getRingtone(context, pickedUri);
            if (ringtone != null) {
                String title = ringtone.getTitle(context);
                if (title != null && !title.trim().isEmpty()) {
                    label = title.trim();
                }
            }
        } catch (RuntimeException ignored) {}

        AlarmStore.setAlarmSound(
            context,
            AlarmNotificationHelper.SOUND_DEVICE_CUSTOM,
            pickedUri.toString(),
            label
        );
        JSObject ret = buildStatePayload(context);
        ret.put("picked", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testAlarm(PluginCall call) {
        Context context = getContext();
        stopPreviewInternal();
        int delaySeconds = Math.max(2, call.getData().optInt("delaySeconds", 5));
        String mode = call.getString("mode", "alarm");
        long triggerAt = AlarmNotificationHelper.scheduleTestAlarm(context, delaySeconds, mode);
        JSObject ret = buildStatePayload(context);
        ret.put("testTriggerAtMillis", triggerAt);
        call.resolve(ret);
    }

    private boolean startPreviewPlayer(Context context, Uri uri) {
        if (uri == null) return false;
        MediaPlayer player = new MediaPlayer();
        try {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            player.setAudioAttributes(attrs);
            player.setDataSource(context.getApplicationContext(), uri);
            player.setLooping(false);
            player.setOnCompletionListener(mp -> stopPreviewInternal());
            player.prepare();
            player.start();
            previewPlayer = player;

            previewStopRunnable = () -> stopPreviewInternal();
            previewHandler.postDelayed(previewStopRunnable, PREVIEW_MAX_DURATION_MS);
            return true;
        } catch (Exception e) {
            try {
                player.release();
            } catch (Exception ignored) {}
            return false;
        }
    }

    private void stopPreviewInternal() {
        if (previewStopRunnable != null) {
            previewHandler.removeCallbacks(previewStopRunnable);
            previewStopRunnable = null;
        }
        if (previewPlayer != null) {
            try {
                if (previewPlayer.isPlaying()) {
                    previewPlayer.stop();
                }
            } catch (Exception ignored) {}
            try {
                previewPlayer.release();
            } catch (Exception ignored) {}
            previewPlayer = null;
        }
    }

    private JSObject buildPermissionPayload(Context context) {
        JSObject obj = new JSObject();
        obj.put("isNative", true);
        obj.put("sdkInt", Build.VERSION.SDK_INT);
        obj.put("notificationsGranted", AlarmNotificationHelper.areNotificationsEnabled(context));
        obj.put("exactAlarmGranted", AlarmNotificationHelper.canScheduleExactAlarms(context));
        obj.put(
            "batteryOptimizationIgnored",
            AlarmNotificationHelper.isIgnoringBatteryOptimizations(context)
        );
        return obj;
    }

    private JSObject buildStatePayload(Context context) {
        JSObject obj = buildPermissionPayload(context);
        obj.put("timerActive", AlarmStore.isFocusTimerActive(context));
        obj.put("timerTriggerAt", AlarmStore.getFocusTimerTriggerAt(context));
        obj.put("timerDurationSec", AlarmStore.getFocusTimerDurationSec(context));
        obj.put("timerSubject", AlarmStore.getFocusTimerSubject(context));
        obj.put("timerTopic", AlarmStore.getFocusTimerTopic(context));
        obj.put("timerFired", AlarmStore.isFocusTimerFired(context));
        obj.put("timerFiredAt", AlarmStore.getFocusTimerFiredAt(context));
        obj.put("timerSessionRecorded", AlarmStore.isFocusTimerSessionRecorded(context));

        obj.put("reminderEnabled", AlarmStore.isDailyReminderEnabled(context));
        obj.put("reminderTime", AlarmStore.getDailyReminderTime(context));
        obj.put("reminderNextTriggerAt", AlarmStore.getDailyReminderNextTriggerAt(context));

        obj.put("motivationalEnabled", AlarmStore.isMotivationalEnabled(context));
        obj.put("motivationalNextTriggerAt", AlarmStore.getMotivationalNextTriggerAt(context));
        obj.put("scheduledTaskCount", AlarmStore.getScheduledTasks(context).size());

        obj.put("ringingActive", AlarmStore.isRingingActive(context));
        obj.put("ringingType", AlarmStore.getRingingType(context));
        obj.put("ringingTitle", AlarmStore.getRingingTitle(context));
        obj.put("ringingBody", AlarmStore.getRingingBody(context));

        obj.put("alarmSoundId", AlarmStore.getAlarmSoundId(context));
        obj.put("customAlarmSoundUri", AlarmStore.getCustomAlarmSoundUri(context));
        obj.put("customAlarmSoundLabel", AlarmStore.getCustomAlarmSoundLabel(context));
        return obj;
    }
}
