package com.madhyamikfocus.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

public final class AlarmNotificationHelper {

    public static final String CHANNEL_FOCUS_ALARM = "madhyamik_focus_timer_alarm";
    public static final String CHANNEL_DAILY_REMINDER = "madhyamik_daily_study_reminder";
    public static final String CHANNEL_TASK_REMINDER = "madhyamik_task_reminders";
    public static final String CHANNEL_MOTIVATIONAL = "madhyamik_motivational_reminders";

    public static final int NOTIF_ID_FOCUS_ALARM = 4101;
    public static final int NOTIF_ID_DAILY_REMINDER = 4102;
    public static final int NOTIF_ID_TEST_ALARM = 4103;
    public static final int NOTIF_ID_MOTIVATIONAL = 4104;
    public static final int NOTIF_ID_TASK_BASE = 7000;

    public static final int REQ_CODE_FOCUS_ALARM = 5101;
    public static final int REQ_CODE_DAILY_REMINDER = 5102;
    public static final int REQ_CODE_TEST_ALARM = 5103;
    public static final int REQ_CODE_MOTIVATIONAL = 5104;
    public static final int REQ_CODE_TEST_TASK = 5105;
    public static final int REQ_CODE_TEST_MOTIVATIONAL = 5106;

    public static final String ACTION_TRIGGER_ALARM = "com.madhyamikfocus.app.ACTION_TRIGGER_ALARM";
    public static final String ACTION_DISMISS_ALARM = "com.madhyamikfocus.app.ACTION_DISMISS_ALARM";
    public static final String ACTION_ALARM_EVENT = "com.madhyamikfocus.app.ACTION_ALARM_EVENT";

    public static final String EXTRA_ALARM_TYPE = "alarm_type";
    public static final String EXTRA_SUBJECT = "alarm_subject";
    public static final String EXTRA_TOPIC = "alarm_topic";
    public static final String EXTRA_DURATION_SEC = "alarm_duration_sec";
    public static final String EXTRA_TITLE = "alarm_title";
    public static final String EXTRA_BODY = "alarm_body";
    public static final String EXTRA_NOTIF_ID = "alarm_notif_id";
    public static final String EXTRA_EVENT_KIND = "event_kind";
    public static final String EXTRA_FROM_ALARM = "from_alarm";
    public static final String EXTRA_TASK_ID = "task_id";
    public static final String EXTRA_TASK_TIME = "task_time";

    public static final String ALARM_TYPE_FOCUS = "focus_timer";
    public static final String ALARM_TYPE_REMINDER = "daily_reminder";
    public static final String ALARM_TYPE_TEST = "test_alarm";
    public static final String ALARM_TYPE_TASK = "task_reminder";
    public static final String ALARM_TYPE_MOTIVATIONAL = "motivational_reminder";
    public static final String ALARM_TYPE_TEST_TASK = "test_task_reminder";
    public static final String ALARM_TYPE_TEST_MOTIVATIONAL = "test_motivational";

    public static final String SOUND_CLASSIC_CHIME = "classic_chime";
    public static final String SOUND_RADAR_PULSE = "radar_pulse";
    public static final String SOUND_SUNRISE_MARIMBA = "sunrise_marimba";
    public static final String SOUND_CRYSTAL_BELL = "crystal_bell";
    public static final String SOUND_DIGITAL_BEEP = "digital_beep";
    public static final String SOUND_GALAXY_HARP = "galaxy_harp";
    public static final String SOUND_DEVICE_DEFAULT = "device_default";
    public static final String SOUND_DEVICE_CUSTOM = "device_custom";

    public static final long[] VIBRATION_PATTERN = new long[] { 0, 500, 250, 500, 250, 700 };
    public static final long[] REMINDER_VIBRATION_PATTERN = new long[] { 0, 350, 180, 350 };

    private static final long MIN_MOTIVATIONAL_GAP_MS = 48L * 60L * 60L * 1000L;

