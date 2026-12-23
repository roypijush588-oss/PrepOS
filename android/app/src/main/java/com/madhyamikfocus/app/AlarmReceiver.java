package com.madhyamikfocus.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

public class AlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) {
            return;
        }

        String action = intent.getAction();
        if (AlarmNotificationHelper.ACTION_DISMISS_ALARM.equals(action)) {
            handleDismiss(context, intent);
            return;
        }

        if (AlarmNotificationHelper.ACTION_TRIGGER_ALARM.equals(action)) {
            handleTrigger(context, intent);
        }
    }

    @SuppressLint("MissingPermission")
    private void handleTrigger(Context context, Intent intent) {
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock wakeLock = null;
        if (pm != null) {
            wakeLock = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "MadhyamikFocus:AlarmReceiverWakeLock"
            );
            wakeLock.acquire(10_000L);
        }

        try {
            AlarmNotificationHelper.ensureNotificationChannels(context);

            String alarmType = intent.getStringExtra(AlarmNotificationHelper.EXTRA_ALARM_TYPE);
            if (alarmType == null) {
                alarmType = AlarmNotificationHelper.ALARM_TYPE_FOCUS;
            }

            if (
                AlarmNotificationHelper.ALARM_TYPE_TASK.equals(alarmType) ||
                AlarmNotificationHelper.ALARM_TYPE_TEST_TASK.equals(alarmType)
            ) {
                long taskId = intent.getLongExtra(AlarmNotificationHelper.EXTRA_TASK_ID, 0L);
                String taskTitle = intent.getStringExtra(AlarmNotificationHelper.EXTRA_TITLE);
                if (taskTitle == null || taskTitle.trim().isEmpty()) {
                    taskTitle = "your scheduled study task";
                }
                String taskTime = intent.getStringExtra(AlarmNotificationHelper.EXTRA_TASK_TIME);
                int notifId = intent.getIntExtra(
                    AlarmNotificationHelper.EXTRA_NOTIF_ID,
                    AlarmNotificationHelper.NOTIF_ID_TASK_BASE + 999
                );

                if (AlarmNotificationHelper.ALARM_TYPE_TASK.equals(alarmType) && taskId != 0L) {
                    AlarmStore.removeScheduledTask(context, taskId);
                }

                AlarmNotificationHelper.postTaskReminderNotification(
                    context,
                    notifId,
                    taskTitle,
                    taskTime != null ? taskTime : ""
                );
                emitUiEvent(context, "task_reminder", alarmType, "Study Reminder \uD83D\uDCDA", taskTitle);
                return;
            }

            if (
                AlarmNotificationHelper.ALARM_TYPE_MOTIVATIONAL.equals(alarmType) ||
                AlarmNotificationHelper.ALARM_TYPE_TEST_MOTIVATIONAL.equals(alarmType)
            ) {
                boolean isTest = AlarmNotificationHelper.ALARM_TYPE_TEST_MOTIVATIONAL.equals(alarmType);
                if (isTest || AlarmStore.isMotivationalEnabled(context)) {
                    String msg = AlarmNotificationHelper.pickNextMotivationalMessage(context);
                    AlarmNotificationHelper.postMotivationalNotification(context, msg);
                    if (!isTest) {
                        AlarmStore.setMotivationalLastSentAt(context, System.currentTimeMillis());
                        AlarmStore.setMotivationalCycleIndex(
                            context,
                            AlarmStore.getMotivationalCycleIndex(context) + 1
                        );
                        AlarmNotificationHelper.scheduleMotivationalReminder(context, true);
                    }
                    emitUiEvent(context, "motivational", alarmType, "Madhyamik Focus", msg);
                }
                return;
            }

            long now = System.currentTimeMillis();
            String title;
            String body;

            if (AlarmNotificationHelper.ALARM_TYPE_REMINDER.equals(alarmType)) {
                String timeHHmm = AlarmStore.getDailyReminderTime(context);
                AlarmStore.markDailyReminderFired(context, now);
                AlarmNotificationHelper.scheduleDailyReminderAlarm(context, timeHHmm);

                title = "Madhyamik Focus · Study Time";
                body = "Your daily study time (" +
                    AlarmNotificationHelper.formatTime12Hour(timeHHmm) +
                    ") is here. Open your study plan and begin.";
            } else if (AlarmNotificationHelper.ALARM_TYPE_TEST.equals(alarmType)) {
                title = "Madhyamik Focus · Alarm Test";
                body = "Background native alarm sound, vibration and notification are working properly.";
            } else {
                int durationSec = AlarmStore.getFocusTimerDurationSec(context);
                String subject = AlarmStore.getFocusTimerSubject(context);
                String topic = AlarmStore.getFocusTimerTopic(context);

                if (intent.hasExtra(AlarmNotificationHelper.EXTRA_DURATION_SEC)) {
                    durationSec = intent.getIntExtra(AlarmNotificationHelper.EXTRA_DURATION_SEC, durationSec);
                }
                if (intent.hasExtra(AlarmNotificationHelper.EXTRA_SUBJECT)) {
                    String s = intent.getStringExtra(AlarmNotificationHelper.EXTRA_SUBJECT);
                    if (s != null) subject = s;
                }
                if (intent.hasExtra(AlarmNotificationHelper.EXTRA_TOPIC)) {
                    String t = intent.getStringExtra(AlarmNotificationHelper.EXTRA_TOPIC);
                    if (t != null) topic = t;
                }

                AlarmStore.markFocusTimerFired(context, now);

                int mins = Math.max(1, Math.round(durationSec / 60f));
                title = "Time's up! · " + subject;
                body = mins + " min focus session complete" +
                    (topic != null && !topic.trim().isEmpty() ? " (" + topic.trim() + ")" : "") +
                    ". Tap Dismiss to stop the alarm.";
            }

            AlarmStore.setRinging(context, true, alarmType, title, body);

            int notifId = AlarmNotificationHelper.getNotificationIdForType(alarmType);
            Intent serviceIntent = new Intent(context, AlarmService.class);
            serviceIntent.putExtra(AlarmNotificationHelper.EXTRA_ALARM_TYPE, alarmType);
            serviceIntent.putExtra(AlarmNotificationHelper.EXTRA_TITLE, title);
            serviceIntent.putExtra(AlarmNotificationHelper.EXTRA_BODY, body);
            serviceIntent.putExtra(AlarmNotificationHelper.EXTRA_NOTIF_ID, notifId);

            boolean serviceStarted = false;
            try {
                ContextCompat.startForegroundService(context, serviceIntent);
                serviceStarted = true;
            } catch (RuntimeException ignored) {
                serviceStarted = false;
            }

            if (!serviceStarted && AlarmNotificationHelper.areNotificationsEnabled(context)) {
                Notification fallback = AlarmNotificationHelper.buildAlarmNotification(
                    context,
                    alarmType,
                    notifId,
                    title,
                    body,
                    false,
                    false
                );
                try {
                    NotificationManagerCompat.from(context).notify(notifId, fallback);
                } catch (SecurityException ignored) {}
            }

            emitUiEvent(context, "triggered", alarmType, title, body);
        } finally {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        }
    }

    private void handleDismiss(Context context, Intent intent) {
        String alarmType = intent.getStringExtra(AlarmNotificationHelper.EXTRA_ALARM_TYPE);
        if (alarmType == null) {
            alarmType = AlarmStore.getRingingType(context);
        }
        int notifId = intent.getIntExtra(
            AlarmNotificationHelper.EXTRA_NOTIF_ID,
            AlarmNotificationHelper.getNotificationIdForType(alarmType)
        );

        AlarmStore.clearRinging(context);
        context.stopService(new Intent(context, AlarmService.class));
        NotificationManagerCompat.from(context).cancel(notifId);

        emitUiEvent(context, "dismissed", alarmType, "", "");
    }

    private void emitUiEvent(
        Context context,
        String eventKind,
        String alarmType,
        String title,
        String body
    ) {
        Intent eventIntent = new Intent(AlarmNotificationHelper.ACTION_ALARM_EVENT);
        eventIntent.setPackage(context.getPackageName());
        eventIntent.putExtra(AlarmNotificationHelper.EXTRA_EVENT_KIND, eventKind);
        eventIntent.putExtra(AlarmNotificationHelper.EXTRA_ALARM_TYPE, alarmType);
        eventIntent.putExtra(AlarmNotificationHelper.EXTRA_TITLE, title);
        eventIntent.putExtra(AlarmNotificationHelper.EXTRA_BODY, body);
        context.sendBroadcast(eventIntent);
    }
}
