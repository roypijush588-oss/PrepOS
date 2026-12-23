import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';

export interface AlarmPermissionStatus {
  isNative: boolean;
  sdkInt: number;
  notificationsGranted: boolean;
  exactAlarmGranted: boolean;
  batteryOptimizationIgnored: boolean;
}

export interface NativeScheduledTaskPayload {
  id: number;
  title: string;
  subject: string;
  date: string;
  time: string;
  triggerAtMillis: number;
}

export interface NativeAlarmState extends AlarmPermissionStatus {
  timerActive: boolean;
  timerTriggerAt: number;
  timerDurationSec: number;
  timerSubject: string;
  timerTopic: string;
  timerFired: boolean;
  timerFiredAt: number;
  timerSessionRecorded: boolean;
  reminderEnabled: boolean;
  reminderTime: string;
  reminderNextTriggerAt: number;
  motivationalEnabled: boolean;
  motivationalNextTriggerAt: number;
  scheduledTaskCount: number;
  ringingActive: boolean;
  ringingType: string;
  ringingTitle: string;
  ringingBody: string;
  alarmSoundId?: string;
  customAlarmSoundUri?: string;
  customAlarmSoundLabel?: string;
  picked?: boolean;
  eventKind?: string;
  eventAlarmType?: string;
  title?: string;
  body?: string;
  scheduled?: boolean;
  testTriggerAtMillis?: number;
}

interface StudyAlarmPluginInterface {
  getPermissionStatus(): Promise<AlarmPermissionStatus>;
  requestNotificationPermission(): Promise<AlarmPermissionStatus>;
  requestExactAlarmPermission(): Promise<AlarmPermissionStatus>;
  openAppSettings(): Promise<AlarmPermissionStatus>;
  requestBatteryOptimizationExemption(): Promise<AlarmPermissionStatus>;
  scheduleFocusTimer(options: {
    triggerAtMillis: number;
    durationSec: number;
    subject: string;
    topic: string;
  }): Promise<NativeAlarmState>;
  cancelFocusTimer(): Promise<NativeAlarmState>;
  scheduleDailyReminder(options: {
    time: string;
    enabled: boolean;
  }): Promise<NativeAlarmState>;
  syncTaskReminders(options: {
    tasks: NativeScheduledTaskPayload[];
  }): Promise<NativeAlarmState>;
  setMotivationalNotifications(options: {
    enabled: boolean;
  }): Promise<NativeAlarmState>;
  dismissAlarm(): Promise<NativeAlarmState>;
  getAlarmState(): Promise<NativeAlarmState>;
  markTimerSessionRecorded(): Promise<NativeAlarmState>;
  testAlarm(options?: {
    delaySeconds?: number;
    mode?: 'alarm' | 'task' | 'motivational';
  }): Promise<NativeAlarmState>;
  setAlarmSound(options: {
    soundId: string;
    customUri?: string;
    customLabel?: string;
  }): Promise<NativeAlarmState>;
  previewAlarmSound(options: {
    soundId: string;
    customUri?: string;
  }): Promise<{ playing: boolean }>;
  stopPreviewSound(): Promise<{ playing: boolean }>;
  pickDeviceAlarmSound(): Promise<NativeAlarmState>;
  addListener(
    eventName: 'alarmEvent' | 'alarmStateSynced',
    listenerFunc: (state: NativeAlarmState) => void
  ): Promise<PluginListenerHandle>;
}

const StudyAlarm = registerPlugin<StudyAlarmPluginInterface>('StudyAlarm');

export const isNativeAndroid = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const getNativeAlarmPermissions = async (): Promise<AlarmPermissionStatus | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.getPermissionStatus();
  } catch {
    return null;
  }
};

export const requestNativeNotificationPermission = async (): Promise<AlarmPermissionStatus | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.requestNotificationPermission();
  } catch {
    return null;
  }
};