    private static final String[] MOTIVATIONAL_MESSAGES = new String[] {
        "Your hard work today builds your success tomorrow.",
        "One chapter at a time. One step closer to your goal.",
        "Stay focused. Your future self will thank you.",
        "Small progress every day leads to big achievements.",
        "Believe in yourself. Keep moving forward!",
        "Consistency is the key to success.",
        "Every solved problem makes exam day easier.",
        "Stay steady today—your Madhyamik preparation is adding up.",
        "Focus on progress, not perfection. Keep going!",
        "A focused hour today saves hours of stress later.",
        "Discipline beats last-minute cramming every time.",
        "Trust your daily routine and keep showing up."
    };

    private AlarmNotificationHelper() {}

    private static Uri rawResourceUri(Context context, int rawResId) {
        return Uri.parse(
            ContentResolver.SCHEME_ANDROID_RESOURCE +
            "://" +
            context.getPackageName() +
            "/" +
            rawResId
        );
    }

    public static Uri getBundledAlarmUri(Context context) {
        return rawResourceUri(context, R.raw.alarm_classic_chime);
    }

    public static Uri getDefaultSystemAlarmUri(Context context) {
        Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (alarmUri != null) return alarmUri;
        Uri notifUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (notifUri != null) return notifUri;
        Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        if (ringUri != null) return ringUri;
        return getBundledAlarmUri(context);
    }

    public static Uri resolveAlarmSoundUri(Context context, String soundId, String customUri) {
        String id = soundId != null ? soundId : SOUND_CLASSIC_CHIME;
        switch (id) {
            case SOUND_DEVICE_DEFAULT:
                return getDefaultSystemAlarmUri(context);
            case SOUND_DEVICE_CUSTOM:
                if (customUri != null && !customUri.trim().isEmpty()) {
                    try {
                        return Uri.parse(customUri.trim());
                    } catch (RuntimeException ignored) {
                        // Fall through to bundled alarm
                    }
                }
                return getBundledAlarmUri(context);
            case SOUND_RADAR_PULSE:
                return rawResourceUri(context, R.raw.alarm_radar_pulse);
            case SOUND_SUNRISE_MARIMBA:
                return rawResourceUri(context, R.raw.alarm_sunrise_marimba);
            case SOUND_CRYSTAL_BELL:
                return rawResourceUri(context, R.raw.alarm_crystal_bell);
            case SOUND_DIGITAL_BEEP:
                return rawResourceUri(context, R.raw.alarm_digital_beep);
            case SOUND_GALAXY_HARP:
                return rawResourceUri(context, R.raw.alarm_galaxy_harp);
            case SOUND_CLASSIC_CHIME:
            default:
                return rawResourceUri(context, R.raw.alarm_classic_chime);
        }
    }

    public static Uri getAlarmSoundUri(Context context) {
        return resolveAlarmSoundUri(
            context,
            AlarmStore.getAlarmSoundId(context),
            AlarmStore.getCustomAlarmSoundUri(context)
        );
    }

    public static Uri getNotificationSoundUri(Context context) {
        Uri notifUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (notifUri != null) return notifUri;
        Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (alarmUri != null) return alarmUri;
        return getBundledAlarmUri(context);
    }

