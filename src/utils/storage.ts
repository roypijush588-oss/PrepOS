export interface StudyTask {
  id: number;
  date: string;
  time?: string;
  subject: string;
  title: string;
  duration: number;
  done: boolean;
}

export interface FocusSession {
  date: string;
  minutes: number;
  subject: string;
  topic: string;
  at: string;
}

export interface AppState {
  tasks: StudyTask[];
  sessions: FocusSession[];
  routineChecks: Record<string, Record<string, boolean>>;
  reminderTime: string;
  motivationalNotificationsEnabled?: boolean;
  alarmSoundId?: string;
  customAlarmSoundUri?: string;
  customAlarmSoundLabel?: string;
  examChecklist?: Record<string, boolean>;
}

export interface StoredTimerState {
  durationSec: number;
  remainingSec: number;
  timerRunning: boolean;
  timerActive: boolean;
  endAt: number | null;
  focusSubject: string;
  focusTopic: string;
}

export const STORAGE_KEY = 'madhyamik-focus-v1';
export const BACKUP_STORAGE_KEY = 'madhyamik-focus-v1-backup';
export const CLEARED_FLAG_KEY = 'madhyamik-focus-v1-cleared';
export const TIMER_STORAGE_KEY = 'madhyamik-focus-timer-v1';

const IDB_NAME = 'madhyamik-focus-db';
const IDB_VERSION = 1;
const IDB_STORE = 'stateStore';
const IDB_APP_RECORD_KEY = 'appState';
const IDB_TIMER_RECORD_KEY = 'timerState';

export const createEmptyAppState = (): AppState => ({
  tasks: [],
  sessions: [],
  routineChecks: {},
  reminderTime: '19:00',
  motivationalNotificationsEnabled: true,
  alarmSoundId: 'classic_chime',
  customAlarmSoundUri: '',
  customAlarmSoundLabel: '',
  examChecklist: {},
});

const isPlainObject = (val: unknown): val is Record<string, unknown> =>
  Boolean(val) && typeof val === 'object' && !Array.isArray(val);

const sanitizeTasks = (raw: unknown): StudyTask[] => {
  if (!Array.isArray(raw)) return [];
  const list: StudyTask[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainObject(item)) continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) continue;
    const id =
      typeof item.id === 'number' && Number.isFinite(item.id)
        ? item.id
        : Date.now() + i;
    const date =
      typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
        ? item.date
        : '';
    if (!date) continue;
    const subject =
      typeof item.subject === 'string' && item.subject.trim()
        ? item.subject.trim()
        : 'Other';
    const time =
      typeof item.time === 'string' && /^\d{2}:\d{2}$/.test(item.time)
        ? item.time
        : undefined;
    const duration =
      typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0
        ? Math.round(item.duration)
        : 25;
    list.push({
      id,
      date,
      ...(time ? { time } : {}),
      subject,
      title,
      duration,
      done: Boolean(item.done),
    });
  }
  return list;
};

const sanitizeSessions = (raw: unknown): FocusSession[] => {
  if (!Array.isArray(raw)) return [];
  const list: FocusSession[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const date =
      typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
        ? item.date
        : '';
    if (!date) continue;
    const minutes =
      typeof item.minutes === 'number' && Number.isFinite(item.minutes) && item.minutes >= 0
        ? Math.round(item.minutes)
        : 0;
    if (minutes <= 0) continue;
    list.push({
      date,
      minutes,
      subject:
        typeof item.subject === 'string' && item.subject.trim()
          ? item.subject.trim()
          : 'Other',
      topic: typeof item.topic === 'string' ? item.topic : '',
      at: typeof item.at === 'string' && item.at ? item.at : `${date}T12:00:00.000Z`,
    });
  }
  return list;
};

const sanitizeRoutineChecks = (
  raw: unknown
): Record<string, Record<string, boolean>> => {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, Record<string, boolean>> = {};
  for (const [dayKey, dayMap] of Object.entries(raw)) {
    if (!isPlainObject(dayMap)) continue;
    const cleanDayMap: Record<string, boolean> = {};
    let hasEntry = false;
    for (const [slotId, checked] of Object.entries(dayMap)) {
      if (typeof checked === 'boolean') {
        cleanDayMap[slotId] = checked;
        hasEntry = true;
      }
    }
    if (hasEntry) {
      result[dayKey] = cleanDayMap;
    }
  }
  return result;
};

