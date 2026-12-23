import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { PlannedTask, StudentProfile } from '../types';

interface PermissionState {
  isNative?: boolean;
  notificationsGranted?: boolean;
  exactAlarmGranted?: boolean;
  batteryOptimizationIgnored?: boolean;
}
interface AlarmState extends PermissionState {
  scheduledTaskCount?: number;
  reminderEnabled?: boolean;
  reminderTime?: string;
}
interface StudyAlarmPlugin {
  getPermissionStatus(): Promise<PermissionState>;
  requestNotificationPermission(): Promise<PermissionState>;
  requestExactAlarmPermission(): Promise<PermissionState>;
  scheduleDailyReminder(options: { time: string; enabled: boolean }): Promise<AlarmState>;
  syncTaskReminders(options: { tasks: Array<{ id: number; title: string; subject: string; date: string; time: string; triggerAtMillis: number }> }): Promise<AlarmState>;
  setMotivationalNotifications(options: { enabled: boolean }): Promise<AlarmState>;
  addListener?(eventName: 'alarmEvent' | 'alarmStateSynced', listener: (state: AlarmState) => void): Promise<PluginListenerHandle>;
}

const StudyAlarm = registerPlugin<StudyAlarmPlugin>('StudyAlarm');
const isAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
const toLocalMillis = (date: string, time: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [y, mo, d] = date.split('-').map(Number); const [h, m] = time.split(':').map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || m > 59) return null;
  const dateObj = new Date(y, mo - 1, d, h, m, 0, 0);
  const ms = dateObj.getTime();
  return Number.isFinite(ms) ? ms : null;
};
const stableNumericId = (value: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0) || 1;
};

export async function getReminderPermissionStatus(): Promise<PermissionState> {
  if (!isAndroid()) return { isNative: false };
  try { return { isNative: true, ...(await StudyAlarm.getPermissionStatus()) }; }
  catch { return { isNative: true, notificationsGranted: false, exactAlarmGranted: false }; }
}

export async function requestPrepOSReminderPermissions(): Promise<PermissionState> {
  if (!isAndroid()) {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission();
    return { isNative: false, notificationsGranted: typeof Notification !== 'undefined' && Notification.permission === 'granted' };
  }
  const notifications = await StudyAlarm.requestNotificationPermission();
  const exact = await StudyAlarm.requestExactAlarmPermission();
  return { ...notifications, ...exact, isNative: true };
}

export async function syncPrepOSTaskReminders(tasks: PlannedTask[], subjects: Array<{ id: string; name: string }>): Promise<AlarmState | null> {
  if (!isAndroid()) return null;
  const now = Date.now();
  const payload = tasks.filter((task) => !task.completed).map((task) => {
    const time = task.start;
    const triggerAtMillis = toLocalMillis(task.date, time);
    if (triggerAtMillis === null || triggerAtMillis <= now + 1000) return null;
    return {
      id: stableNumericId(task.id),
      title: task.title,
      subject: subjects.find((subject) => subject.id === task.subjectId)?.name ?? 'Study',
      date: task.date,
      time,
      triggerAtMillis,
    };
  }).filter((item): item is NonNullable<typeof item> => item !== null).slice(0, 100);
  try { return await StudyAlarm.syncTaskReminders({ tasks: payload }); }
  catch (error) { console.warn('PrepOS reminder sync failed', error); return null; }
}

export async function setPrepOSDailyReminder(profile: StudentProfile, enabled = profile.reminderEnabled === true): Promise<AlarmState | null> {
  if (!isAndroid()) return null;
  try { return await StudyAlarm.scheduleDailyReminder({ time: profile.reminderTime || '19:00', enabled }); }
  catch (error) { console.warn('PrepOS daily reminder failed', error); return null; }
}

export async function setPrepOSMotivationalNotifications(enabled: boolean): Promise<void> {
  if (!isAndroid()) return;
  try { await StudyAlarm.setMotivationalNotifications({ enabled }); } catch (error) { console.warn(error); }
}

export function localReminderFallback(task: PlannedTask): boolean {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const when = toLocalMillis(task.date, task.start);
  if (!when || when <= Date.now()) return false;
  // Browser fallback is foreground-only. Reliable background reminders on Android use Plan-X's native AlarmManager plugin.
  window.setTimeout(() => new Notification('PrepOS · Study reminder', { body: task.title, tag: `prepos-${task.id}` }), Math.min(when - Date.now(), 2_147_000_000));
  return true;
}