    public static void ensureNotificationChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }

        AudioAttributes alarmAudioAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        AudioAttributes notifAudioAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        Uri alarmSound = getAlarmSoundUri(context);
        Uri notifSound = getNotificationSoundUri(context);

        if (nm.getNotificationChannel(CHANNEL_FOCUS_ALARM) == null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_FOCUS_ALARM,
                "Focus Timer Alarms",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Exact alarms with sound and vibration when focus sessions end.");
            ch.enableVibration(true);
            ch.setVibrationPattern(VIBRATION_PATTERN);
            ch.enableLights(true);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setSound(alarmSound, alarmAudioAttrs);
            ch.setBypassDnd(true);
            nm.createNotificationChannel(ch);
        }

        if (nm.getNotificationChannel(CHANNEL_DAILY_REMINDER) == null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_DAILY_REMINDER,
                "Daily Study Reminders",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Daily scheduled study reminder alarms with sound and vibration.");
            ch.enableVibration(true);
            ch.setVibrationPattern(VIBRATION_PATTERN);
            ch.enableLights(true);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setSound(alarmSound, alarmAudioAttrs);
            nm.createNotificationChannel(ch);
        }

        if (nm.getNotificationChannel(CHANNEL_TASK_REMINDER) == null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_TASK_REMINDER,
                "Scheduled Study Tasks",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Notifications at the scheduled time of each study task.");
            ch.enableVibration(true);
            ch.setVibrationPattern(REMINDER_VIBRATION_PATTERN);
            ch.enableLights(true);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setSound(notifSound, notifAudioAttrs);
            nm.createNotificationChannel(ch);
        }

        if (nm.getNotificationChannel(CHANNEL_MOTIVATIONAL) == null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_MOTIVATIONAL,
                "Study Motivation",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Occasional motivational encouragement (2-3 times per week).");
            ch.enableVibration(true);
            ch.setVibrationPattern(REMINDER_VIBRATION_PATTERN);
            ch.enableLights(true);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setSound(notifSound, notifAudioAttrs);
            nm.createNotificationChannel(ch);
        }
    }

    public static boolean areNotificationsEnabled(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return (
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            );
        }
        return true;
    }

    public static boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            return am != null && am.canScheduleExactAlarms();
        }
        return true;
    }

    public static boolean isIgnoringBatteryOptimizations(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        }
        return true;
    }

    public static String formatTime12Hour(String hhmm) {
        if (hhmm == null || !hhmm.matches("^\\d{1,2}:\\d{2}$")) {
            return hhmm != null ? hhmm : "";
        }
        String[] parts = hhmm.split(":");
        try {
            int h = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]);
            String amPm = h >= 12 ? "PM" : "AM";
            int h12 = h % 12;
            if (h12 == 0) h12 = 12;
            return h12 + ":" + String.format(java.util.Locale.US, "%02d", m) + " " + amPm;
        } catch (NumberFormatException e) {
            return hhmm;
        }
    }

    public static long computeNextDailyTriggerMillis(String hhmm, long nowMillis) {
        int hour = 19;
        int minute = 0;
        if (hhmm != null && hhmm.matches("^\\d{1,2}:\\d{2}$")) {
            String[] parts = hhmm.split(":");
            try {
                int h = Integer.parseInt(parts[0]);
                int m = Integer.parseInt(parts[1]);
                if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
                    hour = h;
                    minute = m;
                }
            } catch (NumberFormatException ignored) {}
        }
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(nowMillis);
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= nowMillis + 1000L) {
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }
        return cal.getTimeInMillis();
    }

    public static void scheduleFocusTimerAlarm(
        Context context,
        long triggerAtMillis,
        int durationSec,
        String subject,
        String topic
    ) {
        ensureNotificationChannels(context);
        AlarmStore.saveFocusTimer(context, triggerAtMillis, durationSec, subject, topic);

        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        intent.putExtra(EXTRA_ALARM_TYPE, ALARM_TYPE_FOCUS);
        intent.putExtra(EXTRA_DURATION_SEC, durationSec);
        intent.putExtra(EXTRA_SUBJECT, subject != null ? subject : "Study");
        intent.putExtra(EXTRA_TOPIC, topic != null ? topic : "");

        scheduleExactAlarm(context, REQ_CODE_FOCUS_ALARM, triggerAtMillis, intent, true);
    }

    public static void cancelFocusTimerAlarm(Context context) {
        AlarmStore.clearFocusTimer(context);
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        cancelPendingAlarm(context, REQ_CODE_FOCUS_ALARM, intent);
    }

    public static long scheduleDailyReminderAlarm(Context context, String hhmm) {
        ensureNotificationChannels(context);
        String cleanTime = (hhmm != null && hhmm.matches("^\\d{1,2}:\\d{2}$")) ? hhmm : "19:00";
        long nextTrigger = computeNextDailyTriggerMillis(cleanTime, System.currentTimeMillis());
        AlarmStore.saveDailyReminder(context, true, cleanTime, nextTrigger);

        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        intent.putExtra(EXTRA_ALARM_TYPE, ALARM_TYPE_REMINDER);

        scheduleExactAlarm(context, REQ_CODE_DAILY_REMINDER, nextTrigger, intent, true);
        return nextTrigger;
    }

    public static void cancelDailyReminderAlarm(Context context) {
        String current = AlarmStore.getDailyReminderTime(context);
        AlarmStore.saveDailyReminder(context, false, current, 0L);
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        cancelPendingAlarm(context, REQ_CODE_DAILY_REMINDER, intent);
    }

    public static int getTaskNotifId(int requestCode) {
        return NOTIF_ID_TASK_BASE + Math.abs(requestCode % 50000);
    }

    public static synchronized void syncTaskReminders(
        Context context,
        List<AlarmStore.ScheduledTaskItem> incomingTasks
    ) {
        ensureNotificationChannels(context);
        long now = System.currentTimeMillis();

        List<AlarmStore.ScheduledTaskItem> previous = AlarmStore.getScheduledTasks(context);
        Map<Long, AlarmStore.ScheduledTaskItem> prevById = new HashMap<>();
        for (AlarmStore.ScheduledTaskItem item : previous) {
            prevById.put(item.id, item);
        }

        Set<Long> activeIds = new HashSet<>();
        List<AlarmStore.ScheduledTaskItem> nextSaved = new ArrayList<>();

        for (AlarmStore.ScheduledTaskItem incoming : incomingTasks) {
            if (incoming.triggerAtMillis <= now + 500L) {
                continue;
            }
            activeIds.add(incoming.id);
            AlarmStore.ScheduledTaskItem existing = prevById.get(incoming.id);
            int reqCode = (existing != null && existing.requestCode >= 60000)
                ? existing.requestCode
                : AlarmStore.allocateTaskRequestCode(context);
            incoming.requestCode = reqCode;
            scheduleSingleTaskAlarm(context, incoming);
            nextSaved.add(incoming);
        }

        for (AlarmStore.ScheduledTaskItem oldItem : previous) {
            if (!activeIds.contains(oldItem.id)) {
                cancelTaskAlarm(context, oldItem.requestCode);
            }
        }

        AlarmStore.saveScheduledTasks(context, nextSaved);
    }

    private static void scheduleSingleTaskAlarm(Context context, AlarmStore.ScheduledTaskItem item) {
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        intent.putExtra(EXTRA_ALARM_TYPE, ALARM_TYPE_TASK);
        intent.putExtra(EXTRA_TASK_ID, item.id);
        intent.putExtra(EXTRA_TITLE, item.title);
        intent.putExtra(EXTRA_SUBJECT, item.subject);
        intent.putExtra(EXTRA_TASK_TIME, item.time);
        intent.putExtra(EXTRA_NOTIF_ID, getTaskNotifId(item.requestCode));

        scheduleExactAlarm(context, item.requestCode, item.triggerAtMillis, intent, true);
    }

    public static void cancelTaskAlarm(Context context, int requestCode) {
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        cancelPendingAlarm(context, requestCode, intent);
        NotificationManagerCompat.from(context).cancel(getTaskNotifId(requestCode));
    }

    public static long scheduleMotivationalReminder(Context context, boolean forceReschedule) {
        ensureNotificationChannels(context);
        if (!AlarmStore.isMotivationalEnabled(context)) {
            cancelMotivationalAlarmOnly(context);
            return 0L;
        }

        long now = System.currentTimeMillis();
        long existingNext = AlarmStore.getMotivationalNextTriggerAt(context);
        if (!forceReschedule && existingNext > now + 60_000L) {
            scheduleMotivationalIntent(context, existingNext);
            return existingNext;
        }

        int cycle = AlarmStore.getMotivationalCycleIndex(context);
        // Alternating 2-day and 3-day cadence (~2.8 motivational notifications per week)
        int daysAhead = (cycle % 2 == 0) ? 2 : 3;
        int targetHour = (cycle % 2 == 0) ? 10 : 17;
        int targetMinute = (cycle % 2 == 0) ? 30 : 30;

        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(now);
        cal.add(Calendar.DAY_OF_MONTH, daysAhead);
        cal.set(Calendar.HOUR_OF_DAY, targetHour);
        cal.set(Calendar.MINUTE, targetMinute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        long lastSent = AlarmStore.getMotivationalLastSentAt(context);
        while (cal.getTimeInMillis() <= now + 60_000L ||
               (lastSent > 0L && (cal.getTimeInMillis() - lastSent) < MIN_MOTIVATIONAL_GAP_MS)) {
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }

        long nextTrigger = cal.getTimeInMillis();
        AlarmStore.setMotivationalNextTriggerAt(context, nextTrigger);
        scheduleMotivationalIntent(context, nextTrigger);
        return nextTrigger;
    }

    private static void scheduleMotivationalIntent(Context context, long triggerAtMillis) {
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        intent.putExtra(EXTRA_ALARM_TYPE, ALARM_TYPE_MOTIVATIONAL);
        scheduleExactAlarm(context, REQ_CODE_MOTIVATIONAL, triggerAtMillis, intent, false);
    }

    public static void setMotivationalEnabledAndSync(Context context, boolean enabled) {
        AlarmStore.setMotivationalEnabled(context, enabled);
        if (enabled) {
            scheduleMotivationalReminder(context, false);
        } else {
            cancelMotivationalAlarmOnly(context);
        }
    }

    private static void cancelMotivationalAlarmOnly(Context context) {
        AlarmStore.setMotivationalNextTriggerAt(context, 0L);
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);
        cancelPendingAlarm(context, REQ_CODE_MOTIVATIONAL, intent);
    }

    public static String pickNextMotivationalMessage(Context context) {
        List<Integer> recent = AlarmStore.getMotivationalRecentIndices(context);
        List<Integer> candidates = new ArrayList<>();
        for (int i = 0; i < MOTIVATIONAL_MESSAGES.length; i++) {
            if (!recent.contains(i)) {
                candidates.add(i);
            }
        }
        if (candidates.isEmpty()) {
            for (int i = 0; i < MOTIVATIONAL_MESSAGES.length; i++) {
                candidates.add(i);
            }
        }
        int chosen = candidates.get(new Random().nextInt(candidates.size()));
        AlarmStore.addMotivationalRecentIndex(context, chosen, 6);
        return MOTIVATIONAL_MESSAGES[chosen];
    }

    public static long scheduleTestAlarm(Context context, int delaySeconds, String mode) {
        ensureNotificationChannels(context);
        long triggerAtMillis = System.currentTimeMillis() + Math.max(2, delaySeconds) * 1000L;
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(ACTION_TRIGGER_ALARM);

        if ("task".equals(mode)) {
            intent.putExtra(EXTRA_ALARM_TYPE, ALARM_TYPE_TEST_TASK);
            intent.putExtra(EXTRA_TITLE, "History Chapter 3");
            intent.putExtra(EXTRA_TASK_TIME, "18:00");
            scheduleExactAlarm(context, REQ_CODE_TEST_TASK, triggerAtMillis, intent, true);
        } else if ("motivational".equals(mode)) {
            intent.putExtra(EXTRA_ALARM_TYPE, ALARM_TYPE_TEST_MOTIVATIONAL);
            scheduleExactAlarm(context, REQ_CODE_TEST_MOTIVATIONAL, triggerAtMillis, intent, true);
        } else {
            intent.putExtra(EXTRA_ALARM_TYPE, ALARM_TYPE_TEST);
            scheduleExactAlarm(context, REQ_CODE_TEST_ALARM, triggerAtMillis, intent, true);
        }
        return triggerAtMillis;
    }

    private static void scheduleExactAlarm(
        Context context,
        int requestCode,
        long triggerAtMillis,
        Intent receiverIntent,
        boolean useAlarmClock
    ) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return;
        }

        PendingIntent alarmPi = PendingIntent.getBroadcast(
            context,
            requestCode,
            receiverIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent openAppIntent = new Intent(context, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openAppIntent.putExtra(EXTRA_FROM_ALARM, true);
        PendingIntent showPi = PendingIntent.getActivity(
            context,
            requestCode + 200000,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        if (canScheduleExactAlarms(context)) {
            try {
                if (useAlarmClock) {
                    AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAtMillis, showPi);
                    alarmManager.setAlarmClock(info, alarmPi);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, alarmPi);
                } else {
                    alarmManager.setExact(AlarmManager.RTC_WAKEUP, triggerAtMillis, alarmPi);
                }
                return;
            } catch (SecurityException ignored) {
                // Fall through to idle-safe fallback below
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, alarmPi);
        } else {
            alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAtMillis, alarmPi);
        }
    }

    private static void cancelPendingAlarm(Context context, int requestCode, Intent receiverIntent) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return;
        }
        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            requestCode,
            receiverIntent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );
        if (pi != null) {
            alarmManager.cancel(pi);
            pi.cancel();
        }
    }

    public static void restoreAlarms(Context context) {
        ensureNotificationChannels(context);
        long now = System.currentTimeMillis();

        if (AlarmStore.isDailyReminderEnabled(context)) {
            scheduleDailyReminderAlarm(context, AlarmStore.getDailyReminderTime(context));
        }

        if (AlarmStore.isFocusTimerActive(context) && !AlarmStore.isFocusTimerFired(context)) {
            long triggerAt = AlarmStore.getFocusTimerTriggerAt(context);
            int durationSec = AlarmStore.getFocusTimerDurationSec(context);
            String subject = AlarmStore.getFocusTimerSubject(context);
            String topic = AlarmStore.getFocusTimerTopic(context);

            if (triggerAt > now + 500L) {
                scheduleFocusTimerAlarm(context, triggerAt, durationSec, subject, topic);
            } else if (triggerAt > 0L) {
                AlarmStore.markFocusTimerFired(context, triggerAt);
                postMissedFocusNotification(context, durationSec, subject, topic);
            }
        }

        List<AlarmStore.ScheduledTaskItem> savedTasks = AlarmStore.getScheduledTasks(context);
        if (!savedTasks.isEmpty()) {
            List<AlarmStore.ScheduledTaskItem> remaining = new ArrayList<>();
            for (AlarmStore.ScheduledTaskItem item : savedTasks) {
                if (item.triggerAtMillis > now + 500L) {
                    scheduleSingleTaskAlarm(context, item);
                    remaining.add(item);
                } else if (now - item.triggerAtMillis <= 60L * 60L * 1000L) {
                    postTaskReminderNotification(
                        context,
                        getTaskNotifId(item.requestCode),
                        item.title,
                        item.time
                    );
                }
            }
            AlarmStore.saveScheduledTasks(context, remaining);
        }

        if (AlarmStore.isMotivationalEnabled(context)) {
            scheduleMotivationalReminder(context, false);
        }
    }

    @SuppressLint("MissingPermission")
    public static void postMissedFocusNotification(
        Context context,
        int durationSec,
        String subject,
        String topic
    ) {
        ensureNotificationChannels(context);
        int mins = Math.max(1, Math.round(durationSec / 60f));
        String title = "Focus session complete";
        String body = mins + " min session finished for " + subject +
            (topic != null && !topic.trim().isEmpty() ? " (" + topic.trim() + ")" : "") + ".";

        Notification notification = buildAlarmNotification(
            context,
            ALARM_TYPE_FOCUS,
            NOTIF_ID_FOCUS_ALARM,
            title,
            body,
            false,
            false
        );

        NotificationManagerCompat nm = NotificationManagerCompat.from(context);
        if (areNotificationsEnabled(context)) {
            try {
                nm.notify(NOTIF_ID_FOCUS_ALARM, notification);
            } catch (SecurityException ignored) {}
        }
    }

    @SuppressLint("MissingPermission")
    public static void postTaskReminderNotification(
        Context context,
        int notifId,
        String taskTitle,
        String scheduledTimeHHmm
    ) {
        ensureNotificationChannels(context);
        String formattedTime = formatTime12Hour(scheduledTimeHHmm);
        String timeClause = formattedTime.isEmpty() ? "" : " at " + formattedTime;
        String title = "Study Reminder \uD83D\uDCDA";
        String body = "It's time to study " + taskTitle + timeClause + ". Start your scheduled task!";

        postStandardNotification(context, CHANNEL_TASK_REMINDER, notifId, title, body);
        triggerShortVibration(context);
    }

    @SuppressLint("MissingPermission")
    public static void postMotivationalNotification(Context context, String message) {
        ensureNotificationChannels(context);
        String title = "Madhyamik Focus";
        postStandardNotification(context, CHANNEL_MOTIVATIONAL, NOTIF_ID_MOTIVATIONAL, title, message);
        triggerShortVibration(context);
    }

    @SuppressLint("MissingPermission")
    private static void postStandardNotification(
        Context context,
        String channelId,
        int notifId,
        String title,
        String body
    ) {
        if (!areNotificationsEnabled(context)) {
            return;
        }
        Intent openAppIntent = new Intent(context, MainActivity.class);
        openAppIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        PendingIntent openPi = PendingIntent.getActivity(
            context,
            notifId + 200000,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(openPi)
            .setSound(getNotificationSoundUri(context))
            .setVibrate(REMINDER_VIBRATION_PATTERN)
            .build();

        try {
            NotificationManagerCompat.from(context).notify(notifId, notification);
        } catch (SecurityException ignored) {}
    }

    public static void triggerShortVibration(Context context) {
        Vibrator vibrator;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            vibrator = vm != null ? vm.getDefaultVibrator() : null;
        } else {
            vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
        }
        if (vibrator == null || !vibrator.hasVibrator()) {
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                VibrationEffect effect = VibrationEffect.createWaveform(REMINDER_VIBRATION_PATTERN, -1);
                VibrationAttributes attrs = new VibrationAttributes.Builder()
                    .setUsage(VibrationAttributes.USAGE_NOTIFICATION)
                    .build();
                vibrator.vibrate(effect, attrs);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = VibrationEffect.createWaveform(REMINDER_VIBRATION_PATTERN, -1);
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                vibrator.vibrate(effect, attrs);
            } else {
                vibrator.vibrate(REMINDER_VIBRATION_PATTERN, -1);
            }
        } catch (Exception ignored) {}
    }

    public static int getNotificationIdForType(String alarmType) {
        if (ALARM_TYPE_REMINDER.equals(alarmType)) {
            return NOTIF_ID_DAILY_REMINDER;
        }
        if (ALARM_TYPE_TEST.equals(alarmType)) {
            return NOTIF_ID_TEST_ALARM;
        }
        if (ALARM_TYPE_MOTIVATIONAL.equals(alarmType) || ALARM_TYPE_TEST_MOTIVATIONAL.equals(alarmType)) {
            return NOTIF_ID_MOTIVATIONAL;
        }
        return NOTIF_ID_FOCUS_ALARM;
    }

    public static String getChannelIdForType(String alarmType) {
        if (ALARM_TYPE_REMINDER.equals(alarmType)) {
            return CHANNEL_DAILY_REMINDER;
        }
        if (ALARM_TYPE_TASK.equals(alarmType) || ALARM_TYPE_TEST_TASK.equals(alarmType)) {
            return CHANNEL_TASK_REMINDER;
        }
        if (ALARM_TYPE_MOTIVATIONAL.equals(alarmType) || ALARM_TYPE_TEST_MOTIVATIONAL.equals(alarmType)) {
            return CHANNEL_MOTIVATIONAL;
        }
        return CHANNEL_FOCUS_ALARM;
    }

    public static Notification buildAlarmNotification(
        Context context,
        String alarmType,
        int notifId,
        String title,
        String body,
        boolean silent,
        boolean ongoing
    ) {
        ensureNotificationChannels(context);
        String channelId = getChannelIdForType(alarmType);

        Intent openAppIntent = new Intent(context, MainActivity.class);
        openAppIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        openAppIntent.putExtra(EXTRA_FROM_ALARM, true);
        openAppIntent.putExtra(EXTRA_ALARM_TYPE, alarmType);

        PendingIntent openPi = PendingIntent.getActivity(
            context,
            notifId + 200,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent dismissIntent = new Intent(context, AlarmReceiver.class);
        dismissIntent.setAction(ACTION_DISMISS_ALARM);
        dismissIntent.putExtra(EXTRA_NOTIF_ID, notifId);
        dismissIntent.putExtra(EXTRA_ALARM_TYPE, alarmType);

        PendingIntent dismissPi = PendingIntent.getBroadcast(
            context,
            notifId + 300,
            dismissIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(ongoing)
            .setAutoCancel(!ongoing)
            .setContentIntent(openPi)
            .setFullScreenIntent(openPi, true)
            .setDeleteIntent(dismissPi)
            .addAction(R.drawable.ic_stat_alarm, "Dismiss", dismissPi);

        if (silent) {
            builder.setSilent(true);
        } else {
            builder.setSound(getAlarmSoundUri(context));
            builder.setVibrate(VIBRATION_PATTERN);
        }

        return builder.build();
    }
}
