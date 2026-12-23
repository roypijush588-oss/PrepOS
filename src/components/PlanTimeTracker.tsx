import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  Clock,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { DAY_ORDER, DayKey, RoutineSlot, WEEKLY_SYSTEM } from '../data/studySystem';

export interface StudyTaskItem {
  id: number;
  date: string;
  subject: string;
  title: string;
  duration: number;
  done: boolean;
}

export interface TrackerEntry {
  seconds: number;
  note?: string;
}

export interface ActiveTracker {
  date: string;
  itemId: string;
  title: string;
  subject: string;
  startedAt: number;
}

type PlanTabFilter = 'all' | 'planned';

interface PlanTimeTrackerProps {
  todayISO: string;
  todayDayKey: DayKey;
  selectedDay: DayKey;
  onSelectDay: (dayKey: DayKey) => void;
  routineChecks: Record<string, Record<string, boolean>>;
  tasks: StudyTaskItem[];
  onOpenAddTask: (defaultDate: string) => void;
  trackerLogs: Record<string, TrackerEntry>;
  activeTracker: ActiveTracker | null;
  onTogglePlay: (dateISO: string, itemId: string, title: string, subject: string) => void;
  onSaveNote: (dateISO: string, itemId: string, note: string) => void;
  onResetTrackedTime: (dateISO: string, itemId: string) => void;
}

const toISO = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const parseTimeToMinutes = (timeStr: string): number | null => {
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const mins = Number(match[2]);
  const period = match[3].toUpperCase();
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
};

const getSlotPlannedMinutes = (slot: RoutineSlot): number => {
  if (!slot.end) return 30;
  const s = parseTimeToMinutes(slot.start);
  const e = parseTimeToMinutes(slot.end);
  if (s === null || e === null) return 30;
  let diff = e - s;
  if (diff <= 0) diff += 1440;
  return diff;
};

const formatDurationShort = (seconds: number, isRunning: boolean): string => {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe === 0) return '0:00';
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (isRunning || safe < 60) {
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `0:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${hrs}:${String(mins).padStart(2, '0')}`;
};

const formatTotalHeader = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds));
  const totalMins = Math.floor(safe / 60);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (safe > 0 && totalMins === 0) {
    return `0:00:${String(safe).padStart(2, '0')}`;
  }
  return `${hrs}:${String(mins).padStart(2, '0')}`;
};