const sanitizeExamChecklist = (raw: unknown): Record<string, boolean> => {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'boolean') {
      result[key] = val;
    }
  }
  return result;
};

const isRecognizedAppPayload = (raw: unknown): raw is Record<string, unknown> => {
  if (!isPlainObject(raw)) return false;
  return (
    'tasks' in raw ||
    'sessions' in raw ||
    'routineChecks' in raw ||
    'reminderTime' in raw ||
    'examChecklist' in raw
  );
};

export const normalizeAppState = (raw: unknown): AppState | null => {
  if (!isRecognizedAppPayload(raw)) return null;

  // Validate declared collection shapes if present so unrelated JSON files are rejected on import
  if ('tasks' in raw && raw.tasks !== undefined && !Array.isArray(raw.tasks)) {
    return null;
  }
  if ('sessions' in raw && raw.sessions !== undefined && !Array.isArray(raw.sessions)) {
    return null;
  }
  if (
    'routineChecks' in raw &&
    raw.routineChecks !== undefined &&
    !isPlainObject(raw.routineChecks)
  ) {
    return null;
  }
  if (
    'examChecklist' in raw &&
    raw.examChecklist !== undefined &&
    !isPlainObject(raw.examChecklist)
  ) {
    return null;
  }

  const reminderRaw =
    typeof raw.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(raw.reminderTime)
      ? raw.reminderTime
      : '19:00';

  const motivationalNotificationsEnabled =
    typeof raw.motivationalNotificationsEnabled === 'boolean'
      ? raw.motivationalNotificationsEnabled
      : true;

  const alarmSoundId =
    typeof raw.alarmSoundId === 'string' && raw.alarmSoundId.trim()
      ? raw.alarmSoundId.trim()
      : 'classic_chime';

  const customAlarmSoundUri =
    typeof raw.customAlarmSoundUri === 'string' ? raw.customAlarmSoundUri.trim() : '';

  const customAlarmSoundLabel =
    typeof raw.customAlarmSoundLabel === 'string' ? raw.customAlarmSoundLabel.trim() : '';

  return {
    tasks: sanitizeTasks(raw.tasks),
    sessions: sanitizeSessions(raw.sessions),
    routineChecks: sanitizeRoutineChecks(raw.routineChecks),
    reminderTime: reminderRaw,
    motivationalNotificationsEnabled,
    alarmSoundId,
    customAlarmSoundUri,
    customAlarmSoundLabel,
    examChecklist: sanitizeExamChecklist(raw.examChecklist),
  };
};

export const hasMeaningfulAppData = (state: AppState): boolean => {
  if (state.tasks.length > 0 || state.sessions.length > 0) return true;
  if (state.reminderTime && state.reminderTime !== '19:00') return true;
  if (state.motivationalNotificationsEnabled === false) return true;
  if (state.alarmSoundId && state.alarmSoundId !== 'classic_chime') return true;
  if (state.customAlarmSoundUri) return true;
  for (const dayChecks of Object.values(state.routineChecks)) {
    if (dayChecks && Object.values(dayChecks).some(Boolean)) return true;
  }
  if (state.examChecklist && Object.values(state.examChecklist).some(Boolean)) {
    return true;
  }
  return false;
};

export const wasDataExplicitlyCleared = (): boolean => {
  try {
    return localStorage.getItem(CLEARED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
};

export interface LoadedInitialAppState {
  state: AppState;
  recoveredFromBackup: boolean;
}

const readNormalizedFromKey = (key: string): AppState | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return normalizeAppState(parsed);
  } catch {
    return null;
  }
};

export const loadInitialAppState = (): LoadedInitialAppState => {
  const primary = readNormalizedFromKey(STORAGE_KEY);
  const backup = readNormalizedFromKey(BACKUP_STORAGE_KEY);

  if (primary && (hasMeaningfulAppData(primary) || !backup || !hasMeaningfulAppData(backup))) {
    return { state: primary, recoveredFromBackup: false };
  }

  if (backup && !wasDataExplicitlyCleared() && hasMeaningfulAppData(backup)) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(backup));
    } catch {
      // Ignore write failures during initial load
    }
    return { state: backup, recoveredFromBackup: true };
  }

  return {
    state: primary || createEmptyAppState(),
    recoveredFromBackup: false,
  };
};

