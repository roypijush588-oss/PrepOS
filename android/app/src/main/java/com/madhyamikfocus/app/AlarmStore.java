package com.madhyamikfocus.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class AlarmStore {

    private static final String PREFS_NAME = "madhyamik_focus_alarms_prefs";

    private static final String KEY_TIMER_ACTIVE = "timer_active";
    private static final String KEY_TIMER_TRIGGER_AT = "timer_trigger_at";
    private static final String KEY_TIMER_DURATION_SEC = "timer_duration_sec";
    private static final String KEY_TIMER_SUBJECT = "timer_subject";
    private static final String KEY_TIMER_TOPIC = "timer_topic";
    private static final String KEY_TIMER_FIRED = "timer_fired";
    private static final String KEY_TIMER_FIRED_AT = "timer_fired_at";
    private static final String KEY_TIMER_SESSION_RECORDED = "timer_session_recorded";

    private static final String KEY_REMINDER_ENABLED = "reminder_enabled";
    private static final String KEY_REMINDER_TIME = "reminder_time";
    private static final String KEY_REMINDER_NEXT_TRIGGER_AT = "reminder_next_trigger_at";
    private static final String KEY_REMINDER_LAST_FIRED_AT = "reminder_last_fired_at";

    private static final String KEY_RINGING_ACTIVE = "ringing_active";
    private static final String KEY_RINGING_TYPE = "ringing_type";
    private static final String KEY_RINGING_TITLE = "ringing_title";
    private static final String KEY_RINGING_BODY = "ringing_body";

    private static final String KEY_SCHEDULED_TASKS_JSON = "scheduled_tasks_json";
    private static final String KEY_NEXT_TASK_REQ_CODE = "next_task_req_code";

    private static final String KEY_MOTIVATIONAL_ENABLED = "motivational_enabled";
    private static final String KEY_MOTIVATIONAL_NEXT_TRIGGER_AT = "motivational_next_trigger_at";
    private static final String KEY_MOTIVATIONAL_LAST_SENT_AT = "motivational_last_sent_at";
    private static final String KEY_MOTIVATIONAL_RECENT_INDICES = "motivational_recent_indices";
    private static final String KEY_MOTIVATIONAL_CYCLE_INDEX = "motivational_cycle_index";

    private static final String KEY_ALARM_SOUND_ID = "alarm_sound_id";
    private static final String KEY_CUSTOM_ALARM_SOUND_URI = "custom_alarm_sound_uri";
    private static final String KEY_CUSTOM_ALARM_SOUND_LABEL = "custom_alarm_sound_label";

    public static final class ScheduledTaskItem {
        public long id;
        public String title;
        public String subject;
        public String date;
        public String time;
        public long triggerAtMillis;
        public int requestCode;
    }

    private AlarmStore() {}

    private static SharedPreferences getPrefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveFocusTimer(
        Context context,
        long triggerAtMillis,
        int durationSec,
        String subject,
        String topic
    ) {
        getPrefs(context)
            .edit()
            .putBoolean(KEY_TIMER_ACTIVE, true)
            .putLong(KEY_TIMER_TRIGGER_AT, triggerAtMillis)
            .putInt(KEY_TIMER_DURATION_SEC, Math.max(1, durationSec))
            .putString(KEY_TIMER_SUBJECT, subject != null ? subject : "Study")
            .putString(KEY_TIMER_TOPIC, topic != null ? topic : "")
            .putBoolean(KEY_TIMER_FIRED, false)
            .putLong(KEY_TIMER_FIRED_AT, 0L)
            .putBoolean(KEY_TIMER_SESSION_RECORDED, false)
            .commit();
    }

    public static void markFocusTimerFired(Context context, long firedAtMillis) {
        getPrefs(context)
            .edit()
            .putBoolean(KEY_TIMER_ACTIVE, false)
            .putBoolean(KEY_TIMER_FIRED, true)
            .putLong(KEY_TIMER_FIRED_AT, firedAtMillis)
            .commit();
    }

    public static void markFocusTimerSessionRecorded(Context context) {
        getPrefs(context)
            .edit()
            .putBoolean(KEY_TIMER_SESSION_RECORDED, true)
            .putBoolean(KEY_TIMER_FIRED, false)
            .commit();
    }

    public static void clearFocusTimer(Context context) {
        getPrefs(context)
            .edit()
            .putBoolean(KEY_TIMER_ACTIVE, false)
            .putLong(KEY_TIMER_TRIGGER_AT, 0L)
            .putBoolean(KEY_TIMER_FIRED, false)
            .putLong(KEY_TIMER_FIRED_AT, 0L)
            .putBoolean(KEY_TIMER_SESSION_RECORDED, false)
            .commit();
    }

    public static boolean isFocusTimerActive(Context context) {
        return getPrefs(context).getBoolean(KEY_TIMER_ACTIVE, false);
    }

    public static long getFocusTimerTriggerAt(Context context) {
        return getPrefs(context).getLong(KEY_TIMER_TRIGGER_AT, 0L);
    }

    public static int getFocusTimerDurationSec(Context context) {
        return getPrefs(context).getInt(KEY_TIMER_DURATION_SEC, 1500);
    }

    public static String getFocusTimerSubject(Context context) {
        return getPrefs(context).getString(KEY_TIMER_SUBJECT, "Study");
    }

    public static String getFocusTimerTopic(Context context) {
        return getPrefs(context).getString(KEY_TIMER_TOPIC, "");
    }

    public static boolean isFocusTimerFired(Context context) {
        return getPrefs(context).getBoolean(KEY_TIMER_FIRED, false);
    }

    public static long getFocusTimerFiredAt(Context context) {
        return getPrefs(context).getLong(KEY_TIMER_FIRED_AT, 0L);
    }

    public static boolean isFocusTimerSessionRecorded(Context context) {
        return getPrefs(context).getBoolean(KEY_TIMER_SESSION_RECORDED, false);
    }

    public static void saveDailyReminder(
        Context context,
        boolean enabled,
        String timeHHmm,
        long nextTriggerAtMillis
    ) {
        getPrefs(context)
            .edit()
            .putBoolean(KEY_REMINDER_ENABLED, enabled)
            .putString(KEY_REMINDER_TIME, timeHHmm != null ? timeHHmm : "19:00")
            .putLong(KEY_REMINDER_NEXT_TRIGGER_AT, nextTriggerAtMillis)
            .commit();
    }

    public static void markDailyReminderFired(Context context, long firedAtMillis) {
        getPrefs(context)
            .edit()
            .putLong(KEY_REMINDER_LAST_FIRED_AT, firedAtMillis)
            .commit();
    }

    public static boolean isDailyReminderEnabled(Context context) {
        return getPrefs(context).getBoolean(KEY_REMINDER_ENABLED, false);
    }

    public static String getDailyReminderTime(Context context) {
        return getPrefs(context).getString(KEY_REMINDER_TIME, "19:00");
    }

    public static long getDailyReminderNextTriggerAt(Context context) {
        return getPrefs(context).getLong(KEY_REMINDER_NEXT_TRIGGER_AT, 0L);
    }

    public static void setRinging(
        Context context,
        boolean active,
        String type,
        String title,
        String body
    ) {
        getPrefs(context)
            .edit()
            .putBoolean(KEY_RINGING_ACTIVE, active)
            .putString(KEY_RINGING_TYPE, type != null ? type : "")
            .putString(KEY_RINGING_TITLE, title != null ? title : "")
            .putString(KEY_RINGING_BODY, body != null ? body : "")
            .commit();
    }

    public static void clearRinging(Context context) {
        setRinging(context, false, "", "", "");
    }

    public static boolean isRingingActive(Context context) {
        return getPrefs(context).getBoolean(KEY_RINGING_ACTIVE, false);
    }

    public static String getRingingType(Context context) {
        return getPrefs(context).getString(KEY_RINGING_TYPE, "");
    }

    public static String getRingingTitle(Context context) {
        return getPrefs(context).getString(KEY_RINGING_TITLE, "");
    }

    public static String getRingingBody(Context context) {
        return getPrefs(context).getString(KEY_RINGING_BODY, "");
    }

    public static synchronized int allocateTaskRequestCode(Context context) {
        SharedPreferences prefs = getPrefs(context);
        int current = prefs.getInt(KEY_NEXT_TASK_REQ_CODE, 60000);
        int next = current >= 159999 ? 60000 : current + 1;
        prefs.edit().putInt(KEY_NEXT_TASK_REQ_CODE, next).commit();
        return current;
    }

    public static List<ScheduledTaskItem> getScheduledTasks(Context context) {
        List<ScheduledTaskItem> list = new ArrayList<>();
        String raw = getPrefs(context).getString(KEY_SCHEDULED_TASKS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                ScheduledTaskItem item = new ScheduledTaskItem();
                item.id = obj.optLong("id", 0L);
                item.title = obj.optString("title", "");
                item.subject = obj.optString("subject", "Study");
                item.date = obj.optString("date", "");
                item.time = obj.optString("time", "");
                item.triggerAtMillis = obj.optLong("triggerAtMillis", 0L);
                item.requestCode = obj.optInt("requestCode", 60000 + i);
                if (item.id != 0L && !item.title.isEmpty() && item.triggerAtMillis > 0L) {
                    list.add(item);
                }
            }
        } catch (JSONException ignored) {
            // Return empty list if corrupted
        }
        return list;
    }

    public static void saveScheduledTasks(Context context, List<ScheduledTaskItem> items) {
        JSONArray arr = new JSONArray();
        for (ScheduledTaskItem item : items) {
            try {
                JSONObject obj = new JSONObject();
                obj.put("id", item.id);
                obj.put("title", item.title);
                obj.put("subject", item.subject);
                obj.put("date", item.date);
                obj.put("time", item.time);
                obj.put("triggerAtMillis", item.triggerAtMillis);
                obj.put("requestCode", item.requestCode);
                arr.put(obj);
            } catch (JSONException ignored) {}
        }
        getPrefs(context).edit().putString(KEY_SCHEDULED_TASKS_JSON, arr.toString()).commit();
    }

    public static ScheduledTaskItem removeScheduledTask(Context context, long taskId) {
        List<ScheduledTaskItem> items = getScheduledTasks(context);
        List<ScheduledTaskItem> remaining = new ArrayList<>();
        ScheduledTaskItem removed = null;
        for (ScheduledTaskItem item : items) {
            if (item.id == taskId) {
                removed = item;
            } else {
                remaining.add(item);
            }
        }
        if (removed != null) {
            saveScheduledTasks(context, remaining);
        }
        return removed;
    }

    public static void setMotivationalEnabled(Context context, boolean enabled) {
        getPrefs(context).edit().putBoolean(KEY_MOTIVATIONAL_ENABLED, enabled).commit();
    }

    public static boolean isMotivationalEnabled(Context context) {
        return getPrefs(context).getBoolean(KEY_MOTIVATIONAL_ENABLED, true);
    }

    public static void setMotivationalNextTriggerAt(Context context, long triggerAtMillis) {
        getPrefs(context).edit().putLong(KEY_MOTIVATIONAL_NEXT_TRIGGER_AT, triggerAtMillis).commit();
    }

    public static long getMotivationalNextTriggerAt(Context context) {
        return getPrefs(context).getLong(KEY_MOTIVATIONAL_NEXT_TRIGGER_AT, 0L);
    }

    public static void setMotivationalLastSentAt(Context context, long sentAtMillis) {
        getPrefs(context).edit().putLong(KEY_MOTIVATIONAL_LAST_SENT_AT, sentAtMillis).commit();
    }

    public static long getMotivationalLastSentAt(Context context) {
        return getPrefs(context).getLong(KEY_MOTIVATIONAL_LAST_SENT_AT, 0L);
    }

    public static List<Integer> getMotivationalRecentIndices(Context context) {
        List<Integer> indices = new ArrayList<>();
        String raw = getPrefs(context).getString(KEY_MOTIVATIONAL_RECENT_INDICES, "");
        if (raw == null || raw.trim().isEmpty()) {
            return indices;
        }
        for (String part : raw.split(",")) {
            try {
                indices.add(Integer.parseInt(part.trim()));
            } catch (NumberFormatException ignored) {}
        }
        return indices;
    }

    public static void addMotivationalRecentIndex(Context context, int index, int maxKeep) {
        List<Integer> current = getMotivationalRecentIndices(context);
        current.remove(Integer.valueOf(index));
        current.add(index);
        while (current.size() > maxKeep) {
            current.remove(0);
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < current.size(); i++) {
            if (i > 0) sb.append(",");
            sb.append(current.get(i));
        }
        getPrefs(context).edit().putString(KEY_MOTIVATIONAL_RECENT_INDICES, sb.toString()).commit();
    }

    public static int getMotivationalCycleIndex(Context context) {
        return getPrefs(context).getInt(KEY_MOTIVATIONAL_CYCLE_INDEX, 0);
    }

    public static void setMotivationalCycleIndex(Context context, int cycle) {
        getPrefs(context).edit().putInt(KEY_MOTIVATIONAL_CYCLE_INDEX, cycle).commit();
    }

    public static void setAlarmSound(
        Context context,
        String soundId,
        String customUri,
        String customLabel
    ) {
        String cleanId = (soundId != null && !soundId.trim().isEmpty())
            ? soundId.trim()
            : AlarmNotificationHelper.SOUND_CLASSIC_CHIME;
        getPrefs(context)
            .edit()
            .putString(KEY_ALARM_SOUND_ID, cleanId)
            .putString(KEY_CUSTOM_ALARM_SOUND_URI, customUri != null ? customUri : "")
            .putString(KEY_CUSTOM_ALARM_SOUND_LABEL, customLabel != null ? customLabel : "")
            .commit();
    }

    public static String getAlarmSoundId(Context context) {
        return getPrefs(context).getString(KEY_ALARM_SOUND_ID, AlarmNotificationHelper.SOUND_CLASSIC_CHIME);
    }

    public static String getCustomAlarmSoundUri(Context context) {
        return getPrefs(context).getString(KEY_CUSTOM_ALARM_SOUND_URI, "");
    }

    public static String getCustomAlarmSoundLabel(Context context) {
        return getPrefs(context).getString(KEY_CUSTOM_ALARM_SOUND_LABEL, "");
    }
}