const formatDurationWords = (minsTotal: number): string => {
  const abs = Math.max(1, Math.round(minsTotal));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h} hr${h > 1 ? 's' : ''}`;
  return `${m} min`;
};

const formatHeaderDate = (iso: string, todayISO: string): string => {
  const d = new Date(`${iso}T12:00:00`);
  const month = d.toLocaleDateString('en-US', { month: 'short' });
  const day = d.getDate();
  if (iso === todayISO) {
    return `Today, ${month}. ${day}`;
  }
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
  return `${weekday}, ${month}. ${day}`;
};

const getCurrentWeekDatesByDay = (todayISO: string): Record<DayKey, string> => {
  const d = new Date(`${todayISO}T12:00:00`);
  const jsDay = d.getDay(); // 0 Sun .. 6 Sat
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  d.setDate(d.getDate() + diffToMonday);

  const map = {} as Record<DayKey, string>;
  DAY_ORDER.forEach((dk, idx) => {
    const copy = new Date(d);
    copy.setDate(d.getDate() + idx);
    map[dk] = toISO(copy);
  });
  return map;
};

export default function PlanTimeTracker({
  todayISO,
  todayDayKey,
  selectedDay,
  onSelectDay,
  routineChecks,
  tasks,
  onOpenAddTask,
  trackerLogs,
  activeTracker,
  onTogglePlay,
  onSaveNote,
  onResetTrackedTime,
}: PlanTimeTrackerProps) {
  const [tabFilter, setTabFilter] = useState<PlanTabFilter>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [noteModal, setNoteModal] = useState<{
    date: string;
    itemId: string;
    title: string;
    trackedSeconds: number;
    draft: string;
  } | null>(null);

  useEffect(() => {
    if (!activeTracker) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeTracker]);

  const weekDates = useMemo(() => getCurrentWeekDatesByDay(todayISO), [todayISO]);
  const selectedDate = weekDates[selectedDay];
  const activeDayPlan = WEEKLY_SYSTEM[selectedDay];

  const getTrackedSeconds = (dateISO: string, itemId: string): number => {
    const saved = trackerLogs[`${dateISO}:${itemId}`]?.seconds || 0;
    if (activeTracker && activeTracker.date === dateISO && activeTracker.itemId === itemId) {
      return saved + Math.max(0, Math.floor((nowMs - activeTracker.startedAt) / 1000));
    }
    return saved;
  };

  const customTasksForDay = useMemo(
    () => tasks.filter((t) => t.date === selectedDate),
    [tasks, selectedDate]
  );

  const totalDaySeconds = useMemo(() => {
    let sum = 0;
    for (const slot of activeDayPlan.slots) {
      sum += getTrackedSeconds(selectedDate, slot.id);
    }
    for (const t of customTasksForDay) {
      sum += getTrackedSeconds(selectedDate, `task-${t.id}`);
    }
    return sum;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDayPlan.slots, customTasksForDay, selectedDate, trackerLogs, activeTracker, nowMs]);

  const getDayStatus = (dk: DayKey): 'logged' | 'pending' | 'none' => {
    const iso = weekDates[dk];
    const plan = WEEKLY_SYSTEM[dk];
    const checks = routineChecks[`${todayISO}:${dk}`] || {};
    const dayCustomTasks = tasks.filter((t) => t.date === iso);

    const hasTracked =
      plan.slots.some((s) => (trackerLogs[`${iso}:${s.id}`]?.seconds || 0) > 0) ||
      dayCustomTasks.some((t) => (trackerLogs[`${iso}:task-${t.id}`]?.seconds || 0) > 0) ||
      activeTracker?.date === iso;

    const hasChecked =
      dk === todayDayKey &&
      (plan.slots.some((s) => checks[s.id]) || dayCustomTasks.some((t) => t.done));

    if (hasTracked || hasChecked) return 'logged';
    if (iso <= todayISO || dayCustomTasks.length > 0) return 'pending';
    return 'none';
  };

  const visibleSlots = useMemo(() => {
    if (tabFilter === 'planned') {
      return activeDayPlan.slots.filter(
        (s) => s.category !== 'break' && s.category !== 'routine' && s.title.toLowerCase() !== 'sleep'
      );
    }
    return activeDayPlan.slots;
  }, [activeDayPlan.slots, tabFilter]);

  const visibleCustomTasks = useMemo(() => {
    if (tabFilter === 'planned') {
      return customTasksForDay.filter((t) => !t.done);
    }
    return customTasksForDay;
  }, [customTasksForDay, tabFilter]);

  const openNoteEditor = (dateISO: string, itemId: string, title: string, trackedSeconds: number) => {
    const currentNote = trackerLogs[`${dateISO}:${itemId}`]?.note || '';
    setNoteModal({
      date: dateISO,
      itemId,
      title,
      trackedSeconds,
      draft: currentNote,
    });
  };

  const handleSaveNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteModal) return;
    onSaveNote(noteModal.date, noteModal.itemId, noteModal.draft.trim());
    setNoteModal(null);
  };

  return (
    <div className="card tracker-card mt-16">
      {/* Header matching reference time tracker */}
      <div className="tracker-header">
        <div className="tracker-header-left">
          <div className="tracker-cal-toggle" aria-hidden="true">
            <Clock size={16} />
          </div>
          <div className="tracker-date-btn">
            <span className="tracker-date-title">{formatHeaderDate(selectedDate, todayISO)}</span>
            <span className="tracker-date-sub">Time Tracker · {activeDayPlan.label}</span>
          </div>
        </div>

        <div className="tracker-header-right">
          {activeTracker && (
            <span className="tracker-live-badge" title={`Tracking: ${activeTracker.title}`}>
              <span className="tracker-live-dot" />
              Live
            </span>
          )}
          <div className="tracker-total-time" aria-label="Total tracked time for selected day">
            {formatTotalHeader(totalDaySeconds)}
          </div>
        </div>
      </div>

      {/* 7-Day Week Strip matching reference pill selector */}
      <div className="tracker-week-strip mb-14">
        {DAY_ORDER.map((dk) => {
          const iso = weekDates[dk];
          const dayNum = new Date(`${iso}T12:00:00`).getDate();
          const isSelected = dk === selectedDay;
          const isToday = dk === todayDayKey;
          const status = getDayStatus(dk);
          return (
            <button
              key={dk}
              type="button"
              className={`tracker-day-pill ${isSelected ? 'selected' : ''} ${
                isToday ? 'today' : ''
              }`}
              onClick={() => onSelectDay(dk)}
            >
              <span className="tracker-day-name">{WEEKLY_SYSTEM[dk].shortLabel}</span>
              <span className="tracker-day-num">{dayNum}</span>
              <span className={`tracker-day-dot ${status}`} />
            </button>
          );
        })}
      </div>

      {/* All Tasks | Planned Only underline tabs */}
      <div className="tracker-tabs-bar">
        <div className="tracker-tabs">
          <button
            type="button"
            className={`tracker-tab ${tabFilter === 'all' ? 'active' : ''}`}
            onClick={() => setTabFilter('all')}
          >
            All Tasks
          </button>
          <button
            type="button"
            className={`tracker-tab ${tabFilter === 'planned' ? 'active' : ''}`}
            onClick={() => setTabFilter('planned')}
          >
            Planned Only
          </button>
        </div>
      </div>

      {/* Active tracker notice if running on another day */}
      {activeTracker && activeTracker.date !== selectedDate && (
        <div className="tracker-running-elsewhere">
          <span>
            Tracking <strong>{activeTracker.title}</strong>
          </span>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              const found = DAY_ORDER.find((dk) => weekDates[dk] === activeTracker.date);
              if (found) onSelectDay(found);
            }}
          >
            Jump to day →
          </button>
        </div>
      )}

      {/* Time-tracked task rows */}
      <div className="tracker-list tracker-list-scroll">
        {visibleSlots.length === 0 && visibleCustomTasks.length === 0 ? (
          <div className="tracker-empty">
            <ClipboardList size={34} strokeWidth={1.5} />
            <div>No Task</div>
          </div>
        ) : (
          <>
            {visibleSlots.map((slot) => {
              const trackedSeconds = getTrackedSeconds(selectedDate, slot.id);
              const isRunning =
                activeTracker?.date === selectedDate && activeTracker?.itemId === slot.id;
              const plannedMins = getSlotPlannedMinutes(slot);
              const trackedMins = trackedSeconds / 60;
              const diffMins = plannedMins - trackedMins;
              const isOvertime = trackedSeconds > plannedMins * 60;
              const note = trackerLogs[`${selectedDate}:${slot.id}`]?.note || '';

              const statusText = isOvertime
                ? `${formatDurationWords(Math.abs(diffMins))} overtime`
                : trackedSeconds > 0
                  ? `${formatDurationWords(Math.max(1, diffMins))} left`
                  : slot.meta;

              return (
                <div key={slot.id} className={`tracker-row ${isRunning ? 'running' : ''}`}>
                  <button
                    type="button"
                    className={`tracker-play-btn ${isRunning ? 'playing' : ''}`}
                    onClick={() =>
                      onTogglePlay(selectedDate, slot.id, slot.title, slot.meta.split('·')[0].trim())
                    }
                    aria-label={isRunning ? `Pause ${slot.title}` : `Start tracking ${slot.title}`}
                    title={isRunning ? 'Pause timer' : 'Start tracking time'}
                  >
                    {isRunning ? (
                      <Pause size={15} fill="currentColor" />
                    ) : (
                      <Play size={15} fill="currentColor" style={{ marginLeft: '2px' }} />
                    )}
                  </button>

                  <div className="tracker-row-main">
                    <div className={`tracker-row-kicker ${isOvertime ? 'overtime' : ''}`}>
                      <span>{statusText}</span>
                    </div>
                    <div className="tracker-row-title">{slot.title}</div>
                    <button
                      type="button"
                      className={`tracker-note-btn ${note ? 'has-note' : 'empty-note'}`}
                      onClick={() =>
                        openNoteEditor(selectedDate, slot.id, slot.title, trackedSeconds)
                      }
                    >
                      <MessageSquare size={11} />
                      <span>{note || 'No comment yet'}</span>
                    </button>
                  </div>

                  <div className="tracker-row-right">
                    <span className={`tracker-row-time ${isRunning ? 'running' : ''}`}>
                      {formatDurationShort(trackedSeconds, isRunning)}
                    </span>
                  </div>
                </div>
              );
            })}

            {visibleCustomTasks.map((task) => {
              const itemId = `task-${task.id}`;
              const trackedSeconds = getTrackedSeconds(selectedDate, itemId);
              const isRunning =
                activeTracker?.date === selectedDate && activeTracker?.itemId === itemId;
              const trackedMins = trackedSeconds / 60;
              const diffMins = task.duration - trackedMins;
              const isOvertime = trackedSeconds > task.duration * 60;
              const note = trackerLogs[`${selectedDate}:${itemId}`]?.note || '';

              const statusText = isOvertime
                ? `${formatDurationWords(Math.abs(diffMins))} overtime`
                : trackedSeconds > 0
                  ? `${formatDurationWords(Math.max(1, diffMins))} left`
                  : `${task.subject} · ${task.duration} min`;

              return (
                <div key={task.id} className={`tracker-row ${isRunning ? 'running' : ''}`}>
                  <button
                    type="button"
                    className={`tracker-play-btn ${isRunning ? 'playing' : ''}`}
                    onClick={() => onTogglePlay(selectedDate, itemId, task.title, task.subject)}
                    aria-label={isRunning ? `Pause ${task.title}` : `Start tracking ${task.title}`}
                    title={isRunning ? 'Pause timer' : 'Start tracking time'}
                  >
                    {isRunning ? (
                      <Pause size={15} fill="currentColor" />
                    ) : (
                      <Play size={15} fill="currentColor" style={{ marginLeft: '2px' }} />
                    )}
                  </button>

                  <div className="tracker-row-main">
                    <div className={`tracker-row-kicker ${isOvertime ? 'overtime' : ''}`}>
                      <span>{statusText}</span>
                    </div>
                    <div className="tracker-row-title">{task.title}</div>
                    <button
                      type="button"
                      className={`tracker-note-btn ${note ? 'has-note' : 'empty-note'}`}
                      onClick={() => openNoteEditor(selectedDate, itemId, task.title, trackedSeconds)}
                    >
                      <MessageSquare size={11} />
                      <span>{note || 'No comment yet'}</span>
                    </button>
                  </div>

                  <div className="tracker-row-right">
                    <span className={`tracker-row-time ${isRunning ? 'running' : ''}`}>
                      {formatDurationShort(trackedSeconds, isRunning)}
                    </span>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* Bottom "+ New Task" trigger matching reference */}
      <div className="tracker-footer-action">
        <button
          type="button"
          className="tracker-new-link"
          onClick={() => onOpenAddTask(selectedDate)}
        >
          <Plus size={16} />
          <span>New Task</span>
        </button>
      </div>

      {/* Note / Comment Editor Modal */}
      {noteModal && (
        <div
          className="confirm-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNoteModal(null);
          }}
        >
          <div className="confirm-modal" style={{ maxWidth: '420px' }}>
            <div className="card-head" style={{ marginBottom: '12px' }}>
              <div>
                <div className="card-title">Task note</div>
                <div className="card-sub">{noteModal.title}</div>
              </div>
            </div>
            <form onSubmit={handleSaveNoteSubmit}>
              <div className="field">
                <label htmlFor="trackerNoteInput">STUDY COMMENT / PROGRESS NOTE</label>
                <textarea
                  id="trackerNoteInput"
                  maxLength={200}
                  value={noteModal.draft}
                  onChange={(e) => setNoteModal({ ...noteModal, draft: e.target.value })}
                  placeholder="e.g. Solved 15 quadratic problems, marked 2 doubts in Error Book"
                  autoFocus
                />
              </div>

              <div className="update-actions mt-16" style={{ justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="submit" className="primary-btn">
                    Save note
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setNoteModal(null)}
                  >
                    Cancel
                  </button>
                </div>

                {noteModal.trackedSeconds > 0 && (
                  <button
                    type="button"
                    className="danger-btn"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    onClick={() => {
                      onResetTrackedTime(noteModal.date, noteModal.itemId);
                      setNoteModal(null);
                    }}
                    title="Reset tracked time for this task"
                  >
                    <RotateCcw size={12} />
                    Reset time
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