export const saveAppStateToLocalStorage = (state: AppState): boolean => {
  try {
    const serialized = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, serialized);
    localStorage.setItem(BACKUP_STORAGE_KEY, serialized);
    if (hasMeaningfulAppData(state)) {
      localStorage.removeItem(CLEARED_FLAG_KEY);
    }
    return true;
  } catch {
    return false;
  }
};

const openStorageDB = (): Promise<IDBDatabase | null> => {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const readFromIDB = async (recordKey: string): Promise<unknown> => {
  const db = await openStorageDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(recordKey);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
};

const writeToIDB = async (recordKey: string, value: unknown): Promise<void> => {
  const db = await openStorageDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, recordKey);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
};

const deleteFromIDB = async (recordKey: string): Promise<void> => {
  const db = await openStorageDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(recordKey);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
};

export const saveAppStateToIndexedDB = async (state: AppState): Promise<void> => {
  await writeToIDB(IDB_APP_RECORD_KEY, {
    state,
    savedAt: Date.now(),
    version: 1,
  });
};

export const loadAppStateFromIndexedDB = async (): Promise<AppState | null> => {
  const raw = await readFromIDB(IDB_APP_RECORD_KEY);
  if (!raw) return null;
  if (isPlainObject(raw) && 'state' in raw) {
    return normalizeAppState(raw.state);
  }
  return normalizeAppState(raw);
};

export const saveTimerStateToLocalStorage = (payload: StoredTimerState): void => {
  try {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
};

export const saveTimerStateToIndexedDB = async (payload: StoredTimerState): Promise<void> => {
  await writeToIDB(IDB_TIMER_RECORD_KEY, payload);
};

export const loadTimerStateFromIndexedDB = async (): Promise<Partial<StoredTimerState> | null> => {
  const raw = await readFromIDB(IDB_TIMER_RECORD_KEY);
  return isPlainObject(raw) ? (raw as Partial<StoredTimerState>) : null;
};

export const clearAllPersistedData = async (): Promise<void> => {
  try {
    localStorage.setItem(CLEARED_FLAG_KEY, '1');
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(BACKUP_STORAGE_KEY);
    localStorage.removeItem(TIMER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  await Promise.all([
    deleteFromIDB(IDB_APP_RECORD_KEY),
    deleteFromIDB(IDB_TIMER_RECORD_KEY),
  ]);
};

export const requestPersistentBrowserStorage = async (): Promise<void> => {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      const alreadyPersisted =
        typeof navigator.storage.persisted === 'function'
          ? await navigator.storage.persisted()
          : false;
      if (!alreadyPersisted) {
        await navigator.storage.persist();
      }
    }
  } catch {
    // Ignore unsupported persistent storage permission APIs
  }
};

export const mergeAppStates = (base: AppState, extra: AppState): AppState => {
  const taskMap = new Map<number, StudyTask>();
  for (const t of base.tasks) taskMap.set(t.id, t);
  for (const t of extra.tasks) taskMap.set(t.id, t);

  const sessionMap = new Map<string, FocusSession>();
  for (const s of [...base.sessions, ...extra.sessions]) {
    sessionMap.set(`${s.date}|${s.at}|${s.subject}|${s.minutes}`, s);
  }

  const routineChecks: Record<string, Record<string, boolean>> = { ...base.routineChecks };
  for (const [key, dayMap] of Object.entries(extra.routineChecks)) {
    routineChecks[key] = { ...(routineChecks[key] || {}), ...dayMap };
  }

  return {
    tasks: Array.from(taskMap.values()),
    sessions: Array.from(sessionMap.values()),
    routineChecks,
    reminderTime: extra.reminderTime !== '19:00' ? extra.reminderTime : base.reminderTime,
    motivationalNotificationsEnabled:
      typeof extra.motivationalNotificationsEnabled === 'boolean'
        ? extra.motivationalNotificationsEnabled
        : (base.motivationalNotificationsEnabled ?? true),
    alarmSoundId:
      extra.alarmSoundId && extra.alarmSoundId !== 'classic_chime'
        ? extra.alarmSoundId
        : (base.alarmSoundId || 'classic_chime'),
    customAlarmSoundUri: extra.customAlarmSoundUri || base.customAlarmSoundUri || '',
    customAlarmSoundLabel: extra.customAlarmSoundLabel || base.customAlarmSoundLabel || '',
    examChecklist: { ...(base.examChecklist || {}), ...(extra.examChecklist || {}) },
  };
};
