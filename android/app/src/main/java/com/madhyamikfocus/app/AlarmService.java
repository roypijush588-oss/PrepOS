package com.madhyamikfocus.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationManagerCompat;

public class AlarmService extends Service {

    private static final long FOCUS_RING_TIMEOUT_MS = 60_000L;
    private static final long REMINDER_RING_TIMEOUT_MS = 35_000L;

    private MediaPlayer mediaPlayer;
    private Vibrator vibrator;
    private PowerManager.WakeLock wakeLock;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable autoStopRunnable;

    private String currentAlarmType = AlarmNotificationHelper.ALARM_TYPE_FOCUS;
    private String currentTitle = "Madhyamik Focus";
    private String currentBody = "Alarm";
    private int currentNotifId = AlarmNotificationHelper.NOTIF_ID_FOCUS_ALARM;

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String t = intent.getStringExtra(AlarmNotificationHelper.EXTRA_ALARM_TYPE);
            if (t != null) currentAlarmType = t;
            String title = intent.getStringExtra(AlarmNotificationHelper.EXTRA_TITLE);
            if (title != null) currentTitle = title;
            String body = intent.getStringExtra(AlarmNotificationHelper.EXTRA_BODY);
            if (body != null) currentBody = body;
            currentNotifId = intent.getIntExtra(
                AlarmNotificationHelper.EXTRA_NOTIF_ID,
                AlarmNotificationHelper.getNotificationIdForType(currentAlarmType)
            );
        }

        // Start foreground immediately before any MediaPlayer I/O to avoid ForegroundServiceDidNotStartInTimeException
        Notification foregroundNotif = AlarmNotificationHelper.buildAlarmNotification(
            this,
            currentAlarmType,
            currentNotifId,
            currentTitle,
            currentBody,
            true,
            true
        );

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                currentNotifId,
                foregroundNotif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(currentNotifId, foregroundNotif);
        }

        acquireWakeLock();
        boolean soundStarted = startAlarmSound();
        startAlarmVibration();

        if (!soundStarted && AlarmNotificationHelper.areNotificationsEnabled(this)) {
            postNotificationSafely(
                AlarmNotificationHelper.buildAlarmNotification(
                    this,
                    currentAlarmType,
                    currentNotifId,
                    currentTitle,
                    currentBody,
                    false,
                    true
                )
            );
        }

        scheduleAutoStop();
        return START_NOT_STICKY;
    }

    @SuppressLint("MissingPermission")
    private void postNotificationSafely(Notification notification) {
        if (!AlarmNotificationHelper.areNotificationsEnabled(getApplicationContext())) {
            return;
        }
        try {
            NotificationManagerCompat.from(getApplicationContext()).notify(currentNotifId, notification);
        } catch (SecurityException ignored) {
            // Permission missing
        }
    }

    private void acquireWakeLock() {
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "MadhyamikFocus:AlarmServiceWakeLock"
                );
                wakeLock.setReferenceCounted(false);
            }
        }
        if (wakeLock != null && !wakeLock.isHeld()) {
            wakeLock.acquire(90_000L);
        }
    }

    private boolean startAlarmSound() {
        stopAlarmSound();
        Uri primaryUri = AlarmNotificationHelper.getAlarmSoundUri(this);
        Uri bundledUri = AlarmNotificationHelper.getBundledAlarmUri(this);

        if (tryStartMediaPlayer(primaryUri)) {
            return true;
        }
        if (!primaryUri.equals(bundledUri)) {
            return tryStartMediaPlayer(bundledUri);
        }
        return false;
    }

    private boolean tryStartMediaPlayer(Uri uri) {
        if (uri == null) return false;
        MediaPlayer player = new MediaPlayer();
        try {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            player.setAudioAttributes(attrs);
            player.setDataSource(getApplicationContext(), uri);
            player.setLooping(true);
            player.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            player.prepare();
            player.start();
            mediaPlayer = player;
            return true;
        } catch (Exception e) {
            try {
                player.release();
            } catch (Exception ignored) {}
            return false;
        }
    }

    private void stopAlarmSound() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.stop();
                }
            } catch (Exception ignored) {}
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
    }

    private void startAlarmVibration() {
        stopAlarmVibration();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            vibrator = vm != null ? vm.getDefaultVibrator() : null;
        } else {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        }
        if (vibrator == null || !vibrator.hasVibrator()) {
            return;
        }

        long[] pattern = AlarmNotificationHelper.VIBRATION_PATTERN;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                VibrationEffect effect = VibrationEffect.createWaveform(pattern, 0);
                VibrationAttributes attrs = new VibrationAttributes.Builder()
                    .setUsage(VibrationAttributes.USAGE_ALARM)
                    .build();
                vibrator.vibrate(effect, attrs);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = VibrationEffect.createWaveform(pattern, 0);
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                vibrator.vibrate(effect, attrs);
            } else {
                vibrator.vibrate(pattern, 0);
            }
        } catch (Exception ignored) {
            // Device vibration unavailable
        }
    }

    private void stopAlarmVibration() {
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (Exception ignored) {}
        }
    }

    private void scheduleAutoStop() {
        if (autoStopRunnable != null) {
            handler.removeCallbacks(autoStopRunnable);
        }
        long timeoutMs = AlarmNotificationHelper.ALARM_TYPE_REMINDER.equals(currentAlarmType)
            ? REMINDER_RING_TIMEOUT_MS
            : FOCUS_RING_TIMEOUT_MS;
        autoStopRunnable = () -> {
            AlarmStore.clearRinging(getApplicationContext());
            stopAlarmSound();
            stopAlarmVibration();

            // Leave a dismissible non-ongoing reminder notification in the shade
            if (AlarmNotificationHelper.areNotificationsEnabled(getApplicationContext())) {
                Notification summary = AlarmNotificationHelper.buildAlarmNotification(
                    getApplicationContext(),
                    currentAlarmType,
                    currentNotifId,
                    currentTitle,
                    currentBody,
                    true,
                    false
                );
                postNotificationSafely(summary);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_DETACH);
            } else {
                stopForeground(false);
            }
            stopSelf();
        };
        handler.postDelayed(autoStopRunnable, timeoutMs);
    }

    @Override
    public void onDestroy() {
        if (autoStopRunnable != null) {
            handler.removeCallbacks(autoStopRunnable);
            autoStopRunnable = null;
        }
        stopAlarmSound();
        stopAlarmVibration();
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        super.onDestroy();
    }
}
