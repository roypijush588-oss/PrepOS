import type { AppState, PlannedTask, StudyLog, StudyWindow, Subject, Chapter } from '../types';

const toMinutes = (time: string): number => {
  const match = time.match(/^(\d{2}):(\d{2})$/);
  if (!match) return Number.NaN;
  const h = Number(match[1]); const m = Number(match[2]);
  if (h > 23 || m > 59) return Number.NaN;
  return h * 60 + m;
};
const toTime = (minutes: number): string => {
  const safe = Math.max(0, Math.min(1439, Math.floor(minutes)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};
const makeId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const dateKey = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const plusDays = (date: Date, count: number): Date => { const next = new Date(date); next.setDate(next.getDate() + count); return next; };

function eligibleWindows(windows: StudyWindow[], date: Date): StudyWindow[] {
  const candidates = windows
    .filter((window) => Array.isArray(window.days) && window.days.includes(date.getDay()))
    .map((window) => ({ ...window, startMinute: toMinutes(window.start), endMinute: toMinutes(window.end) }))
    .filter((window) => Number.isFinite(window.startMinute) && Number.isFinite(window.endMinute) && window.endMinute > window.startMinute)
    .sort((a, b) => a.startMinute - b.startMinute);

  const merged: Array<StudyWindow & { startMinute: number; endMinute: number }> = [];
  for (const window of candidates) {
    const previous = merged[merged.length - 1];
    if (previous && window.startMinute <= previous.endMinute) {
      previous.endMinute = Math.max(previous.endMinute, window.endMinute);
      previous.end = toTime(previous.endMinute);
      previous.label = `${previous.label} + ${window.label}`;
    } else {
      merged.push({ ...window });
    }
  }
  return merged.map(({ id, start, end, label, days }) => ({ id, start, end, label, days }));
}

export function chapterFor(subject: Subject, now = new Date()): Chapter | undefined {
  const open = subject.chapters.filter((chapter) => chapter.status !== 'completed');
  return open.sort((a, b) => {
    const dueA = a.status === 'revision-due' || (a.revisionDueAt && new Date(a.revisionDueAt) <= now) ? -100 : 0;
    const dueB = b.status === 'revision-due' || (b.revisionDueAt && new Date(b.revisionDueAt) <= now) ? -100 : 0;
    const stageA = a.status === 'learning' ? -8 : 0;
    const stageB = b.status === 'learning' ? -8 : 0;
    return (dueA + stageA + a.confidence * 5) - (dueB + stageB + b.confidence * 5);
  })[0];
}

function minutesInLastDays(state: AppState, subjectId: string, days = 7): number {
  const cut = new Date(); cut.setHours(0, 0, 0, 0); cut.setDate(cut.getDate() - days + 1);
  return state.logs.filter((log) => log.subjectId === subjectId && new Date(`${log.date}T00:00:00`) >= cut)
    .reduce((sum, log) => sum + Math.max(0, log.minutes), 0);
}

function recentAccuracy(state: AppState, subjectId: string): number | null {
  const logs = state.logs.filter((log) => log.subjectId === subjectId && typeof log.correct === 'number' && typeof log.total === 'number' && log.total > 0).slice(-8);
  if (!logs.length) return null;
  const correct = logs.reduce((sum, log) => sum + (log.correct ?? 0), 0);
  const total = logs.reduce((sum, log) => sum + (log.total ?? 0), 0);
  return total ? correct / total : null;
}

function examPressure(examDate: string, today: Date): number {
  if (!examDate) return 1;
  const target = new Date(`${examDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return 1;
  const remaining = Math.ceil((target.getTime() - today.getTime()) / 86_400_000);
  if (remaining <= 0) return 1;
  if (remaining <= 7) return 1.9;
  if (remaining <= 21) return 1.55;
  if (remaining <= 45) return 1.25;
  return 1;
}

export function getSubjectPriorityScore(state: AppState, subject: Subject, today = new Date()): number {
  const open = subject.chapters.filter((chapter) => chapter.status !== 'completed');
  if (!open.length) return 0;
  const lowConfidence = Math.max(0, 6 - subject.confidence) * 2.1;
  const importance = Math.max(1, subject.priority) * 1.35;
  const backlog = Math.min(open.length, 10) * 0.55;
  const dueRevision = open.some((chapter) => chapter.status === 'revision-due' || (chapter.revisionDueAt && new Date(chapter.revisionDueAt) <= today)) ? 3.2 : 0;
  const weeklyDeficit = Math.max(0, subject.weeklyTargetMinutes - minutesInLastDays(state, subject.id));
  const targetPressure = Math.min(3, weeklyDeficit / 90);
  const accuracy = recentAccuracy(state, subject.id);
  const performanceRisk = accuracy === null ? 0 : Math.max(0, 0.75 - accuracy) * 5;
  return (lowConfidence + importance + backlog + dueRevision + targetPressure + performanceRisk) * examPressure(state.profile.examDate, today);
}

function pickSubject(state: AppState, usage: Map<string, number>, lastSubjectId?: string, today = new Date()): Subject | undefined {
  const candidates = state.subjects.filter((subject) => subject.chapters.some((chapter) => chapter.status !== 'completed'));
  if (!candidates.length) return undefined;
  return [...candidates].sort((a, b) => {
    const scoreA = getSubjectPriorityScore(state, a, today) / (1 + (usage.get(a.id) ?? 0) / 75) - (a.id === lastSubjectId ? 2 : 0);
    const scoreB = getSubjectPriorityScore(state, b, today) / (1 + (usage.get(b.id) ?? 0) / 75) - (b.id === lastSubjectId ? 2 : 0);
    return scoreB - scoreA;
  })[0];
}

function getTaskKind(chapter: Chapter): PlannedTask['kind'] {
  if (chapter.status === 'revision-due' || (chapter.revisionDueAt && new Date(chapter.revisionDueAt) <= new Date())) return 'revision';
  return chapter.status === 'learning' ? 'practice' : 'learn';
}

export function generateDailyPlan(state: AppState, date = new Date(), options: { onlyFuture?: boolean; now?: Date } = {}): PlannedTask[] {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const key = dateKey(day);
  const windows = eligibleWindows(state.profile.studyWindows, day);
  const result: PlannedTask[] = [];
  const usage = new Map<string, number>();
  const focus = Math.max(20, Math.min(90, Math.round(state.profile.focusMinutes || 40)));
  const breakMinutes = Math.max(0, Math.min(30, Math.round(state.profile.breakMinutes ?? 10)));
  const now = options.now ?? new Date();
  const isToday = dateKey(now) === key;
  let lastSubjectId: string | undefined;

  for (const window of windows) {
    let cursor = toMinutes(window.start);
    const end = toMinutes(window.end);
    if (options.onlyFuture && isToday) cursor = Math.max(cursor, now.getHours() * 60 + now.getMinutes() + 5);
    if (end <= cursor) continue;
    while (cursor + 20 <= end) {
      const subject = pickSubject(state, usage, lastSubjectId, day);
      if (!subject) break;
      const chapter = chapterFor(subject, day);
      if (!chapter) break;
      const remaining = end - cursor;
      const duration = Math.min(focus, remaining, Math.max(20, chapter.estimatedMinutes || 40));
      if (duration < 20) break;
      const kind = getTaskKind(chapter);
      result.push({
        id: makeId(), date: key, subjectId: subject.id, chapterId: chapter.id,
        title: `${kind === 'revision' ? 'Revise' : kind === 'practice' ? 'Practice' : 'Study'} ${chapter.title}`,
        start: toTime(cursor), end: toTime(cursor + duration), durationMinutes: duration, kind, completed: false, source: kind === 'revision' ? 'revision' : 'planner',
      });
      usage.set(subject.id, (usage.get(subject.id) ?? 0) + duration);
      lastSubjectId = subject.id;
      cursor += duration + (cursor + duration + breakMinutes < end ? breakMinutes : 0);
    }
  }
  return result;
}

export function rebuildRemainingDailyPlan(state: AppState, date = new Date(), now = new Date()): PlannedTask[] {
  const key = dateKey(date);
  const completed = state.tasks.filter((task) => task.date === key && task.completed);
  const remainingState: AppState = {
    ...state,
    tasks: state.tasks.filter((task) => task.date !== key || task.completed),
  };
  const generated = generateDailyPlan(remainingState, date, { onlyFuture: true, now });
  const occupied = completed.map((task) => [toMinutes(task.start), toMinutes(task.end)] as const);
  const safe = generated.filter((task) => {
    const start = toMinutes(task.start); const end = toMinutes(task.end);
    return !occupied.some(([a, b]) => start < b && end > a);
  });
  return [...completed, ...safe].sort((a, b) => a.start.localeCompare(b.start));
}

export function generateWeeklyPlan(state: AppState, startDate = new Date()): PlannedTask[] {
  const tasks: PlannedTask[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const day = plusDays(startDate, offset);
    const generated = generateDailyPlan(state, day, { onlyFuture: offset === 0 });
    tasks.push(...generated);
  }
  return tasks;
}

export function todayKey(date = new Date()): string { return dateKey(date); }

export function minutesAvailableToday(windows: StudyWindow[], date = new Date()): number {
  return eligibleWindows(windows, date).reduce((total, window) => total + Math.max(0, toMinutes(window.end) - toMinutes(window.start)), 0);
}

export function getStudyStreak(logs: StudyLog[], now = new Date()): number {
  const studied = new Set(logs.filter((log) => log.minutes > 0 && /^\d{4}-\d{2}-\d{2}$/.test(log.date)).map((log) => log.date));
  if (!studied.size) return 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Today not studied yet should not break a streak the student is keeping alive.
  const studiedToday = studied.has(dateKey(cursor));
  if (!studiedToday) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (studied.has(dateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function daysUntil(dateString: string): number | null {
  if (!dateString) return null;
  const target = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / 86_400_000);
}

export function getAdaptiveStudyInsights(state: AppState): Array<{ subject: string; score: number; reason: string }> {
  const today = new Date();
  return state.subjects.map((subject) => {
    const due = subject.chapters.filter((chapter) => chapter.status === 'revision-due' || (chapter.revisionDueAt && new Date(chapter.revisionDueAt) <= today)).length;
    const open = subject.chapters.filter((chapter) => chapter.status !== 'completed').length;
    const accuracy = recentAccuracy(state, subject.id);
    const reason = due ? `${due} chapter revision(s) due` : accuracy !== null && accuracy < 0.65 ? `Recent practice accuracy is ${Math.round(accuracy * 100)}%` : subject.confidence <= 2 ? 'Self-rated confidence is low' : `${open} unfinished chapter(s)`;
    return { subject: subject.name, score: Math.round(getSubjectPriorityScore(state, subject, today) * 10) / 10, reason };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
}