export const requestNativeExactAlarmPermission = async (): Promise<AlarmPermissionStatus | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.requestExactAlarmPermission();
  } catch {
    return null;
  }
};

export const openNativeNotificationSettings = async (): Promise<AlarmPermissionStatus | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.openAppSettings();
  } catch {
    return null;
  }
};

export const scheduleNativeFocusTimer = async (options: {
  triggerAtMillis: number;
  durationSec: number;
  subject: string;
  topic: string;
}): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.scheduleFocusTimer(options);
  } catch {
    return null;
  }
};

export const cancelNativeFocusTimer = async (): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.cancelFocusTimer();
  } catch {
    return null;
  }
};

export const scheduleNativeDailyReminder = async (options: {
  time: string;
  enabled: boolean;
}): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.scheduleDailyReminder(options);
  } catch {
    return null;
  }
};

export const dismissNativeAlarm = async (): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.dismissAlarm();
  } catch {
    return null;
  }
};

export const getNativeAlarmState = async (): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.getAlarmState();
  } catch {
    return null;
  }
};

export const markNativeTimerSessionRecorded = async (): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.markTimerSessionRecorded();
  } catch {
    return null;
  }
};

export const requestNativeBatteryOptimizationExemption =
  async (): Promise<AlarmPermissionStatus | null> => {
    if (!isNativeAndroid()) return null;
    try {
      return await StudyAlarm.requestBatteryOptimizationExemption();
    } catch {
      return null;
    }
  };

export const syncNativeTaskReminders = async (
  tasks: NativeScheduledTaskPayload[]
): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.syncTaskReminders({ tasks });
  } catch {
    return null;
  }
};

export const setNativeMotivationalEnabled = async (
  enabled: boolean
): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.setMotivationalNotifications({ enabled });
  } catch {
    return null;
  }
};

export const scheduleNativeTestAlarm = async (
  delaySeconds = 5,
  mode: 'alarm' | 'task' | 'motivational' = 'alarm'
): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.testAlarm({ delaySeconds, mode });
  } catch {
    return null;
  }
};

export const setNativeAlarmSound = async (options: {
  soundId: string;
  customUri?: string;
  customLabel?: string;
}): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.setAlarmSound(options);
  } catch {
    return null;
  }
};

export const previewNativeAlarmSound = async (options: {
  soundId: string;
  customUri?: string;
}): Promise<boolean> => {
  if (!isNativeAndroid()) return false;
  try {
    const res = await StudyAlarm.previewAlarmSound(options);
    return Boolean(res?.playing);
  } catch {
    return false;
  }
};

export const stopNativePreviewSound = async (): Promise<void> => {
  if (!isNativeAndroid()) return;
  try {
    await StudyAlarm.stopPreviewSound();
  } catch {
    // Ignore cleanup errors
  }
};

export const pickNativeDeviceAlarmSound = async (): Promise<NativeAlarmState | null> => {
  if (!isNativeAndroid()) return null;
  try {
    return await StudyAlarm.pickDeviceAlarmSound();
  } catch {
    return null;
  }
};

export const subscribeNativeAlarmEvents = (
  onEvent: (state: NativeAlarmState) => void,
  onSync: (state: NativeAlarmState) => void
): (() => void) => {
  if (!isNativeAndroid()) return () => {};
  let disposed = false;
  const handles: PluginListenerHandle[] = [];

  void (async () => {
    try {
      const h1 = await StudyAlarm.addListener('alarmEvent', (payload) => {
        if (!disposed) onEvent(payload);
      });
      if (disposed) {
        await h1.remove();
      } else {
        handles.push(h1);
      }

      const h2 = await StudyAlarm.addListener('alarmStateSynced', (payload) => {
        if (!disposed) onSync(payload);
      });
      if (disposed) {
        await h2.remove();
      } else {
        handles.push(h2);
      }
    } catch {
      // Ignore listener setup errors outside native bridge
    }
  })();

  return () => {
    disposed = true;
    for (const h of handles) {
      void h.remove();
    }
  };
};
