import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PrepOSWorkspace from './prepos/PrepOSWorkspace';
import {
  Activity,
  AlertTriangle,
  BellRing,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Dumbbell,
  GraduationCap,
  Moon,
  Play,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import {
  DayKey,
  EXAMS,
  RoutineSlot,
  SlotCategory,
  WEEKLY_SYSTEM,
  getTodayDayKey,
} from './data/studySystem';
import {
  AppState,
  StoredTimerState,
  StudyTask,
  TIMER_STORAGE_KEY,
  clearAllPersistedData,
  createEmptyAppState,
  hasMeaningfulAppData,
  loadAppStateFromIndexedDB,
  loadInitialAppState,
  loadTimerStateFromIndexedDB,
  mergeAppStates,
  normalizeAppState,
  requestPersistentBrowserStorage,
  saveAppStateToIndexedDB,
  saveAppStateToLocalStorage,
  saveTimerStateToIndexedDB,
  saveTimerStateToLocalStorage,
  wasDataExplicitlyCleared,
} from './utils/storage';
import {
  AlarmPermissionStatus,
  NativeAlarmState,
  NativeScheduledTaskPayload,
  cancelNativeFocusTimer,
  dismissNativeAlarm,
  getNativeAlarmPermissions,
  getNativeAlarmState,
  isNativeAndroid,
  markNativeTimerSessionRecorded,
  openNativeNotificationSettings,
  pickNativeDeviceAlarmSound,
  previewNativeAlarmSound,
  requestNativeBatteryOptimizationExemption,
  requestNativeExactAlarmPermission,
  requestNativeNotificationPermission,
  scheduleNativeDailyReminder,
  scheduleNativeFocusTimer,
  scheduleNativeTestAlarm,
  setNativeAlarmSound,
  setNativeMotivationalEnabled,
  stopNativePreviewSound,
  subscribeNativeAlarmEvents,
  syncNativeTaskReminders,
} from './utils/nativeAlarm';
import {
  DEMO_ALARM_SOUNDS,
  getAlarmSoundDisplayName,
  playWebAlarmCycle,
  previewWebAlarmSound,
  sanitizeAlarmSoundId,
  stopWebAlarmPreview,
} from './utils/alarmSounds';

type PageId =
  | 'overview'
  | 'planner'
  | 'routine'
  | 'timer'
  | 'analytics'
  | 'updates'
  | 'settings'
  | 'prepos';

type TaskFilter = 'all' | 'today' | 'selected' | 'pending' | 'done';
type CalendarMode = 'week' | 'month';
type FocusSession = AppState['sessions'][number];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SUBJECT_PROGRESS_LIST = [
  'History',
  'Mathematics',
  'Physical Science',
  'Life Science',
  'Geography',
  'Bengali',
  'English',
];

const PLANNER_SUBJECTS = [
  'History',
  'Mathematics',
  'Physical Science',
  'Life Science',
  'Geography',
  'Bengali',
  'English',
  'Optional Subject',
  'Other',
];

const TIMER_SUBJECTS = [
  'History',
  'Mathematics',
  'Physical Science',
  'Life Science',
  'Geography',
  'Bengali',
  'English',
  'Other',
];

const EXAM_CHECKLIST_ITEMS = [
  'Admit card and required stationery ready',
  'Check exam centre and reporting instructions',
  'Reach the centre with enough time',
  'Read the question paper calmly first',
];

const getSlotSubjects = (slot: RoutineSlot): string[] => {
  const text = `${slot.title} ${slot.meta}`.toLowerCase();
  const matched = new Set<string>();

  if (/\bmath(?:ematics)?\b|quantitative/.test(text)) {
    matched.add('Mathematics');
  }
  if (/physical\s*(?:&\s*life\s*)?science|\bphysics\b|analytical\s*sciences?/.test(text)) {
    matched.add('Physical Science');
  }
  if (/life\s*science|physical\s*&\s*life\s*science/.test(text)) {
    matched.add('Life Science');
  }
  if (
    /\bscience\b/.test(text) &&
    !text.includes('physical science') &&
    !text.includes('life science') &&
    !text.includes('analytical science')
  ) {
    matched.add('Physical Science');
    matched.add('Life Science');
  }
  if (/\bhistory\b|humanities/.test(text)) {
    matched.add('History');
  }
  if (/\bgeography\b|humanities/.test(text)) {
    matched.add('Geography');
  }
  if (/\bbengali\b|languages/.test(text)) {
    matched.add('Bengali');
  }
  if (/\benglish\b|languages/.test(text)) {
    matched.add('English');
  }

  return Array.from(matched);
};

const todayISO = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const fmtDate = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

const minsText = (m: number): string => `${Math.floor(m / 60)}h ${m % 60}m`;

const formatTime12h = (hhmm?: string): string => {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const amPm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${amPm}`;
};

const computeTaskTriggerMillis = (dateISO: string, timeHHmm?: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO) || !timeHHmm || !/^\d{2}:\d{2}$/.test(timeHHmm)) {
    return null;
  }
  const [y, mo, d] = dateISO.split('-').map(Number);
  const [h, mi] = timeHHmm.split(':').map(Number);
  const dt = new Date(y, mo - 1, d, h, mi, 0, 0);
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
};

const getBatteryCompletionVars = (percent: number): React.CSSProperties => {
  const p = Math.max(0, Math.min(100, percent));
  // Smooth battery-indicator hue: 0% vibrant red (2deg) -> 50% vivid gold (45deg) -> 100% emerald green (146deg)
  const hue = p <= 50 ? 2 + (p / 50) * 43 : 45 + ((p - 50) / 50) * 101;
  const h = Math.round(hue * 10) / 10;
  const sat = p <= 50 ? 96 : 92;
  const fgLight = p <= 35 ? 65 : p <= 75 ? 60 : 57;
  const bgAlpha = p === 100 ? 0.25 : p === 0 ? 0.23 : 0.21;
  const borderAlpha = p === 100 ? 0.65 : p === 0 ? 0.54 : 0.46;
  const glow =
    p >= 80
      ? `0 0 12px hsla(${h}, 95%, 54%, ${p === 100 ? 0.38 : 0.22})`
      : p === 0
        ? `0 0 8px hsla(${h}, 95%, 56%, 0.2)`
        : 'none';

  return {
    '--bat-fg': `hsl(${h}, ${sat}%, ${fgLight}%)`,
    '--bat-bg': `hsla(${h}, ${sat}%, 52%, ${bgAlpha})`,
    '--bat-border': `hsla(${h}, 96%, 64%, ${borderAlpha})`,
    '--bat-bar': `linear-gradient(90deg, hsl(${Math.max(2, h - 12)}, ${sat}%, 52%), hsl(${h}, ${sat}%, 58%))`,
    '--bat-glow': glow,
  } as React.CSSProperties;
};

const dayDiff = (date: string): number => {
  const a = new Date(`${todayISO()}T00:00:00`);
  const b = new Date(`${date}T00:00:00`);
  return Math.max(0, Math.ceil((b.getTime() - a.getTime()) / 86400000));
};

const parseTimeToMinutes = (timeStr?: string): number | null => {
  if (!timeStr) return null;
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const mins = Number(m[2]);
  const mer = m[3].toUpperCase();
  if (mer === 'AM') {
    if (h === 12) h = 0;
  } else if (h !== 12) {
    h += 12;
  }
  return h * 60 + mins;
};

const DAY_INDEX_MAP: DayKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const getDayKeyForISO = (iso: string): DayKey => {
  const idx = new Date(`${iso}T12:00:00`).getDay();
  return DAY_INDEX_MAP[idx];
};

const getWeekDates = (anchorISO: string): string[] => {
  const d = new Date(`${anchorISO}T12:00:00`);
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mondayISO = addDays(anchorISO, diffToMon);
  return Array.from({ length: 7 }, (_, i) => addDays(mondayISO, i));
};

const getMonthGridDates = (anchorISO: string): { iso: string; inMonth: boolean }[] => {
  const d = new Date(`${anchorISO}T12:00:00`);
  const year = d.getFullYear();
  const month = d.getMonth();
  const firstISO = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const firstDay = new Date(`${firstISO}T12:00:00`).getDay();
  const leadDays = firstDay === 0 ? 6 : firstDay - 1;
  const gridStartISO = addDays(firstISO, -leadDays);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((leadDays + daysInMonth) / 7) * 7;
  return Array.from({ length: totalCells }, (_, i) => {
    const iso = addDays(gridStartISO, i);
    const cellMonth = Number(iso.slice(5, 7)) - 1;
    return { iso, inMonth: cellMonth === month };
  });
};

const shiftMonth = (anchorISO: string, delta: number): string => {
  const [y, m] = anchorISO.split('-').map(Number);
  const target = new Date(y, m - 1 + delta, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-01`;
};

const formatMonthYear = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

const formatWeekRange = (weekDates: string[]): string => {
  const first = new Date(`${weekDates[0]}T12:00:00`);
  const last = new Date(`${weekDates[6]}T12:00:00`);
  const sameMonth = first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear();
  const firstStr = first.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: sameMonth ? undefined : 'short',
  });
  const lastStr = last.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${firstStr} – ${lastStr}`;
};

interface InitialTimerResolved {
  durationSec: number;
  remainingSec: number;
  timerRunning: boolean;
  timerActive: boolean;
  endAt: number | null;
  focusSubject: string;
  focusTopic: string;
  expiredSession: { mins: number; subject: string; topic: string } | null;
}

const resolveTimerSnapshot = (
  saved: Partial<StoredTimerState> | null
): InitialTimerResolved => {
  const fallback: InitialTimerResolved = {
    durationSec: 25 * 60,
    remainingSec: 25 * 60,
    timerRunning: false,
    timerActive: false,
    endAt: null,
    focusSubject: 'History',
    focusTopic: '',
    expiredSession: null,
  };
  if (!saved || typeof saved.durationSec !== 'number' || saved.durationSec <= 0) {
    return fallback;
  }
  const durationSec = Math.min(99 * 3600 + 59 * 60 + 59, Math.max(1, saved.durationSec));
  const focusSubject = typeof saved.focusSubject === 'string' ? saved.focusSubject : 'History';
  const focusTopic = typeof saved.focusTopic === 'string' ? saved.focusTopic : '';

  if (saved.timerRunning && typeof saved.endAt === 'number') {
    const secsLeft = Math.ceil((saved.endAt - Date.now()) / 1000);
    if (secsLeft > 0) {
      return {
        durationSec,
        remainingSec: secsLeft,
        timerRunning: true,
        timerActive: true,
        endAt: saved.endAt,
        focusSubject,
        focusTopic,
        expiredSession: null,
      };
    }
    return {
      durationSec,
      remainingSec: 0,
      timerRunning: false,
      timerActive: true,
      endAt: null,
      focusSubject,
      focusTopic,
      expiredSession: {
        mins: Math.max(1, Math.round(durationSec / 60)),
        subject: focusSubject,
        topic: focusTopic.trim(),
      },
    };
  }

  if (saved.timerActive) {
    const remainingSec =
      typeof saved.remainingSec === 'number'
        ? Math.max(0, Math.min(durationSec, saved.remainingSec))
        : durationSec;
    return {
      durationSec,
      remainingSec,
      timerRunning: false,
      timerActive: true,
      endAt: null,
      focusSubject,
      focusTopic,
      expiredSession: null,
    };
  }

  return {
    durationSec,
    remainingSec: durationSec,
    timerRunning: false,
    timerActive: false,
    endAt: null,
    focusSubject,
    focusTopic,
    expiredSession: null,
  };
};

const loadInitialTimerSnapshot = (): InitialTimerResolved => {
  try {
    const saved = JSON.parse(localStorage.getItem(TIMER_STORAGE_KEY) || 'null') as
      | Partial<StoredTimerState>
      | null;
    return resolveTimerSnapshot(saved);
  } catch {
    return resolveTimerSnapshot(null);
  }
};

function BrandLogo() {
  return (
    <div className="brand-mark">
      <svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
        <path d="m9 9 2 2 4-4" />
      </svg>
    </div>
  );
}

function SlotIcon({ category, title }: { category: SlotCategory; title: string }) {
  const lower = title.toLowerCase();
  if (lower.includes('workout')) return <Dumbbell size={18} />;
  if (lower.includes('sleep')) return <Moon size={18} />;
  if (category === 'routine' || category === 'health') return <Activity size={18} />;
  if (category === 'tuition') return <GraduationCap size={18} />;
  if (category === 'break') return <Coffee size={18} />;
  if (category === 'error') return <AlertTriangle size={18} />;
  if (category === 'recall' || category === 'prep') return <Sparkles size={18} />;
  return <BookOpen size={18} />;
}

const WHEEL_ITEM_HEIGHT = 56;

function TimerWheelColumn({
  label,
  value,
  max,
  active,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  active: boolean;
  onChange: (val: number) => void;
}) {
  const count = max + 1;
  const listRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef(false);
  const recenterTimerRef = useRef<number | null>(null);

  const items = useMemo(
    () => Array.from({ length: count * 3 }, (_, idx) => idx % count),
    [count]
  );

  useEffect(() => {
    const el = listRef.current;
    if (!el || !active) return;
    const currentCenterIdx = Math.round(el.scrollTop / WHEEL_ITEM_HEIGHT) + 1;
    const currentVal = ((currentCenterIdx % count) + count) % count;
    const targetTop = (count + value - 1) * WHEEL_ITEM_HEIGHT;
    if (currentVal !== value || el.scrollTop === 0) {
      syncingRef.current = true;
      el.scrollTop = targetTop;
      requestAnimationFrame(() => {
        syncingRef.current = false;
      });
    }
  }, [value, active, count]);

  useEffect(() => {
    return () => {
      if (recenterTimerRef.current !== null) {
        window.clearTimeout(recenterTimerRef.current);
      }
    };
  }, []);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el || syncingRef.current) return;
    const centerIdx = Math.round(el.scrollTop / WHEEL_ITEM_HEIGHT) + 1;
    const nextVal = ((centerIdx % count) + count) % count;
    if (nextVal !== value) {
      onChange(nextVal);
    }
    if (recenterTimerRef.current !== null) {
      window.clearTimeout(recenterTimerRef.current);
    }
    recenterTimerRef.current = window.setTimeout(() => {
      if (!listRef.current) return;
      const settledIdx = Math.round(listRef.current.scrollTop / WHEEL_ITEM_HEIGHT) + 1;
      if (settledIdx < count || settledIdx >= count * 2) {
        const settledVal = ((settledIdx % count) + count) % count;
        syncingRef.current = true;
        listRef.current.scrollTop = (count + settledVal - 1) * WHEEL_ITEM_HEIGHT;
        requestAnimationFrame(() => {
          syncingRef.current = false;
        });
      }
    }, 140);
  };

  const stepBy = (delta: number) => {
    const el = listRef.current;
    const nextVal = (value + delta + count) % count;
    onChange(nextVal);
    if (el) {
      el.scrollTo({
        top: el.scrollTop + delta * WHEEL_ITEM_HEIGHT,
        behavior: 'smooth',
      });
    }
  };

  return (
    <div className="wheel-col">
      <div className="wheel-label">{label}</div>
      <div className="wheel-viewport">
        <div ref={listRef} className="wheel-scroll" onScroll={handleScroll} aria-label={label}>
          {items.map((num, idx) => (
            <button
              key={idx}
              type="button"
              tabIndex={-1}
              className={`wheel-item ${num === value ? 'selected' : ''}`}
              onClick={() => {
                const centerIdx = listRef.current
                  ? Math.round(listRef.current.scrollTop / WHEEL_ITEM_HEIGHT) + 1
                  : count + value;
                const diff = idx - centerIdx;
                if (diff !== 0) {
                  stepBy(diff > 0 ? 1 : -1);
                }
              }}
            >
              {String(num).padStart(2, '0')}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function WeekBars({ sessions }: { sessions: FocusSession[] }) {
  const labels = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const today = todayISO();
  const dates = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const vals = dates.map((d) =>
    sessions.filter((s) => s.date === d).reduce((a, s) => a + s.minutes, 0)
  );
  const max = Math.max(60, ...vals);

  return (
    <div className="week-bars">
      {dates.map((d, i) => {
        const dayIndex = new Date(`${d}T12:00:00`).getDay();
        const barHeight = Math.max(3, (vals[i] / max) * 78);
        return (
          <div className="week-bar-wrap" key={d}>
            <div className="week-val">{vals[i] ? minsText(vals[i]) : ''}</div>
            <div className="week-bar" style={{ height: `${barHeight}px` }} />
            <div className="week-label">{labels[dayIndex]}</div>
          </div>
        );
      })}
    </div>
  );
}

function TaskItemRow({
  task,
  onToggle,
  onEdit,
  onDelete,
}: {
  task: StudyTask;
  onToggle: (id: number, done: boolean) => void;
  onEdit: (task: StudyTask) => void;
  onDelete: (id: number) => void;
}) {
  return (
    <div className={`task ${task.done ? 'done' : ''}`}>
      <input
        type="checkbox"
        checked={task.done}
        onChange={(e) => onToggle(task.id, e.target.checked)}
        aria-label="Mark task completed"
      />
      <div className="task-main">
        <div className="task-name">{task.title}</div>
        <div className="task-meta">
          {task.subject}
          {task.time ? ` · ${formatTime12h(task.time)}` : ''} · {task.duration} min ·{' '}
          {fmtDate(task.date)}
        </div>
      </div>
      <span className={`tag ${task.done ? 'teal' : ''}`}>
        {task.done ? 'Done' : 'Planned'}
      </span>
      <button
        type="button"
        className="text-link"
        onClick={() => onEdit(task)}
        title="Edit task"
        aria-label={`Edit ${task.title}`}
      >
        ✎
      </button>
      <button
        type="button"
        className="text-link"
        onClick={() => onDelete(task.id)}
        title="Delete task"
        aria-label={`Delete ${task.title}`}
      >
        ✕
      </button>
    </div>
  );
}

export default function App({ onOpenSimple }: { onOpenSimple?: () => void } = {}) {
  const initialLoadRef = useRef<ReturnType<typeof loadInitialAppState> | null>(null);
  if (initialLoadRef.current === null) {
    initialLoadRef.current = loadInitialAppState();
  }
  const [state, setState] = useState<AppState>(() => initialLoadRef.current!.state);
  const hydrationDoneRef = useRef(hasMeaningfulAppData(initialLoadRef.current.state));
  const stateRef = useRef(state);
  stateRef.current = state;

  const [activePage, setActivePage] = useState<PageId>('overview');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('week');
  const [calendarAnchor, setCalendarAnchor] = useState<string>(todayISO);
  const plannerTopRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Toast
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
    }, 2400);
  }, []);

  // Persist state to primary localStorage, rolling shadow backup, and IndexedDB mirror
  useEffect(() => {
    if (!hydrationDoneRef.current && !hasMeaningfulAppData(state)) {
      return;
    }
    saveAppStateToLocalStorage(state);
    void saveAppStateToIndexedDB(state);
  }, [state]);

  // Connectivity state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Register offline-first service worker safely
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let active = true;

    const registerSW = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        if (!active) return;
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showToast('Updated offline cache is ready');
            }
          });
        });
      } catch {
        // Ignore service worker registration errors on restricted environments
      }
    };

    if (document.readyState === 'complete') {
      registerSW();
      return () => {
        active = false;
      };
    }

    window.addEventListener('load', registerSW, { once: true });
    return () => {
      active = false;
      window.removeEventListener('load', registerSW);
    };
  }, [showToast]);

  // Install prompt
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      installPromptRef.current = e as BeforeInstallPromptEvent;
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallClick = async () => {
    if (installPromptRef.current) {
      await installPromptRef.current.prompt();
      await installPromptRef.current.userChoice;
      installPromptRef.current = null;
    } else {
      showToast('Use your browser menu and choose “Add to Home screen” when available.');
    }
  };

  // Daily reminder scheduling (Android AlarmManager on native APK; setTimeout fallback on web)
  const nativeAndroid = isNativeAndroid();
  const reminderTimeoutRef = useRef<number | null>(null);
  const [reminderInput, setReminderInput] = useState(state.reminderTime || '19:00');
  const [alarmPermissions, setAlarmPermissions] = useState<AlarmPermissionStatus | null>(null);
  const [nativeOverlayAlarm, setNativeOverlayAlarm] = useState<{
    title: string;
    body: string;
  } | null>(null);

  const refreshAlarmPermissions = useCallback(async () => {
    if (!nativeAndroid) return null;
    const status = await getNativeAlarmPermissions();
    if (status) {
      setAlarmPermissions(status);
    }
    return status;
  }, [nativeAndroid]);

  useEffect(() => {
    setReminderInput(state.reminderTime || '19:00');
  }, [state.reminderTime]);

  const scheduleReminder = useCallback(
    (timeStr: string) => {
      const cleanTime = timeStr || '19:00';
      if (nativeAndroid) {
        if (reminderTimeoutRef.current !== null) {
          window.clearTimeout(reminderTimeoutRef.current);
          reminderTimeoutRef.current = null;
        }
        void scheduleNativeDailyReminder({ time: cleanTime, enabled: true });
        return;
      }

      if (reminderTimeoutRef.current !== null) {
        window.clearTimeout(reminderTimeoutRef.current);
      }
      const [h, m] = cleanTime.split(':').map(Number);
      const now = new Date();
      const next = new Date();
      next.setHours(h, m, 0, 0);
      if (next <= now) {
        next.setDate(next.getDate() + 1);
      }
      reminderTimeoutRef.current = window.setTimeout(() => {
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('Madhyamik Focus', {
            body: 'Your planned study time is here. Open your study plan and choose one small task.',
          });
        }
        scheduleReminder(cleanTime);
      }, next.getTime() - now.getTime());
    },
    [nativeAndroid]
  );

  useEffect(() => {
    if (nativeAndroid) {
      void scheduleNativeDailyReminder({
        time: state.reminderTime || '19:00',
        enabled: true,
      });
      return;
    }
    scheduleReminder(state.reminderTime || '19:00');
    return () => {
      if (reminderTimeoutRef.current !== null) {
        window.clearTimeout(reminderTimeoutRef.current);
      }
    };
  }, [nativeAndroid, state.reminderTime, scheduleReminder]);

  const requestNotifications = async () => {
    if (nativeAndroid) {
      let status = await requestNativeNotificationPermission();
      if (status && !status.notificationsGranted) {
        status = await openNativeNotificationSettings();
      }
      if (status && status.notificationsGranted && !status.exactAlarmGranted) {
        status = await requestNativeExactAlarmPermission();
      }
      if (status) {
        setAlarmPermissions(status);
        if (status.notificationsGranted && status.exactAlarmGranted) {
          showToast('Alarm notifications & exact alarms enabled');
        } else if (status.notificationsGranted) {
          showToast('Notifications enabled. Allow exact alarms for precise background timing.');
        } else {
          showToast('Notification permission is required for background alarms');
        }
      }
      return;
    }

    if (!('Notification' in window)) {
      showToast('Notifications are not supported by this browser');
      return;
    }
    const p = await Notification.requestPermission();
    showToast(
      p === 'granted'
        ? 'Notifications enabled'
        : p === 'denied'
          ? 'Notifications were blocked'
          : 'Permission not granted'
    );
  };

  const requestExactAlarms = async () => {
    if (!nativeAndroid) return;
    const status = await requestNativeExactAlarmPermission();
    if (status) {
      setAlarmPermissions(status);
      showToast(
        status.exactAlarmGranted
          ? 'Exact alarm permission granted'
          : 'Enable "Alarms & reminders" for exact timing'
      );
    }
  };

  const requestBatteryExemption = async () => {
    if (!nativeAndroid) return;
    const status = await requestNativeBatteryOptimizationExemption();
    if (status) {
      setAlarmPermissions(status);
      showToast(
        status.batteryOptimizationIgnored
          ? 'Unrestricted background battery enabled'
          : 'Allow unrestricted battery usage for reliable background reminders'
      );
    }
  };

  const navigate = (page: PageId) => {
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Planner custom task form state
  const [taskDate, setTaskDate] = useState(todayISO);
  const [taskTime, setTaskTime] = useState('18:00');
  const [taskSubject, setTaskSubject] = useState('History');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDuration, setTaskDuration] = useState(25);
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
  const [addTaskModalOpen, setAddTaskModalOpen] = useState(false);

  const openAddTaskModal = () => {
    setEditingTaskId(null);
    setTaskDate(selectedDate);
    setTaskTime('18:00');
    setTaskSubject('History');
    setTaskTitle('');
    setTaskDuration(25);
    setAddTaskModalOpen(true);
  };

  const openEditTaskModal = (task: StudyTask) => {
    setEditingTaskId(task.id);
    setTaskDate(task.date);
    setTaskTime(task.time || '');
    setTaskSubject(task.subject);
    setTaskTitle(task.title);
    setTaskDuration(task.duration);
    setAddTaskModalOpen(true);
  };

  const handleSaveTask = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = taskTitle.trim();
    if (!trimmed) return;
    const cleanTime = /^\d{2}:\d{2}$/.test(taskTime) ? taskTime : undefined;
    if (editingTaskId !== null) {
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === editingTaskId
            ? {
                ...t,
                date: taskDate,
                time: cleanTime,
                subject: taskSubject,
                title: trimmed,
                duration: taskDuration,
              }
            : t
        ),
      }));
      setEditingTaskId(null);
      setTaskTitle('');
      setAddTaskModalOpen(false);
      showToast('Task updated');
      return;
    }
    setState((prev) => ({
      ...prev,
      tasks: [
        ...prev.tasks,
        {
          id: Date.now(),
          date: taskDate,
          ...(cleanTime ? { time: cleanTime } : {}),
          subject: taskSubject,
          title: trimmed,
          duration: taskDuration,
          done: false,
        },
      ],
    }));
    setTaskTitle('');
    setAddTaskModalOpen(false);
    showToast('Task added to your plan');
  };

  const toggleTask = (id: number, done: boolean) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === id ? { ...t, done } : t)),
    }));
  };

  const deleteTask = (id: number) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== id),
    }));
    showToast('Task removed');
  };

  const today = todayISO();
  const todayDayKey = getTodayDayKey();
  const todayDayPlan = WEEKLY_SYSTEM[todayDayKey];
  const activeDayKey = getDayKeyForISO(selectedDate);
  const activeDayPlan = WEEKLY_SYSTEM[activeDayKey];

  const selectedDayChecks = state.routineChecks[`${selectedDate}:${activeDayKey}`] || {};
  const todayChecks = state.routineChecks[`${today}:${todayDayKey}`] || {};

  const toggleRoutineSlot = (dateISO: string, dayKey: DayKey, slotId: string) => {
    const k = `${dateISO}:${dayKey}`;
    setState((prev) => {
      const current = prev.routineChecks[k] || {};
      return {
        ...prev,
        routineChecks: {
          ...prev.routineChecks,
          [k]: {
            ...current,
            [slotId]: !current[slotId],
          },
        },
      };
    });
  };

  const getDayProgress = useCallback(
    (iso: string) => {
      const dk = getDayKeyForISO(iso);
      const plan = WEEKLY_SYSTEM[dk];
      const checks = state.routineChecks[`${iso}:${dk}`] || {};
      const routineDone = plan.slots.filter((s) => checks[s.id]).length;
      const routineTotal = plan.slots.length;
      const dayExtraTasks = state.tasks.filter((t) => t.date === iso);
      const extraDone = dayExtraTasks.filter((t) => t.done).length;
      const extraTotal = dayExtraTasks.length;
      const done = routineDone + extraDone;
      const total = routineTotal + extraTotal;
      const percent = total ? Math.round((done / total) * 100) : 0;
      return { routineDone, routineTotal, extraDone, extraTotal, done, total, percent };
    },
    [state.routineChecks, state.tasks]
  );

  const selectedDayProgress = useMemo(
    () => getDayProgress(selectedDate),
    [getDayProgress, selectedDate]
  );

  const weekDates = useMemo(() => getWeekDates(calendarAnchor), [calendarAnchor]);
  const monthGridDates = useMemo(() => getMonthGridDates(calendarAnchor), [calendarAnchor]);

  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  const [earlierExpanded, setEarlierExpanded] = useState(true);

  useEffect(() => {
    const syncClock = () => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    };
    const id = window.setInterval(syncClock, 30000);
    window.addEventListener('focus', syncClock);
    document.addEventListener('visibilitychange', syncClock);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', syncClock);
      document.removeEventListener('visibilitychange', syncClock);
    };
  }, []);

  const todayOverviewSlots = useMemo(() => {
    const nonBreak = todayDayPlan.slots.filter((s) => s.category !== 'break');
    const upcoming: { slot: RoutineSlot; isNow: boolean }[] = [];
    for (const slot of nonBreak) {
      const startMin = parseTimeToMinutes(slot.start) ?? 0;
      const rawEnd = parseTimeToMinutes(slot.end);
      const effectiveEndMin =
        rawEnd === null ? startMin + 30 : rawEnd <= startMin ? 1440 : rawEnd;
      if (effectiveEndMin > nowMinutes) {
        upcoming.push({
          slot,
          isNow: nowMinutes >= startMin && nowMinutes < effectiveEndMin,
        });
      }
    }
    return upcoming.slice(0, 5);
  }, [todayDayPlan.slots, nowMinutes]);

  const { activeAndUpcomingSlots, earlierSlots } = useMemo(() => {
    if (selectedDate !== today) {
      return {
        activeAndUpcomingSlots: activeDayPlan.slots.map((slot) => ({
          slot,
          status: undefined as 'now' | 'next' | undefined,
        })),
        earlierSlots: [] as RoutineSlot[],
      };
    }

    const upcoming: { slot: RoutineSlot; status?: 'now' | 'next' }[] = [];
    const earlier: RoutineSlot[] = [];
    let hasCurrentNow = false;

    for (const slot of activeDayPlan.slots) {
      const startMin = parseTimeToMinutes(slot.start) ?? 0;
      const rawEnd = parseTimeToMinutes(slot.end);
      const effectiveEndMin =
        rawEnd === null ? startMin + 30 : rawEnd <= startMin ? 1440 : rawEnd;

      if (effectiveEndMin <= nowMinutes) {
        earlier.push(slot);
      } else {
        const isNow = nowMinutes >= startMin && nowMinutes < effectiveEndMin;
        if (isNow) hasCurrentNow = true;
        upcoming.push({ slot, status: isNow ? 'now' : undefined });
      }
    }

    if (!hasCurrentNow && upcoming.length > 0) {
      upcoming[0] = { ...upcoming[0], status: 'next' };
    }

    return { activeAndUpcomingSlots: upcoming, earlierSlots: earlier };
  }, [activeDayPlan.slots, selectedDate, today, nowMinutes]);

  const earlierMissedCount = useMemo(
    () => earlierSlots.filter((s) => !selectedDayChecks[s.id]).length,
    [earlierSlots, selectedDayChecks]
  );

  // Focus timer state (persisted across page refreshes via stored endAt)
  const initialTimerRef = useRef<InitialTimerResolved | null>(null);
  if (initialTimerRef.current === null) {
    initialTimerRef.current = loadInitialTimerSnapshot();
  }
  const initTimer = initialTimerRef.current;

  const [durationSec, setDurationSec] = useState(initTimer.durationSec);
  const [remainingSec, setRemainingSec] = useState(initTimer.remainingSec);
  const [timerRunning, setTimerRunning] = useState(initTimer.timerRunning);
  const [timerActive, setTimerActive] = useState(initTimer.timerActive);
  const [timerAlarmActive, setTimerAlarmActive] = useState(
    !nativeAndroid && Boolean(initTimer.expiredSession)
  );
  const [completedSessionInfo, setCompletedSessionInfo] = useState<{
    mins: number;
    subject: string;
    topic: string;
  } | null>(initTimer.expiredSession);
  const [focusSubject, setFocusSubject] = useState(initTimer.focusSubject);
  const [focusTopic, setFocusTopic] = useState(initTimer.focusTopic);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const endAtRef = useRef<number | null>(initTimer.endAt);
  const completedRef = useRef(Boolean(initTimer.expiredSession));
  const pendingExpiredRef = useRef(initTimer.expiredSession);
  const timerModifiedRef = useRef(false);
  const timerPayloadRef = useRef<StoredTimerState>({
    durationSec: initTimer.durationSec,
    remainingSec: initTimer.remainingSec,
    timerRunning: initTimer.timerRunning,
    timerActive: initTimer.timerActive,
    endAt: initTimer.endAt,
    focusSubject: initTimer.focusSubject,
    focusTopic: initTimer.focusTopic,
  });

  const selectedAlarmSoundId = sanitizeAlarmSoundId(state.alarmSoundId);
  const selectedAlarmSoundLabel = getAlarmSoundDisplayName(
    selectedAlarmSoundId,
    state.customAlarmSoundLabel
  );
  const [previewingSoundId, setPreviewingSoundId] = useState<string | null>(null);
  const previewTimerRef = useRef<number | null>(null);

  const stopSoundPreview = useCallback(() => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setPreviewingSoundId(null);
    stopWebAlarmPreview();
    if (nativeAndroid) {
      void stopNativePreviewSound();
    }
  }, [nativeAndroid]);

  const toggleSoundPreview = useCallback(
    (soundId: string, customUri?: string) => {
      if (previewingSoundId === soundId) {
        stopSoundPreview();
        return;
      }
      stopSoundPreview();
      setPreviewingSoundId(soundId);

      if (nativeAndroid) {
        void previewNativeAlarmSound({ soundId, customUri }).then((playing) => {
          if (!playing) {
            setPreviewingSoundId(null);
          }
        });
        previewTimerRef.current = window.setTimeout(() => {
          setPreviewingSoundId((cur) => (cur === soundId ? null : cur));
        }, 4100);
        return;
      }

      previewWebAlarmSound(soundId, () => {
        setPreviewingSoundId((cur) => (cur === soundId ? null : cur));
      });
    },
    [nativeAndroid, previewingSoundId, stopSoundPreview]
  );

  const selectAlarmSound = useCallback(
    (soundId: string, customUri?: string, customLabel?: string) => {
      const cleanId = sanitizeAlarmSoundId(soundId);
      setState((prev) => ({
        ...prev,
        alarmSoundId: cleanId,
        customAlarmSoundUri:
          customUri !== undefined ? customUri : prev.customAlarmSoundUri || '',
        customAlarmSoundLabel:
          customLabel !== undefined ? customLabel : prev.customAlarmSoundLabel || '',
      }));
      if (nativeAndroid) {
        void setNativeAlarmSound({
          soundId: cleanId,
          customUri: customUri !== undefined ? customUri : stateRef.current.customAlarmSoundUri || '',
          customLabel:
            customLabel !== undefined ? customLabel : stateRef.current.customAlarmSoundLabel || '',
        });
      }
      const label = getAlarmSoundDisplayName(
        cleanId,
        customLabel !== undefined ? customLabel : stateRef.current.customAlarmSoundLabel
      );
      showToast(`Alarm sound: ${label}`);
    },
    [nativeAndroid, showToast]
  );

  const handlePickDeviceSound = useCallback(async () => {
    if (!nativeAndroid) return;
    stopSoundPreview();
    const res = await pickNativeDeviceAlarmSound();
    if (res?.picked && res.alarmSoundId === 'device_custom') {
      setState((prev) => ({
        ...prev,
        alarmSoundId: 'device_custom',
        customAlarmSoundUri: res.customAlarmSoundUri || '',
        customAlarmSoundLabel: res.customAlarmSoundLabel || 'Custom Phone Ringtone',
      }));
      showToast(`Alarm sound: ${res.customAlarmSoundLabel || 'Custom Phone Ringtone'}`);
    }
  }, [nativeAndroid, showToast, stopSoundPreview]);

  useEffect(() => {
    return () => {
      stopSoundPreview();
    };
  }, [stopSoundPreview]);

  const unlockAudio = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Ignore audio errors on restricted devices
    }
  }, []);

  const playTimerCompleteSound = useCallback(() => {
    playWebAlarmCycle(stateRef.current.alarmSoundId || 'classic_chime', audioCtxRef);
  }, []);

  const triggerTimerVibration = useCallback(() => {
    try {
      if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate([300, 140, 300, 140, 450]);
      }
    } catch {
      // Ignore vibration errors on unsupported browsers
    }
  }, []);

  const stopTimerAlarm = useCallback(() => {
    setTimerAlarmActive(false);
    setNativeOverlayAlarm(null);
    stopSoundPreview();
    if (nativeAndroid) {
      void dismissNativeAlarm();
    }
    try {
      if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(0);
      }
    } catch {
      // Ignore vibration errors on unsupported browsers
    }
  }, [nativeAndroid, stopSoundPreview]);

  useEffect(() => {
    if (!timerAlarmActive || nativeAndroid) return;
    stopSoundPreview();
    playTimerCompleteSound();
    triggerTimerVibration();
    const alarmId = window.setInterval(() => {
      playTimerCompleteSound();
      triggerTimerVibration();
    }, 2900);
    return () => {
      window.clearInterval(alarmId);
      try {
        if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
          navigator.vibrate(0);
        }
      } catch {
        // Ignore
      }
    };
  }, [
    timerAlarmActive,
    nativeAndroid,
    playTimerCompleteSound,
    triggerTimerVibration,
    stopSoundPreview,
  ]);

  const applyNativeAlarmSync = useCallback(
    (nativeState: NativeAlarmState | null) => {
      if (!nativeState) return;
      setAlarmPermissions({
        isNative: nativeState.isNative,
        sdkInt: nativeState.sdkInt,
        notificationsGranted: nativeState.notificationsGranted,
        exactAlarmGranted: nativeState.exactAlarmGranted,
        batteryOptimizationIgnored: nativeState.batteryOptimizationIgnored,
      });

      if (nativeState.eventKind === 'task_reminder') {
        showToast(
          nativeState.body
            ? `Study Reminder: ${nativeState.body}`
            : 'Study task reminder sent'
        );
      } else if (nativeState.eventKind === 'motivational') {
        showToast(nativeState.body || 'Stay focused on your Madhyamik goals.');
      }

      if (nativeState.eventKind === 'dismissed') {
        setTimerAlarmActive(false);
        setNativeOverlayAlarm(null);
      }

      if (nativeState.ringingActive) {
        if (nativeState.ringingType === 'focus_timer') {
          setTimerAlarmActive(true);
          setNativeOverlayAlarm(null);
        } else {
          setNativeOverlayAlarm({
            title: nativeState.ringingTitle || 'Madhyamik Focus',
            body: nativeState.ringingBody || 'Scheduled study alarm is ringing.',
          });
        }
      } else if (nativeState.eventKind === 'dismissed') {
        setNativeOverlayAlarm(null);
      }

      if (nativeState.timerFired && !nativeState.timerSessionRecorded && !completedRef.current) {
        completedRef.current = true;
        endAtRef.current = null;
        setTimerRunning(false);
        setTimerActive(true);
        setRemainingSec(0);
        const mins = Math.max(1, Math.round((nativeState.timerDurationSec || durationSec) / 60));
        const subj = nativeState.timerSubject || focusSubject;
        const topic = (nativeState.timerTopic || '').trim();
        setCompletedSessionInfo({ mins, subject: subj, topic });
        if (nativeState.ringingActive) {
          setTimerAlarmActive(true);
        }
        setState((s) => ({
          ...s,
          sessions: [
            ...s.sessions,
            {
              date: todayISO(),
              minutes: mins,
              subject: subj,
              topic,
              at: new Date().toISOString(),
            },
          ],
        }));
        void markNativeTimerSessionRecorded();
        showToast('Focus session saved');
      } else if (
        nativeState.timerActive &&
        nativeState.timerTriggerAt > Date.now() &&
        !timerModifiedRef.current &&
        !endAtRef.current
      ) {
        const secsLeft = Math.max(1, Math.ceil((nativeState.timerTriggerAt - Date.now()) / 1000));
        setDurationSec(nativeState.timerDurationSec || secsLeft);
        setRemainingSec(secsLeft);
        setFocusSubject(nativeState.timerSubject || 'History');
        setFocusTopic(nativeState.timerTopic || '');
        endAtRef.current = nativeState.timerTriggerAt;
        completedRef.current = false;
        setTimerActive(true);
        setTimerRunning(true);
      }
    },
    [durationSec, focusSubject, showToast]
  );

  useEffect(() => {
    if (!nativeAndroid) return;
    void refreshAlarmPermissions();
    void getNativeAlarmState().then((st) => {
      if (st) applyNativeAlarmSync(st);
    });
    return subscribeNativeAlarmEvents(
      (eventState) => applyNativeAlarmSync(eventState),
      (syncState) => applyNativeAlarmSync(syncState)
    );
  }, [nativeAndroid, refreshAlarmPermissions, applyNativeAlarmSync]);

  // Keep native Android task reminders synced whenever study tasks are added, edited, completed, or deleted
  useEffect(() => {
    if (!nativeAndroid) return;
    const now = Date.now();
    const scheduled: NativeScheduledTaskPayload[] = [];
    for (const t of state.tasks) {
      if (t.done || !t.time) continue;
      const triggerAtMillis = computeTaskTriggerMillis(t.date, t.time);
      if (triggerAtMillis !== null && triggerAtMillis > now + 500) {
        scheduled.push({
          id: t.id,
          title: t.title,
          subject: t.subject,
          date: t.date,
          time: t.time,
          triggerAtMillis,
        });
      }
    }
    void syncNativeTaskReminders(scheduled);
  }, [nativeAndroid, state.tasks]);

  // Keep separate motivational notifications setting synced with native AlarmManager
  useEffect(() => {
    if (!nativeAndroid) return;
    void setNativeMotivationalEnabled(state.motivationalNotificationsEnabled !== false);
  }, [nativeAndroid, state.motivationalNotificationsEnabled]);

  // Keep selected alarm sound synced with native AlarmStore
  useEffect(() => {
    if (!nativeAndroid) return;
    void setNativeAlarmSound({
      soundId: sanitizeAlarmSoundId(state.alarmSoundId),
      customUri: state.customAlarmSoundUri || '',
      customLabel: state.customAlarmSoundLabel || '',
    });
  }, [
    nativeAndroid,
    state.alarmSoundId,
    state.customAlarmSoundUri,
    state.customAlarmSoundLabel,
  ]);

  // Request durable browser storage and recover progress from IndexedDB if localStorage was cleared
  useEffect(() => {
    let cancelled = false;
    if (initialLoadRef.current?.recoveredFromBackup) {
      showToast('Study progress restored from local backup');
    }
    void requestPersistentBrowserStorage();

    const hydrateDurableStorage = async () => {
      const localHadData = hasMeaningfulAppData(initialLoadRef.current!.state);
      const explicitlyCleared = wasDataExplicitlyCleared();

      if (!localHadData && !explicitlyCleared) {
        const idbState = await loadAppStateFromIndexedDB();
        if (!cancelled && idbState && hasMeaningfulAppData(idbState)) {
          hydrationDoneRef.current = true;
          setState((current) => {
            const next = hasMeaningfulAppData(current)
              ? mergeAppStates(idbState, current)
              : idbState;
            saveAppStateToLocalStorage(next);
            void saveAppStateToIndexedDB(next);
            return next;
          });
          showToast('Previous study progress restored');
        }
      }

      let hasLocalTimer = false;
      try {
        hasLocalTimer = Boolean(localStorage.getItem(TIMER_STORAGE_KEY));
      } catch {
        hasLocalTimer = false;
      }
      if (!hasLocalTimer && !explicitlyCleared && !timerModifiedRef.current) {
        const idbTimer = await loadTimerStateFromIndexedDB();
        if (
          !cancelled &&
          !timerModifiedRef.current &&
          idbTimer &&
          (idbTimer.timerActive || idbTimer.timerRunning)
        ) {
          const recovered = resolveTimerSnapshot(idbTimer);
          setDurationSec(recovered.durationSec);
          setRemainingSec(recovered.remainingSec);
          setTimerRunning(recovered.timerRunning);
          setTimerActive(recovered.timerActive);
          endAtRef.current = recovered.endAt;
          setFocusSubject(recovered.focusSubject);
          setFocusTopic(recovered.focusTopic);
          if (recovered.expiredSession) {
            const expired = recovered.expiredSession;
            completedRef.current = true;
            setCompletedSessionInfo(expired);
            if (!nativeAndroid) {
              setTimerAlarmActive(true);
            } else {
              void markNativeTimerSessionRecorded();
            }
            setState((s) => ({
              ...s,
              sessions: [
                ...s.sessions,
                {
                  date: todayISO(),
                  minutes: expired.mins,
                  subject: expired.subject,
                  topic: expired.topic,
                  at: new Date().toISOString(),
                },
              ],
            }));
          }
        }
      }

      if (!cancelled) {
        hydrationDoneRef.current = true;
        saveAppStateToLocalStorage(stateRef.current);
        void saveAppStateToIndexedDB(stateRef.current);
      }
    };

    void hydrateDurableStorage();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Flush latest study state & timer snapshot immediately when app backgrounds or closes
  useEffect(() => {
    const flushNow = () => {
      if (hydrationDoneRef.current || hasMeaningfulAppData(stateRef.current)) {
        saveAppStateToLocalStorage(stateRef.current);
        void saveAppStateToIndexedDB(stateRef.current);
      }
      saveTimerStateToLocalStorage(timerPayloadRef.current);
      void saveTimerStateToIndexedDB(timerPayloadRef.current);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };

    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Record session once if timer expired while app was closed/reloaded
  useEffect(() => {
    const expired = pendingExpiredRef.current;
    if (!expired) return;
    pendingExpiredRef.current = null;
    completedRef.current = true;
    if (nativeAndroid) {
      void markNativeTimerSessionRecorded();
    }
    setState((s) => ({
      ...s,
      sessions: [
        ...s.sessions,
        {
          date: todayISO(),
          minutes: expired.mins,
          subject: expired.subject,
          topic: expired.topic,
          at: new Date().toISOString(),
        },
      ],
    }));
    showToast('Focus session saved');
  }, [nativeAndroid, showToast]);

  // Persist focus timer state locally so active countdowns survive refresh
  useEffect(() => {
    const payload: StoredTimerState = {
      durationSec,
      remainingSec,
      timerRunning,
      timerActive,
      endAt: timerRunning ? endAtRef.current : null,
      focusSubject,
      focusTopic,
    };
    timerPayloadRef.current = payload;
    saveTimerStateToLocalStorage(payload);
    void saveTimerStateToIndexedDB(payload);
  }, [durationSec, remainingSec, timerRunning, timerActive, focusSubject, focusTopic]);

  const remainingSecRef = useRef(remainingSec);
  remainingSecRef.current = remainingSec;

  useEffect(() => {
    if (!timerRunning) return;
    if (!endAtRef.current) {
      endAtRef.current = Date.now() + remainingSecRef.current * 1000;
    }

    const tick = () => {
      if (!endAtRef.current) return;
      const secsLeft = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setRemainingSec(secsLeft);
      if (secsLeft <= 0 && !completedRef.current) {
        completedRef.current = true;
        endAtRef.current = null;
        window.clearInterval(id);
        setTimerRunning(false);
        const mins = Math.max(1, Math.round(durationSec / 60));
        setCompletedSessionInfo({
          mins,
          subject: focusSubject,
          topic: focusTopic.trim(),
        });
        setTimerAlarmActive(true);
        if (nativeAndroid) {
          void markNativeTimerSessionRecorded();
        }
        setState((s) => ({
          ...s,
          sessions: [
            ...s.sessions,
            {
              date: todayISO(),
              minutes: mins,
              subject: focusSubject,
              topic: focusTopic.trim(),
              at: new Date().toISOString(),
            },
          ],
        }));
        showToast('Focus session saved');
        if (!nativeAndroid && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('Focus session complete', {
            body: `${mins} minutes recorded for ${focusSubject}.`,
          });
        }
      }
    };

    tick();
    const id = window.setInterval(tick, 250);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [timerRunning, durationSec, focusSubject, focusTopic, nativeAndroid, showToast]);

  const handleTimerStartPause = () => {
    if (durationSec <= 0) return;
    timerModifiedRef.current = true;
    stopTimerAlarm();
    if (timerRunning) {
      if (endAtRef.current) {
        setRemainingSec(Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000)));
      }
      endAtRef.current = null;
      setTimerRunning(false);
      if (nativeAndroid) {
        void cancelNativeFocusTimer();
      }
      return;
    }
    if (!nativeAndroid) {
      unlockAudio();
    }
    const startSec = remainingSec === 0 || !timerActive ? durationSec : remainingSec;
    if (remainingSec === 0 || !timerActive) {
      setRemainingSec(durationSec);
    }
    completedRef.current = false;
    const targetEndAt = Date.now() + startSec * 1000;
    endAtRef.current = targetEndAt;
    setTimerActive(true);
    setTimerRunning(true);

    if (nativeAndroid) {
      void (async () => {
        const perm = await getNativeAlarmPermissions();
        if (perm && !perm.notificationsGranted) {
          const nextPerm = await requestNativeNotificationPermission();
          if (nextPerm) setAlarmPermissions(nextPerm);
        } else if (perm) {
          setAlarmPermissions(perm);
        }
        await scheduleNativeFocusTimer({
          triggerAtMillis: targetEndAt,
          durationSec,
          subject: focusSubject,
          topic: focusTopic.trim(),
        });
      })();
    }
  };

  const handleTimerReset = () => {
    timerModifiedRef.current = true;
    stopTimerAlarm();
    endAtRef.current = null;
    completedRef.current = false;
    setTimerRunning(false);
    setTimerActive(false);
    setRemainingSec(durationSec);
    if (nativeAndroid) {
      void cancelNativeFocusTimer();
    }
  };

  const handleSelectPreset = (minutes: number) => {
    timerModifiedRef.current = true;
    stopTimerAlarm();
    endAtRef.current = null;
    completedRef.current = false;
    setTimerRunning(false);
    setTimerActive(false);
    const secs = minutes * 60;
    setDurationSec(secs);
    setRemainingSec(secs);
    if (nativeAndroid) {
      void cancelNativeFocusTimer();
    }
  };

  const updatePickerDuration = (h: number, m: number, s: number) => {
    timerModifiedRef.current = true;
    const total = h * 3600 + m * 60 + s;
    setDurationSec(total);
    setRemainingSec(total);
  };

  // Clear data confirmation modal
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Derived metrics
  const todayPillText = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    []
  );

  const currentExam = useMemo(
    () => EXAMS.find((x) => x.date >= today) || EXAMS[EXAMS.length - 1],
    [today]
  );

  const weekSessions = useMemo(() => {
    const start = addDays(today, -6);
    return state.sessions.filter((s) => s.date >= start && s.date <= today);
  }, [state.sessions, today]);

  const weekMinutes = weekSessions.reduce((a, s) => a + s.minutes, 0);
  const totalMinutes = state.sessions.reduce((a, s) => a + s.minutes, 0);
  const todaysFocusMinutes = state.sessions
    .filter((s) => s.date === today)
    .reduce((a, s) => a + s.minutes, 0);

  const todayRoutineDone = todayDayPlan.slots.filter((s) => todayChecks[s.id]).length;
  const todayRoutineTotal = todayDayPlan.slots.length;
  const todayRoutineRate = todayRoutineTotal
    ? Math.round((todayRoutineDone / todayRoutineTotal) * 100)
    : 0;

  const doneCount = state.tasks.filter((t) => t.done).length;
  const totalTasksCount = state.tasks.length;

  const subjectProgressData = useMemo(() => {
    const routineKeys = new Set<string>([`${today}:${todayDayKey}`]);
    for (const [key, checks] of Object.entries(state.routineChecks)) {
      if (checks && Object.values(checks).some(Boolean)) {
        routineKeys.add(key);
      }
    }

    return SUBJECT_PROGRESS_LIST.map((subj) => {
      const extraTasks = state.tasks.filter((t) => t.subject === subj);
      const extraDone = extraTasks.filter((t) => t.done).length;
      const extraTotal = extraTasks.length;

      let routineDone = 0;
      let routineTotal = 0;
      for (const key of routineKeys) {
        const [, dayKeyRaw] = key.split(':');
        const plan = WEEKLY_SYSTEM[dayKeyRaw as DayKey];
        if (!plan) continue;
        const checks = state.routineChecks[key] || {};
        for (const slot of plan.slots) {
          if (getSlotSubjects(slot).includes(subj)) {
            routineTotal += 1;
            if (checks[slot.id]) {
              routineDone += 1;
            }
          }
        }
      }

      const subjSessions = state.sessions.filter((s) => s.subject === subj);
      const focusMins = subjSessions.reduce((a, s) => a + s.minutes, 0);
      const sessionCount = subjSessions.length;

      const done = extraDone + routineDone + sessionCount;
      const total = extraTotal + routineTotal + sessionCount;
      const percent = total ? Math.round((done / total) * 100) : 0;

      return {
        subject: subj,
        done,
        total,
        percent,
        focusMins,
      };
    });
  }, [state.tasks, state.routineChecks, state.sessions, today, todayDayKey]);

  const filteredTasks = useMemo(() => {
    const sorted = [...state.tasks].sort((a, b) => a.date.localeCompare(b.date));
    if (taskFilter === 'today') return sorted.filter((t) => t.date === today);
    if (taskFilter === 'selected') return sorted.filter((t) => t.date === selectedDate);
    if (taskFilter === 'pending') return sorted.filter((t) => !t.done);
    if (taskFilter === 'done') return sorted.filter((t) => t.done);
    return sorted;
  }, [state.tasks, taskFilter, today, selectedDate]);

  const pickerHours = Math.min(99, Math.floor(durationSec / 3600));
  const pickerMinutes = Math.floor((durationSec % 3600) / 60);
  const pickerSeconds = durationSec % 60;
  const cdHours = Math.floor(remainingSec / 3600);
  const cdMinutes = Math.floor((remainingSec % 3600) / 60);
  const cdSeconds = remainingSec % 60;
  const timerProgress = durationSec > 0 ? ((durationSec - remainingSec) / durationSec) * 100 : 0;
  const timerStateLabel = timerRunning
    ? 'Focus in progress'
    : timerActive && remainingSec === 0
      ? 'Session complete'
      : timerActive
        ? 'Paused'
        : 'Scroll to set hours, minutes & seconds';

  const exportData = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'madhyamik-focus-backup.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup file downloaded');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const restored = normalizeAppState(parsed);
      if (!restored) {
        showToast('Invalid backup file. Choose a Madhyamik Focus JSON export.');
        return;
      }
      hydrationDoneRef.current = true;
      saveAppStateToLocalStorage(restored);
      void saveAppStateToIndexedDB(restored);
      setState(restored);
      setReminderInput(restored.reminderTime || '19:00');
      showToast('Study progress restored from backup');
    } catch {
      showToast('Could not read that JSON backup file');
    }
  };

  const clearAllData = () => {
    hydrationDoneRef.current = true;
    const empty = createEmptyAppState();
    void clearAllPersistedData();
    if (nativeAndroid) {
      void cancelNativeFocusTimer();
      void dismissNativeAlarm();
      void scheduleNativeDailyReminder({ time: '19:00', enabled: false });
      void syncNativeTaskReminders([]);
      void setNativeMotivationalEnabled(true);
      void setNativeAlarmSound({ soundId: 'classic_chime', customUri: '', customLabel: '' });
    }
    setState(empty);
    setConfirmClearOpen(false);
    showToast('Local data cleared');
  };

  const toggleExamChecklistItem = (item: string, checked: boolean) => {
    setState((prev) => ({
      ...prev,
      examChecklist: {
        ...(prev.examChecklist || {}),
        [item]: checked,
      },
    }));
  };

  const handleExternalLinkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isOnline) {
      e.preventDefault();
      showToast('Internet connection is required to open external links');
    }
  };

  const crumbLabel = `Workspace / ${activePage[0].toUpperCase() + activePage.slice(1)}`;

  const renderSlotRow = (
    slot: RoutineSlot,
    dateISO: string,
    dayKey: DayKey,
    checks: Record<string, boolean>,
    statusBadge?: 'now' | 'next' | 'missed'
  ) => {
    const done = Boolean(checks[slot.id]);
    return (
      <div
        key={slot.id}
        className={`timeline-row ${done ? 'done' : ''} ${statusBadge === 'now' ? 'is-now' : ''}`}
      >
        <button
          type="button"
          className={`check-circle ${done ? 'checked' : ''}`}
          onClick={() => toggleRoutineSlot(dateISO, dayKey, slot.id)}
          aria-label={`Mark ${slot.title} completed`}
        >
          {done && <Check size={14} strokeWidth={3} />}
        </button>
        <div className="time-stack">
          <span className="time-start">{slot.start}</span>
          <span className="time-end">{slot.end || ''}</span>
        </div>
        <div className={`slot-icon-box ${slot.category}`}>
          <SlotIcon category={slot.category} title={slot.title} />
        </div>
        <div className="slot-main">
          <div className="slot-title">{slot.title}</div>
          <div className="slot-meta">{slot.meta}</div>
        </div>
        {statusBadge === 'now' && <span className="tag teal">Now</span>}
        {statusBadge === 'next' && <span className="tag">Next</span>}
        {statusBadge === 'missed' && !done && <span className="tag amber">Missed</span>}
      </div>
    );
  };

  return (
    <div className={`app ${activePage === 'prepos' ? 'prepos-active' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <BrandLogo />
          <div>
            <div className="brand-name">PrepOS</div>
            <div className="brand-sub">WBBSE · PRO STUDY SYSTEM</div>
          </div>
        </div>
        <div className="nav-label">Workspace</div>
        <nav className="nav">
          <button
            type="button"
            className={`nav-btn ${activePage === 'overview' ? 'active' : ''}`}
            onClick={() => navigate('overview')}
          >
            <span className="nav-ico">⌂</span>Overview
          </button>
          <button
            type="button"
            className={`nav-btn ${activePage === 'planner' ? 'active' : ''}`}
            onClick={() => navigate('planner')}
          >
            <span className="nav-ico">▦</span>Study Planner
          </button>
          <button
            type="button"
            className={`nav-btn ${activePage === 'routine' ? 'active' : ''}`}
            onClick={() => navigate('routine')}
          >
            <span className="nav-ico">▤</span>Exam Routine
          </button>
          <button
            type="button"
            className={`nav-btn ${activePage === 'timer' ? 'active' : ''}`}
            onClick={() => navigate('timer')}
          >
            <span className="nav-ico">◷</span>Focus Timer
          </button>
          <button
            type="button"
            className={`nav-btn ${activePage === 'analytics' ? 'active' : ''}`}
            onClick={() => navigate('analytics')}
          >
            <span className="nav-ico">▥</span>Progress
          </button>
          <button
            type="button"
            className={`nav-btn ${activePage === 'prepos' ? 'active' : ''}`}
            onClick={() => navigate('prepos')}
          >
            <span className="nav-ico">✦</span>PrepOS
          </button>
        </nav>
        <div className="side-bottom">
          <div className="nav-label">System</div>
          <nav className="nav">
            {onOpenSimple && (
              <button
                type="button"
                className="nav-btn"
                onClick={() => onOpenSimple()}
              >
                <span className="nav-ico">✧</span>Simple mode
              </button>
            )}
            <button
              type="button"
              className={`nav-btn ${activePage === 'updates' ? 'active' : ''}`}
              onClick={() => navigate('updates')}
            >
              <span className="nav-ico">◉</span>Board Updates
            </button>
            <button
              type="button"
              className={`nav-btn ${activePage === 'settings' ? 'active' : ''}`}
              onClick={() => navigate('settings')}
            >
              <span className="nav-ico">⚙</span>Settings
            </button>
          </nav>
          <div className={`offline-chip ${isOnline ? 'online' : 'offline'}`}>
            <span className="dot" />
            <span>{isOnline ? 'Online · Offline-ready' : 'Offline · Saved locally'}</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="mobile-head">
            <BrandLogo />
            <div>
              <div className="brand-name">PrepOS</div>
              <div className="brand-sub">WBBSE · PRO STUDY SYSTEM</div>
            </div>
          </div>
          <div className="crumb">{crumbLabel}</div>
          <div className="top-actions">
            <span
              className={`conn-pill ${isOnline ? 'online' : 'offline'}`}
              role="status"
              aria-live="polite"
              title={
                isOnline
                  ? 'Connected to the internet'
                  : 'Offline mode — your study data is saved locally on this device'
              }
            >
              <span className="conn-dot" />
              {isOnline ? 'Online' : 'Offline'}
            </span>
            <span className="today-pill">{todayPillText}</span>
            <button
              type="button"
              className="icon-btn"
              title="Enable reminders"
              onClick={requestNotifications}
            >
              ♧
            </button>
          </div>
        </header>

        {activePage === 'prepos' && (
          <section className="page active prepos-mount-page">
            <PrepOSWorkspace legacyState={state} onExitToMadhyamikFocus={() => navigate('overview')} />
          </section>
        )}

        {/* Overview */}
        <section className={`page ${activePage === 'overview' ? 'active' : ''}`}>
          <div className="hero">
            <div className="hero-left">
              <div className="eyebrow">Your exam journey · 2027</div>
              <h1>Make every study session count.</h1>
              <p>
                Your personal space to plan chapters, stay consistent and track your Madhyamik preparation.
              </p>
            </div>
            <div className="hero-right">
              <div className="count-num">{dayDiff('2027-03-02')}</div>
              <div>
                <div className="count-label">Days to first paper</div>
                <div className="count-date">02 March 2027</div>
              </div>
            </div>
          </div>

          <div className="grid stats">
            <div className="stat">
              <div className="stat-head">
                Study time · this week <span className="stat-icon">◷</span>
              </div>
              <div className="stat-value">{minsText(weekMinutes)}</div>
              <div className="stat-note">Recorded focus sessions</div>
            </div>
            <div className="stat">
              <div className="stat-head">
                Tasks completed <span className="stat-icon">✓</span>
              </div>
              <div
                className="stat-value battery-pct"
                style={getBatteryCompletionVars(todayRoutineRate)}
              >
                {todayRoutineRate}%
              </div>
              <div className="stat-note">
                {todayRoutineDone} of {todayRoutineTotal} routine blocks
              </div>
            </div>
            <div className="stat">
              <div className="stat-head">
                Today&apos;s focus <span className="stat-icon">◎</span>
              </div>
              <div className="stat-value">{minsText(todaysFocusMinutes)}</div>
              <div className="stat-note">Completed timer sessions</div>
            </div>
            <div className="stat">
              <div className="stat-head">
                Next exam <span className="stat-icon">⌁</span>
              </div>
              <div className="stat-value">{currentExam.subject}</div>
              <div className="stat-note">{fmtDate(currentExam.date)}</div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">Today&apos;s study plan</div>
                <div className="card-sub">
                  {todayDayPlan.label} — {todayDayPlan.subtitle} ({todayDayPlan.selfStudyTarget})
                </div>
              </div>
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  setSelectedDate(today);
                  setCalendarAnchor(today);
                  navigate('planner');
                }}
              >
                Manage plan →
              </button>
            </div>
            <div className="task-list">
              {todayOverviewSlots.length > 0 ? (
                todayOverviewSlots.map(({ slot, isNow }) => {
                  const done = Boolean(todayChecks[slot.id]);
                  return (
                    <div key={slot.id} className={`task ${done ? 'done' : ''}`}>
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleRoutineSlot(today, todayDayKey, slot.id)}
                        aria-label={`Mark ${slot.title} completed`}
                      />
                      <div className="task-main">
                        <div className="task-name">{slot.title}</div>
                        <div className="task-meta">
                          {slot.start}
                          {slot.end ? ` – ${slot.end}` : ''} · {slot.meta}
                        </div>
                      </div>
                      <span className={`tag ${done || isNow ? 'teal' : ''}`}>
                        {done ? 'Done' : isNow ? 'Now' : 'Planned'}
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="empty">
                  No remaining blocks for today. Open Manage plan to review earlier tasks.
                </div>
              )}
            </div>
          </div>

          <div className="grid two-col mt-16">
            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">This week&apos;s focus</div>
                  <div className="card-sub">Hours saved from your completed timer sessions.</div>
                </div>
                <button type="button" className="text-link" onClick={() => navigate('analytics')}>
                  Full progress →
                </button>
              </div>
              <WeekBars sessions={weekSessions} />
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Quick actions</div>
                  <div className="card-sub">Jump straight into your next task.</div>
                </div>
              </div>
              <div className="grid quick-actions-grid">
                <button type="button" className="secondary-btn" onClick={() => navigate('timer')}>
                  ◷ Start focus
                </button>
                <button type="button" className="secondary-btn" onClick={() => navigate('analytics')}>
                  ▥ View progress
                </button>
                <button type="button" className="secondary-btn" onClick={() => navigate('planner')}>
                  ＋ Study plan
                </button>
                <button type="button" className="secondary-btn" onClick={() => navigate('routine')}>
                  ▤ Exam routine
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Study Planner — Routine at top, extra tasks, and Weekly/Monthly Calendar at bottom */}
        <section className={`page ${activePage === 'planner' ? 'active' : ''}`}>
          <div className="card" ref={plannerTopRef}>
            <div className="card-head">
              <div>
                <div className="card-title" style={{ fontSize: '18px' }}>
                  {activeDayPlan.label} — Detailed Routine
                </div>
                <div className="card-sub">
                  {fmtDate(selectedDate)}
                  {selectedDate === today ? ' (Today)' : ''} · {activeDayPlan.subtitle} ({activeDayPlan.selfStudyTarget})
                </div>
              </div>
              <span
                className="tag battery-tag"
                style={getBatteryCompletionVars(selectedDayProgress.percent)}
              >
                {selectedDayProgress.percent}% done
              </span>
            </div>

            <div
              className="plan-progress-strip"
              aria-label="Daily task completion"
              style={getBatteryCompletionVars(selectedDayProgress.percent)}
            >
              <div className="plan-progress-top">
                <span className="plan-progress-label">
                  Daily completion · {selectedDayProgress.done} of {selectedDayProgress.total} tasks
                </span>
                <span className="plan-progress-pct">{selectedDayProgress.percent}%</span>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${selectedDayProgress.percent}%`,
                    transition: 'width 0.25s ease',
                  }}
                />
              </div>
            </div>

            {activeDayPlan.specialRuleTitle && (
              <div className="update-box mb-12">
                <div className="update-date">{activeDayPlan.specialRuleTitle}</div>
                <p>{activeDayPlan.specialRuleText}</p>
              </div>
            )}

            <div className="timeline-list">
              {activeAndUpcomingSlots.length > 0 ? (
                activeAndUpcomingSlots.map(({ slot, status }) =>
                  renderSlotRow(slot, selectedDate, activeDayKey, selectedDayChecks, status)
                )
              ) : (
                <div className="empty">
                  All scheduled blocks for today have passed. Check earlier blocks below.
                </div>
              )}
            </div>
          </div>

          {selectedDate === today && earlierSlots.length > 0 && (
            <div className="card mt-16">
              <div className="card-head" style={{ marginBottom: earlierExpanded ? '12px' : 0 }}>
                <div>
                  <div className="card-title">Earlier today</div>
                  <div className="card-sub">
                    Past time slots kept here · tap the circle anytime to mark done
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {earlierMissedCount > 0 ? (
                    <span className="tag amber">{earlierMissedCount} missed</span>
                  ) : (
                    <span className="tag teal">All done</span>
                  )}
                  <button
                    type="button"
                    className="small-btn"
                    onClick={() => setEarlierExpanded((prev) => !prev)}
                  >
                    {earlierExpanded ? 'Hide' : `Show (${earlierSlots.length})`}
                  </button>
                </div>
              </div>
              {earlierExpanded && (
                <div className="timeline-list">
                  {earlierSlots.map((slot) =>
                    renderSlotRow(slot, selectedDate, activeDayKey, selectedDayChecks, 'missed')
                  )}
                </div>
              )}
            </div>
          )}

          <div className="mt-16">
            <button type="button" className="primary-btn" onClick={openAddTaskModal}>
              ＋ Add an extra study task
            </button>
          </div>

          {state.tasks.length > 0 && (
            <div className="card mt-16">
              <div className="card-head">
                <div>
                  <div className="card-title">Your extra saved tasks</div>
                  <div className="card-sub">
                    Mark tasks complete, edit details or remove them when your plan changes.
                  </div>
                </div>
                <select
                  className="task-filter-select"
                  value={taskFilter}
                  onChange={(e) => setTaskFilter(e.target.value as TaskFilter)}
                >
                  <option value="all">All tasks</option>
                  <option value="selected">Selected day</option>
                  <option value="today">Today</option>
                  <option value="pending">Pending</option>
                  <option value="done">Completed</option>
                </select>
              </div>
              <div className="task-list">
                {filteredTasks.length ? (
                  filteredTasks.map((t) => (
                    <TaskItemRow
                      key={t.id}
                      task={t}
                      onToggle={toggleTask}
                      onEdit={openEditTaskModal}
                      onDelete={deleteTask}
                    />
                  ))
                ) : (
                  <div className="empty">No matching tasks in this filter.</div>
                )}
              </div>
            </div>
          )}

          <div className="card cal-card mt-16">
            <div className="cal-nav-bar">
              <button
                type="button"
                className="cal-nav-btn"
                aria-label={calendarMode === 'week' ? 'Previous week' : 'Previous month'}
                onClick={() =>
                  setCalendarAnchor((prev) =>
                    calendarMode === 'week' ? addDays(prev, -7) : shiftMonth(prev, -1)
                  )
                }
              >
                <ChevronLeft size={16} />
              </button>

              <div className="cal-period-center">
                <CalendarDays size={18} className="cal-period-icon" />
                <span className="cal-period-label">
                  {calendarMode === 'week'
                    ? formatWeekRange(weekDates)
                    : formatMonthYear(calendarAnchor)}
                </span>
              </div>

              <button
                type="button"
                className="cal-nav-btn"
                aria-label={calendarMode === 'week' ? 'Next week' : 'Next month'}
                onClick={() =>
                  setCalendarAnchor((prev) =>
                    calendarMode === 'week' ? addDays(prev, 7) : shiftMonth(prev, 1)
                  )
                }
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {calendarMode === 'week' ? (
              <div className="cal-week-tray">
                {weekDates.map((iso) => {
                  const prog = getDayProgress(iso);
                  const isToday = iso === today;
                  const isSelected = iso === selectedDate;
                  const isComplete = prog.total > 0 && prog.done === prog.total;
                  const dk = getDayKeyForISO(iso);
                  const shortLabel = WEEKLY_SYSTEM[dk].shortLabel;
                  const dayNum = Number(iso.slice(8, 10));
                  return (
                    <button
                      key={iso}
                      type="button"
                      className={`cal-week-cell ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''} ${isComplete ? 'complete' : ''}`}
                      onClick={() => setSelectedDate(iso)}
                    >
                      <span className="cal-day-short">{shortLabel}</span>
                      <span className="cal-day-num">{dayNum}</span>
                      <span className="cal-dot-slot">
                        {isToday && <span className="cal-today-dot" aria-label="Today" />}
                      </span>
                      <span
                        className="cal-count-pill"
                        style={getBatteryCompletionVars(prog.percent)}
                      >
                        {prog.percent}%
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                <div className="cal-weekdays">
                  {WEEKDAY_HEADERS.map((wd) => (
                    <div key={wd} className="cal-weekday">
                      {wd}
                    </div>
                  ))}
                </div>
                <div className="cal-month-grid">
                  {monthGridDates.map(({ iso, inMonth }) => {
                    const prog = getDayProgress(iso);
                    const isToday = iso === today;
                    const isSelected = iso === selectedDate;
                    const isComplete = prog.total > 0 && prog.done === prog.total;
                    const dayNum = Number(iso.slice(8, 10));
                    return (
                      <button
                        key={iso}
                        type="button"
                        className={`cal-month-cell ${inMonth ? '' : 'outside'} ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''} ${isComplete ? 'complete' : ''}`}
                        onClick={() => {
                          setSelectedDate(iso);
                          if (!inMonth) setCalendarAnchor(iso);
                        }}
                      >
                        <span className="cal-day-num">{dayNum}</span>
                        <span className="cal-dot-slot">
                          {isToday && <span className="cal-today-dot" aria-label="Today" />}
                        </span>
                        <span
                          className="cal-count-pill"
                          style={getBatteryCompletionVars(prog.percent)}
                        >
                          {prog.percent}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div className="cal-footer-bar">
              <div className="cal-summary-left">
                <strong>{activeDayPlan.label}</strong>
                <span>{fmtDate(selectedDate)}</span>
                <span
                  className="battery-pct"
                  style={{
                    ...getBatteryCompletionVars(selectedDayProgress.percent),
                    fontWeight: 700,
                  }}
                >
                  · {selectedDayProgress.percent}% done
                </span>
                <button
                  type="button"
                  className="text-link"
                  onClick={() =>
                    plannerTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                >
                  ↑ Routine
                </button>
              </div>
              <div className="cal-footer-controls">
                <div className="cal-mode-toggle" role="tablist" aria-label="Calendar view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={calendarMode === 'week'}
                    className={`cal-mode-btn ${calendarMode === 'week' ? 'active' : ''}`}
                    onClick={() => {
                      setCalendarMode('week');
                      setCalendarAnchor(selectedDate);
                    }}
                  >
                    Week
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={calendarMode === 'month'}
                    className={`cal-mode-btn ${calendarMode === 'month' ? 'active' : ''}`}
                    onClick={() => {
                      setCalendarMode('month');
                      setCalendarAnchor(selectedDate);
                    }}
                  >
                    Month
                  </button>
                </div>
                <button
                  type="button"
                  className="cal-today-btn"
                  onClick={() => {
                    setSelectedDate(today);
                    setCalendarAnchor(today);
                  }}
                >
                  Today
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Routine */}
        <section className={`page ${activePage === 'routine' ? 'active' : ''}`}>
          <div className="section-title">Madhyamik 2027 · Exam Routine</div>
          <p className="section-desc">
            Revised programme dated 2 November 2026 · WBBSE Memo No. 16/Pres/26.
          </p>
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">Main written examination</div>
                <div className="card-sub">
                  One paper per day · first 15 minutes are for reading the question paper.
                </div>
              </div>
              <span className="tag teal">Revised schedule</span>
            </div>
            <div className="routine">
              {EXAMS.map((x) => (
                <div
                  key={x.date}
                  className={`routine-row ${x.date === currentExam.date ? 'next' : ''}`}
                >
                  <div>
                    <div className="routine-date">{fmtDate(x.date)}</div>
                    <div className="routine-day">{x.day}</div>
                  </div>
                  <div>
                    <div className="routine-subject">{x.subject}</div>
                    <div className="routine-day">
                      {x.date === currentExam.date ? 'Next scheduled paper' : 'Madhyamik 2027'}
                    </div>
                  </div>
                  <div className="routine-time">10:45 AM – 2:00 PM</div>
                </div>
              ))}
            </div>
            <div className="notice mt-14">
              The original programme states 10:45 AM–2:00 PM, with 10:45–11:00 AM for reading. Exam dates stay saved offline; external PDF and website links require an internet connection.
            </div>
            <div className="update-actions">
              <a
                className="small-btn primary"
                href="https://drive.google.com/file/d/1Yr2KdB_zk2n4I9hR1E-vCLY57au27GKk/view?usp=sharing"
                target="_blank"
                rel="noreferrer"
                onClick={handleExternalLinkClick}
              >
                Open revised programme PDF ↗ (Requires internet)
              </a>
              <a
                className="small-btn"
                href="https://wbbse.wb.gov.in/"
                target="_blank"
                rel="noreferrer"
                onClick={handleExternalLinkClick}
              >
                Official WBBSE site ↗ (Requires internet)
              </a>
            </div>
          </div>

          <div className="grid two-col mt-16">
            <div className="card">
              <div className="card-title">Exam-day checklist</div>
              <div className="card-sub mb-12">
                A simple checklist saved locally on your device before each paper.
              </div>
              <div className="task-list">
                {EXAM_CHECKLIST_ITEMS.map((item) => {
                  const checked = Boolean(state.examChecklist?.[item]);
                  return (
                    <label className={`task ${checked ? 'done' : ''}`} key={item}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => toggleExamChecklistItem(item, e.target.checked)}
                      />
                      <span className="task-main">
                        <span className="task-name">{item}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="card">
              <div className="card-title">Routine source</div>
              <p className="card-sub routine-source-copy">
                The revised dates are listed in the WBBSE President&apos;s Memo No. 16/Pres/26 dated 02.11.2026. The official board website requires internet to check for later corrections.
              </p>
              <a
                className="small-btn"
                href="https://wbbse.wb.gov.in/"
                target="_blank"
                rel="noreferrer"
                onClick={handleExternalLinkClick}
              >
                Visit WBBSE ↗ (Requires internet)
              </a>
            </div>
          </div>
        </section>

        {/* Timer */}
        <section className={`page ${activePage === 'timer' ? 'active' : ''}`}>
          <div className="section-title">Focus Timer</div>
          <p className="section-desc">
            Use a focused block, take a break and let your study time add up.
          </p>
          <div className="timer-layout">
            <div className="card timer-card">
              <div className="eyebrow">Deep work session</div>

              <div className="timer-picker-wrap">
                {!timerActive ? (
                  <div className="timer-wheel-grid">
                    <TimerWheelColumn
                      label="Hours"
                      value={pickerHours}
                      max={99}
                      active={activePage === 'timer' && !timerActive}
                      onChange={(h) => updatePickerDuration(h, pickerMinutes, pickerSeconds)}
                    />
                    <div className="wheel-colon">:</div>
                    <TimerWheelColumn
                      label="Minutes"
                      value={pickerMinutes}
                      max={59}
                      active={activePage === 'timer' && !timerActive}
                      onChange={(m) => updatePickerDuration(pickerHours, m, pickerSeconds)}
                    />
                    <div className="wheel-colon">:</div>
                    <TimerWheelColumn
                      label="Seconds"
                      value={pickerSeconds}
                      max={59}
                      active={activePage === 'timer' && !timerActive}
                      onChange={(s) => updatePickerDuration(pickerHours, pickerMinutes, s)}
                    />
                  </div>
                ) : (
                  <div>
                    <div className="timer-wheel-grid">
                      <div className="wheel-label">Hours</div>
                      <div />
                      <div className="wheel-label">Minutes</div>
                      <div />
                      <div className="wheel-label">Seconds</div>
                    </div>
                    <div className="timer-countdown-row">
                      <div className="timer-cd-cell">{String(cdHours).padStart(2, '0')}</div>
                      <div className="timer-cd-colon">:</div>
                      <div className="timer-cd-cell">{String(cdMinutes).padStart(2, '0')}</div>
                      <div className="timer-cd-colon">:</div>
                      <div className="timer-cd-cell">{String(cdSeconds).padStart(2, '0')}</div>
                    </div>
                    <div className="timer-progress-track">
                      <div
                        className="timer-progress-fill"
                        style={{ width: `${Math.min(100, Math.max(0, timerProgress))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="timer-label">{timerStateLabel}</div>

              {!timerActive && (
                <div className="timer-presets">
                  {[25, 45, 60, 90].map((min) => (
                    <button
                      key={min}
                      type="button"
                      className={`preset ${durationSec === min * 60 ? 'active' : ''}`}
                      onClick={() => handleSelectPreset(min)}
                    >
                      {min} min
                    </button>
                  ))}
                </div>
              )}

              <div className={`timer-actions ${timerActive ? 'mt-16' : ''}`}>
                <button
                  type="button"
                  className="timer-start-pill"
                  disabled={durationSec <= 0}
                  onClick={handleTimerStartPause}
                >
                  {timerRunning
                    ? 'Pause'
                    : timerActive && remainingSec > 0
                      ? 'Resume'
                      : 'Start'}
                </button>
                {timerActive && (
                  <button
                    type="button"
                    className="secondary-btn timer-reset-pill"
                    onClick={handleTimerReset}
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="focus-note">
                {nativeAndroid ? (
                  <>
                    Native Android alarms stay active offline even when the app is in the background, closed or the screen is off.
                    {alarmPermissions && (!alarmPermissions.notificationsGranted || !alarmPermissions.exactAlarmGranted) && (
                      <div className="update-actions mt-12" style={{ justifyContent: 'center' }}>
                        {!alarmPermissions.notificationsGranted && (
                          <button type="button" className="small-btn primary" onClick={requestNotifications}>
                            Allow notifications
                          </button>
                        )}
                        {!alarmPermissions.exactAlarmGranted && (
                          <button type="button" className="small-btn" onClick={requestExactAlarms}>
                            Allow exact alarms
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  'Keep this app open while the timer is running. Alarms cannot reliably run if the app is completely closed.'
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Session details</div>
                  <div className="card-sub">Choose what you&apos;re working on.</div>
                </div>
              </div>
              <div className="field">
                <label htmlFor="focusSubject">SUBJECT</label>
                <select
                  id="focusSubject"
                  value={focusSubject}
                  onChange={(e) => setFocusSubject(e.target.value)}
                >
                  {TIMER_SUBJECTS.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field mt-12">
                <label htmlFor="focusTopic">TOPIC (OPTIONAL)</label>
                <input
                  id="focusTopic"
                  value={focusTopic}
                  onChange={(e) => setFocusTopic(e.target.value)}
                  placeholder="e.g. Chapter 4 revision"
                />
              </div>
              <div className="field mt-12">
                <label htmlFor="focusAlarmSound">ALARM SOUND</label>
                <div className="sound-inline-row">
                  <select
                    id="focusAlarmSound"
                    value={selectedAlarmSoundId}
                    onChange={(e) => selectAlarmSound(e.target.value)}
                  >
                    {DEMO_ALARM_SOUNDS.map((sound) => (
                      <option key={sound.id} value={sound.id}>
                        {sound.name}
                      </option>
                    ))}
                    {nativeAndroid && (
                      <option value="device_default">Phone Default Alarm</option>
                    )}
                    {(nativeAndroid || selectedAlarmSoundId === 'device_custom') &&
                      Boolean(state.customAlarmSoundUri) && (
                        <option value="device_custom">
                          {state.customAlarmSoundLabel || 'Custom Phone Ringtone'}
                        </option>
                      )}
                  </select>
                  <button
                    type="button"
                    className={`sound-preview-btn ${previewingSoundId === selectedAlarmSoundId ? 'playing' : ''}`}
                    onClick={() =>
                      toggleSoundPreview(
                        selectedAlarmSoundId,
                        selectedAlarmSoundId === 'device_custom'
                          ? state.customAlarmSoundUri
                          : undefined
                      )
                    }
                    aria-label={
                      previewingSoundId === selectedAlarmSoundId
                        ? `Stop ${selectedAlarmSoundLabel} preview`
                        : `Preview ${selectedAlarmSoundLabel}`
                    }
                  >
                    {previewingSoundId === selectedAlarmSoundId ? (
                      <>
                        <Square size={12} /> Stop
                      </>
                    ) : (
                      <>
                        <Play size={12} /> Preview
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div className="today-total-wrap">
                <div className="card-title">Today&apos;s total</div>
                <div className="stat-value">{minsText(todaysFocusMinutes)}</div>
                <div className="stat-note">Completed timer sessions</div>
              </div>
              <div className="notice mt-16">
                This timer records completed sessions on this device. It does not block apps or track activity outside this page.
              </div>
            </div>
          </div>
        </section>

        {/* Analytics */}
        <section className={`page ${activePage === 'analytics' ? 'active' : ''}`}>
          <div className="section-title">Your Progress</div>
          <p className="section-desc">
            A local snapshot of your study consistency and task progress.
          </p>
          <div className="grid stats">
            <div className="stat">
              <div className="stat-head">
                Total focus time <span className="stat-icon">◷</span>
              </div>
              <div className="stat-value">{minsText(totalMinutes)}</div>
              <div className="stat-note">All recorded sessions</div>
            </div>
            <div className="stat">
              <div className="stat-head">
                This week&apos;s focus <span className="stat-icon">◎</span>
              </div>
              <div className="stat-value">{minsText(weekMinutes)}</div>
              <div className="stat-note">Last 7 days</div>
            </div>
            <div className="stat">
              <div className="stat-head">
                Today&apos;s routine <span className="stat-icon">✓</span>
              </div>
              <div
                className="stat-value battery-pct"
                style={getBatteryCompletionVars(todayRoutineRate)}
              >
                {todayRoutineRate}%
              </div>
              <div className="stat-note">
                {todayRoutineDone} of {todayRoutineTotal} blocks
              </div>
            </div>
            <div className="stat">
              <div className="stat-head">
                Extra tasks done <span className="stat-icon">▦</span>
              </div>
              <div
                className="stat-value battery-pct"
                style={getBatteryCompletionVars(
                  totalTasksCount > 0 ? Math.round((doneCount / totalTasksCount) * 100) : 0
                )}
              >
                {totalTasksCount > 0 ? Math.round((doneCount / totalTasksCount) * 100) : 0}%
              </div>
              <div className="stat-note">
                {totalTasksCount > 0
                  ? `${doneCount} of ${totalTasksCount} extra tasks`
                  : 'No extra tasks added'}
              </div>
            </div>
          </div>
          <div className="grid two-col">
            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Study time · last 7 days</div>
                  <div className="card-sub">Only sessions saved on this device appear here.</div>
                </div>
              </div>
              <WeekBars sessions={weekSessions} />
            </div>
            <div className="card">
              <div className="card-title">Subject task progress</div>
              <div className="card-sub mb-17">
                Completed routine blocks, extra tasks and focus sessions by subject.
              </div>
              <div className="progress-list">
                {subjectProgressData.map(({ subject, done, total, percent, focusMins }) => (
                  <div className="progress-row" key={subject}>
                    <div className="progress-subj">
                      <span className="progress-subj-name">{subject}</span>
                      <span className="progress-subj-meta">
                        {total > 0
                          ? `${done}/${total}${focusMins > 0 ? ` · ${minsText(focusMins)}` : ''}`
                          : 'No tasks yet'}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${percent}%`,
                          transition: 'width 0.25s ease',
                        }}
                      />
                    </div>
                    <span className="progress-pct">{percent}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Updates */}
        <section className={`page ${activePage === 'updates' ? 'active' : ''}`}>
          <div className="section-title">Board Updates</div>
          <p className="section-desc">
            Key items currently reflected in this app. Always verify later changes with WBBSE or your school.
          </p>
          <div className="card">
            <div className="update-box">
              <div className="update-date">02 NOVEMBER 2026 · MEMO 16/PRES/26</div>
              <h3>Revised Madhyamik 2027 examination dates</h3>
              <p>
                Main written papers are scheduled from 2 March to 16 March 2027 in the revised programme, in view of Census 2027 field operations.
              </p>
              <div className="update-actions">
                <a
                  className="small-btn primary"
                  href="https://drive.google.com/file/d/1Yr2KdB_zk2n4I9hR1E-vCLY57au27GKk/view?usp=sharing"
                  target="_blank"
                  rel="noreferrer"
                  onClick={handleExternalLinkClick}
                >
                  Revised routine PDF ↗ (Requires internet)
                </a>
              </div>
            </div>

            <div className="update-box">
              <div className="update-date">20 NOVEMBER 2026 · NO. DS(E)/116/26</div>
              <h3>Class IX registration update for Madhyamik 2028</h3>
              <p>
                WBBSE listed a late-fee registration notice for the next examination year. This is not a task for current Madhyamik 2027 candidates.
              </p>
            </div>

            <div className="update-box">
              <div className="update-date">WBBSE ENROLMENT WINDOW · 02–19 DECEMBER 2026</div>
              <h3>School enrolment process for Madhyamik 2027</h3>
              <p>
                The board&apos;s camp-office schedule says schools complete the eligible-candidate enrolment through the board portal during this period. Ask your school if you need to confirm your status.
              </p>
            </div>

            <div className="notice">
              Saved updates above work offline. Sources (require internet):{' '}
              <a
                href="https://wbbse.wb.gov.in/"
                target="_blank"
                rel="noreferrer"
                onClick={handleExternalLinkClick}
              >
                WBBSE official website ↗
              </a>{' '}
              and{' '}
              <a
                href="https://www.wbhmnews.com/2026/05/madhyamik-programme-2027.html?m=1"
                target="_blank"
                rel="noreferrer"
                onClick={handleExternalLinkClick}
              >
                Paschimbanga HM News ↗
              </a>
              . Saved snapshot: 1 December 2026. This page does not automatically fetch live board notices.
            </div>
          </div>
        </section>

        {/* Settings */}
        <section className={`page ${activePage === 'settings' ? 'active' : ''}`}>
          <div className="section-title">Settings &amp; Data</div>
          <p className="section-desc">
            Manage local reminders, install the app and protect your personal study data.
          </p>
          <div className="grid two-col">
            <div className="card">
              <div className="card-title">Reminders</div>
              <div className="card-sub mb-15">
                Set a daily nudge for your planned study start.
              </div>
              <div className="field">
                <label htmlFor="reminderTime">DAILY REMINDER TIME</label>
                <input
                  type="time"
                  id="reminderTime"
                  value={reminderInput}
                  onChange={(e) => setReminderInput(e.target.value)}
                />
              </div>
              <div className="setting-row mt-14">
                <div>
                  <label htmlFor="motivationalToggle" className="setting-name">
                    Motivational notifications (2–3x / week)
                  </label>
                  <div className="setting-desc">
                    Separate short English study encouragement sent offline.
                  </div>
                </div>
                <input
                  id="motivationalToggle"
                  type="checkbox"
                  checked={state.motivationalNotificationsEnabled !== false}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    setState((prev) => ({
                      ...prev,
                      motivationalNotificationsEnabled: enabled,
                    }));
                    if (nativeAndroid) {
                      void setNativeMotivationalEnabled(enabled);
                    }
                    showToast(
                      enabled
                        ? 'Motivational reminders enabled'
                        : 'Motivational reminders paused'
                    );
                  }}
                />
              </div>
              <div className="sound-picker-box">
                <div className="sound-picker-head">
                  <div>
                    <div className="setting-name" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Volume2 size={14} /> Alarm sound
                    </div>
                    <div className="setting-desc">
                      Used for Focus Timer and Daily Study Alarms · Active:{' '}
                      <strong>{selectedAlarmSoundLabel}</strong>
                    </div>
                  </div>
                  {nativeAndroid && (
                    <button
                      type="button"
                      className="small-btn"
                      onClick={handlePickDeviceSound}
                    >
                      Choose ringtone
                    </button>
                  )}
                </div>
                <div className="sound-option-list" role="radiogroup" aria-label="Alarm sound">
                  {DEMO_ALARM_SOUNDS.map((sound) => {
                    const isSelected = selectedAlarmSoundId === sound.id;
                    const isPlaying = previewingSoundId === sound.id;
                    return (
                      <div
                        key={sound.id}
                        className={`sound-option-row ${isSelected ? 'active' : ''}`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          className="sound-select-btn"
                          onClick={() => selectAlarmSound(sound.id)}
                        >
                          <span className="sound-radio">
                            {isSelected && <span className="sound-radio-dot" />}
                          </span>
                          <span className="sound-option-info">
                            <span className="sound-option-title-line">
                              <span className="sound-option-name">{sound.name}</span>
                              <span className="sound-option-tag">{sound.badge}</span>
                            </span>
                            <span className="sound-option-sub">{sound.tagline}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`sound-preview-btn ${isPlaying ? 'playing' : ''}`}
                          onClick={() => toggleSoundPreview(sound.id)}
                          aria-label={isPlaying ? `Stop ${sound.name}` : `Preview ${sound.name}`}
                        >
                          {isPlaying ? (
                            <>
                              <Square size={11} /> Stop
                            </>
                          ) : (
                            <>
                              <Play size={11} /> Preview
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                  {nativeAndroid && (
                    <div
                      className={`sound-option-row ${selectedAlarmSoundId === 'device_default' ? 'active' : ''}`}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selectedAlarmSoundId === 'device_default'}
                        className="sound-select-btn"
                        onClick={() => selectAlarmSound('device_default')}
                      >
                        <span className="sound-radio">
                          {selectedAlarmSoundId === 'device_default' && (
                            <span className="sound-radio-dot" />
                          )}
                        </span>
                        <span className="sound-option-info">
                          <span className="sound-option-title-line">
                            <span className="sound-option-name">Phone Default Alarm</span>
                            <span className="sound-option-tag">System</span>
                          </span>
                          <span className="sound-option-sub">
                            Uses your Android device&apos;s default alarm tone
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`sound-preview-btn ${previewingSoundId === 'device_default' ? 'playing' : ''}`}
                        onClick={() => toggleSoundPreview('device_default')}
                      >
                        {previewingSoundId === 'device_default' ? (
                          <>
                            <Square size={11} /> Stop
                          </>
                        ) : (
                          <>
                            <Play size={11} /> Preview
                          </>
                        )}
                      </button>
                    </div>
                  )}
                  {(nativeAndroid || selectedAlarmSoundId === 'device_custom') &&
                    Boolean(state.customAlarmSoundUri) && (
                      <div
                        className={`sound-option-row ${selectedAlarmSoundId === 'device_custom' ? 'active' : ''}`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selectedAlarmSoundId === 'device_custom'}
                          className="sound-select-btn"
                          onClick={() =>
                            selectAlarmSound(
                              'device_custom',
                              state.customAlarmSoundUri,
                              state.customAlarmSoundLabel
                            )
                          }
                        >
                          <span className="sound-radio">
                            {selectedAlarmSoundId === 'device_custom' && (
                              <span className="sound-radio-dot" />
                            )}
                          </span>
                          <span className="sound-option-info">
                            <span className="sound-option-title-line">
                              <span className="sound-option-name">
                                {state.customAlarmSoundLabel || 'Custom Phone Ringtone'}
                              </span>
                              <span className="sound-option-tag">Phone</span>
                            </span>
                            <span className="sound-option-sub">
                              Selected from device ringtones
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`sound-preview-btn ${previewingSoundId === 'device_custom' ? 'playing' : ''}`}
                          onClick={() =>
                            toggleSoundPreview('device_custom', state.customAlarmSoundUri)
                          }
                        >
                          {previewingSoundId === 'device_custom' ? (
                            <>
                              <Square size={11} /> Stop
                            </>
                          ) : (
                            <>
                              <Play size={11} /> Preview
                            </>
                          )}
                        </button>
                      </div>
                    )}
                </div>
              </div>
              <div className="update-actions mt-12">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    const nextTime = reminderInput || '19:00';
                    setState((prev) => ({ ...prev, reminderTime: nextTime }));
                    scheduleReminder(nextTime);
                    showToast('Daily reminder saved on this device');
                  }}
                >
                  Save reminder
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={requestNotifications}
                >
                  Enable notifications
                </button>
                {nativeAndroid && alarmPermissions && !alarmPermissions.exactAlarmGranted && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={requestExactAlarms}
                  >
                    Allow exact alarms
                  </button>
                )}
                {nativeAndroid &&
                  alarmPermissions &&
                  !alarmPermissions.batteryOptimizationIgnored && (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={requestBatteryExemption}
                    >
                      Allow background battery
                    </button>
                  )}
                {nativeAndroid && (
                  <>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={async () => {
                        await scheduleNativeTestAlarm(5, 'alarm');
                        showToast('Test alarm scheduled in 5s — you can minimize or lock screen');
                      }}
                    >
                      Test alarm (5s)
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={async () => {
                        await scheduleNativeTestAlarm(5, 'task');
                        showToast('Test task reminder scheduled in 5s');
                      }}
                    >
                      Test task notif (5s)
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={async () => {
                        await scheduleNativeTestAlarm(5, 'motivational');
                        showToast('Test motivational notification scheduled in 5s');
                      }}
                    >
                      Test motivation (5s)
                    </button>
                  </>
                )}
              </div>
              <div className="notice mt-13">
                {nativeAndroid ? (
                  <>
                    Scheduled offline using Android AlarmManager. Alarms and task reminders fire with sound and vibration and restore automatically after device restart even when the app is closed or the screen is off.
                    {alarmPermissions && (
                      <div style={{ marginTop: '6px' }}>
                        Notifications: <strong>{alarmPermissions.notificationsGranted ? 'Allowed' : 'Permission needed'}</strong> · Exact alarms: <strong>{alarmPermissions.exactAlarmGranted ? 'Allowed' : 'Permission needed'}</strong> · Battery: <strong>{alarmPermissions.batteryOptimizationIgnored ? 'Unrestricted' : 'Restricted'}</strong>
                      </div>
                    )}
                  </>
                ) : (
                  'On-device reminders work while this app is open. Install the Android APK for native background AlarmManager task and motivational notifications.'
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-title">Install &amp; offline use</div>
              <div className="card-sub mb-14">
                Install Madhyamik Focus on your phone for a home-screen shortcut.
              </div>
              <button type="button" className="primary-btn" onClick={handleInstallClick}>
                Install app
              </button>
              <div className="notice mt-13">
                After the first successful load, the app shell is cached for offline use. Updates and external board links need an internet connection.
              </div>
            </div>
          </div>

          <div className="card mt-16">
            <div className="card-title">Your data</div>
            <div className="card-sub mb-10">
              Study tasks, routine checks, exam checklist and focus history are automatically saved locally and mirrored offline across updates.
            </div>
            <div className="settings-list">
              <div className="setting-row">
                <div>
                  <div className="setting-name">Export a backup</div>
                  <div className="setting-desc">
                    Download your saved study data as a JSON file.
                  </div>
                </div>
                <button type="button" className="secondary-btn" onClick={exportData}>
                  Export data
                </button>
              </div>
              <div className="setting-row">
                <div>
                  <div className="setting-name">Restore a backup</div>
                  <div className="setting-desc">
                    Import a previously exported Madhyamik Focus JSON backup file.
                  </div>
                </div>
                <div>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    aria-label="Restore backup JSON file"
                    onChange={handleImportFile}
                  />
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => importInputRef.current?.click()}
                  >
                    Restore data
                  </button>
                </div>
              </div>
              <div className="setting-row">
                <div>
                  <div className="setting-name">Clear local data</div>
                  <div className="setting-desc">
                    Remove tasks and focus history from this device.
                  </div>
                </div>
                <button
                  type="button"
                  className="danger-btn"
                  onClick={() => setConfirmClearOpen(true)}
                >
                  Clear data
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <nav className="mobile-nav">
        <button
          type="button"
          className={activePage === 'overview' ? 'active' : ''}
          onClick={() => navigate('overview')}
        >
          <span>⌂</span>Home
        </button>
        <button
          type="button"
          className={activePage === 'planner' ? 'active' : ''}
          onClick={() => navigate('planner')}
        >
          <span>▦</span>Plan
        </button>
        <button
          type="button"
          className={activePage === 'timer' ? 'active' : ''}
          onClick={() => navigate('timer')}
        >
          <span>◷</span>Timer
        </button>
        <button
          type="button"
          className={activePage === 'routine' ? 'active' : ''}
          onClick={() => navigate('routine')}
        >
          <span>▤</span>Routine
        </button>
        <button
          type="button"
          className={activePage === 'prepos' ? 'active' : ''}
          onClick={() => navigate('prepos')}
        >
          <span>✦</span>PrepOS
        </button>
      </nav>

      {addTaskModalOpen && (
        <div
          className="confirm-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setEditingTaskId(null);
              setAddTaskModalOpen(false);
            }
          }}
        >
          <div className="confirm-modal" style={{ maxWidth: '460px' }}>
            <div className="card-head" style={{ marginBottom: '12px' }}>
              <div>
                <div className="card-title">
                  {editingTaskId !== null ? 'Edit study task' : 'Add an extra study task'}
                </div>
                <div className="card-sub">Choose a date, subject and a clear target.</div>
              </div>
            </div>
            <form onSubmit={handleSaveTask}>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="taskDate">DATE</label>
                  <input
                    id="taskDate"
                    type="date"
                    value={taskDate}
                    onChange={(e) => setTaskDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="taskSubject">SUBJECT</label>
                  <select
                    id="taskSubject"
                    value={taskSubject}
                    onChange={(e) => setTaskSubject(e.target.value)}
                  >
                    {PLANNER_SUBJECTS.map((subj) => (
                      <option key={subj} value={subj}>
                        {subj}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field mt-12">
                <label htmlFor="taskTitle">YOUR TASK / PERSONAL PLAN</label>
                <input
                  id="taskTitle"
                  maxLength={120}
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g. Revise Chapter 3, solve 10 questions…"
                  required
                />
              </div>
              <div className="form-row mt-12">
                <div className="field">
                  <label htmlFor="taskTime">REMINDER TIME (OPTIONAL)</label>
                  <input
                    id="taskTime"
                    type="time"
                    value={taskTime}
                    onChange={(e) => setTaskTime(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="taskDuration">TARGET DURATION</label>
                  <select
                    id="taskDuration"
                    value={taskDuration}
                    onChange={(e) => setTaskDuration(Number(e.target.value))}
                  >
                    <option value={15}>15 minutes</option>
                    <option value={25}>25 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={45}>45 minutes</option>
                    <option value={60}>60 minutes</option>
                    <option value={90}>90 minutes</option>
                    <option value={120}>120 minutes</option>
                  </select>
                </div>
              </div>
              <div className="update-actions mt-16">
                <button className="primary-btn" type="submit">
                  {editingTaskId !== null ? 'Save changes' : '＋ Add to plan'}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setEditingTaskId(null);
                    setAddTaskModalOpen(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {timerAlarmActive && (
        <div className="confirm-backdrop" role="alertdialog" aria-modal="true">
          <div className="confirm-modal" style={{ textAlign: 'center', maxWidth: '380px' }}>
            <div className="alarm-modal-icon">
              <BellRing size={24} />
            </div>
            <div className="card-title" style={{ fontSize: '18px' }}>
              Time&apos;s up!
            </div>
            <p className="card-sub mt-12" style={{ fontSize: '12.5px', lineHeight: 1.5 }}>
              {completedSessionInfo
                ? `${completedSessionInfo.mins} min focus session recorded for ${completedSessionInfo.subject}${completedSessionInfo.topic ? ` (${completedSessionInfo.topic})` : ''}.`
                : 'Your focus session is complete.'}
            </p>
            <div className="timer-actions mt-16">
              <button
                type="button"
                className="timer-start-pill"
                onClick={handleTimerReset}
              >
                Dismiss alarm
              </button>
              <button
                type="button"
                className="secondary-btn timer-reset-pill"
                onClick={handleTimerStartPause}
              >
                Restart
              </button>
            </div>
          </div>
        </div>
      )}

      {!timerAlarmActive && nativeOverlayAlarm && (
        <div className="confirm-backdrop" role="alertdialog" aria-modal="true">
          <div className="confirm-modal" style={{ textAlign: 'center', maxWidth: '380px' }}>
            <div className="alarm-modal-icon">
              <BellRing size={24} />
            </div>
            <div className="card-title" style={{ fontSize: '18px' }}>
              {nativeOverlayAlarm.title}
            </div>
            <p className="card-sub mt-12" style={{ fontSize: '12.5px', lineHeight: 1.5 }}>
              {nativeOverlayAlarm.body}
            </p>
            <div className="timer-actions mt-16">
              <button
                type="button"
                className="timer-start-pill"
                onClick={stopTimerAlarm}
              >
                Dismiss alarm
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmClearOpen && (
        <div className="confirm-backdrop" role="dialog" aria-modal="true">
          <div className="confirm-modal">
            <div className="card-title">Clear local data</div>
            <p className="card-sub mt-12">
              Clear all saved tasks and focus sessions on this device?
            </p>
            <div className="update-actions mt-16">
              <button type="button" className="danger-btn" onClick={clearAllData}>
                Clear data
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setConfirmClearOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`toast ${toastVisible ? 'show' : ''}`}>{toastMsg}</div>
    </div>
  );
}
