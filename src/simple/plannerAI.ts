import type { AppState, BusyBlock, ExamEvent, PlannedTask, Subject } from '../prepos/types';
import { getSubjectPriorityScore } from '../prepos/lib/planner';
import { askLocalGemma, getGemmaStatus, plannerSystemInstruction } from '../prepos/lib/ai';

export const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export const localDateKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const parseDateKey = (key: string): Date => new Date(`${key}T12:00:00`);

export const addDays = (date: Date, count: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
};

const makeId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const toMinutes = (time: string): number => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return Number.NaN;
  const h = Number(match[1]); const m = Number(match[2]);
  return h > 23 || m > 59 ? Number.NaN : h * 60 + m;
};

const toTime = (mins: number): string => {
  const safe = Math.max(0, Math.min(1439, Math.round(mins)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};

export const formatTime12 = (time: string): string => {
  const mins = toMinutes(time);
  if (!Number.isFinite(mins)) return time;
  const h24 = Math.floor(mins / 60); const m = mins % 60;
  const h = ((h24 + 11) % 12) + 1;
  return `${h}:${String(m).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
};

export const formatDayHuman = (dateKey: string): string => {
  const date = parseDateKey(dateKey);
  return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(date);
};

export const daysUntilKey = (dateKey: string, now = new Date()): number => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = parseDateKey(dateKey);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
};

/* ------------------------------ request parsing ------------------------------ */

interface TimeToken { h: number; m: number; mer: 'am' | 'pm' | null }

const TIME_PATTERN = '(\\d{1,2}(?:[:.]\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?)';

function parseTimeToken(raw: string): TimeToken | null {
  const match = raw.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i);
  if (!match) return null;
  const h = Number(match[1]); const m = match[2] ? Number(match[2]) : 0;
  if (h > 23 || m > 59) return null;
  const mer = match[3] ? (match[3].toLowerCase().startsWith('p') ? 'pm' : 'am') : null;
  return { h, m, mer };
}

function minutesWithMeridian(token: TimeToken, meridian: 'am' | 'pm' | null): number {
  let h = token.h;
  const mer = token.mer ?? meridian;
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  return h * 60 + token.m;
}

function resolveTimeRange(rawA: string, rawB: string): [number, number] | null {
  const a = parseTimeToken(rawA); const b = parseTimeToken(rawB);
  if (!a || !b) return null;
  let start: number; let end: number;
  if (a.mer || b.mer) {
    const mer = b.mer ?? a.mer;
    start = minutesWithMeridian(a, mer);
    end = minutesWithMeridian(b, mer);
  } else {
    start = a.h * 60 + a.m;
    end = b.h * 60 + b.m;
    // No meridiem given ("busy 4-6"): a 1–5 o'clock start is afternoon/evening.
    if (start >= 60 && start <= 5 * 60) start += 12 * 60;
    if (end <= start && end <= 11 * 60) end += 12 * 60;
    if (end <= start && end + 12 * 60 <= 24 * 60) end += 12 * 60;
  }
  if (end <= start || end > 24 * 60) return null;
  return [start, end];
}

const SUBJECT_ALIASES: Record<string, string[]> = {
  math: ['math', 'maths', 'mathematics', 'ganit'],
  'physical-science': ['physical science', 'physics'],
  'life-science': ['life science', 'biology', 'bio'],
  history: ['history', 'itihas'],
  geography: ['geography', 'bhugol'],
  english: ['english'],
  bengali: ['bengali', 'bangla', 'বাংলা'],
};

const escapeRe = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function matchSubject(state: AppState, textLower: string): Subject | undefined {
  const ordered = [...state.subjects].sort((a, b) => b.name.length - a.name.length);
  for (const subject of ordered) {
    const name = subject.name.toLowerCase();
    if (new RegExp(`\\b${escapeRe(name)}\\b`).test(textLower)) return subject;
    const aliases = SUBJECT_ALIASES[subject.id] ?? [];
    if (aliases.some((alias) => new RegExp(`\\b${escapeRe(alias)}\\b`).test(textLower) || textLower.includes(alias))) return subject;
  }
  return undefined;
}

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function parseExamDate(textLower: string, now: Date): string | null {
  const iso = textLower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return iso[0];
  const inDays = textLower.match(/\bin\s+(\d{1,2})\s+days?\b/);
  if (inDays) return localDateKey(addDays(now, Math.min(60, Number(inDays[1]))));
  if (/\bnext week\b/.test(textLower)) return localDateKey(addDays(now, 7));
  if (/\btomorrow\b/.test(textLower)) return localDateKey(addDays(now, 1));
  if (/\btoday\b|\btonight\b/.test(textLower)) return localDateKey(now);
  const weekdayMatch = textLower.match(/\b(?:next|this|on|coming)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (weekdayMatch) {
    const target = DAY_NAMES.indexOf(weekdayMatch[1]);
    let delta = (target - now.getDay() + 7) % 7;
    if (delta === 0) delta = 7;
    return localDateKey(addDays(now, delta));
  }
  const monthRe = MONTH_NAMES.join('|');
  const before = textLower.match(new RegExp(`\\b(\\d{1,2})\\s+(?:of\\s+)?(${monthRe})\\b`));
  const after = textLower.match(new RegExp(`\\b(${monthRe})\\s+(\\d{1,2})\\b`));
  if (before || after) {
    const dayNumber = Number(before ? before[1] : after![2]);
    const monthIndex = MONTH_NAMES.indexOf(before ? before[2] : after![1]);
    if (monthIndex >= 0 && dayNumber >= 1 && dayNumber <= 31) {
      let date = new Date(now.getFullYear(), monthIndex, dayNumber, 12);
      if (date.getTime() < now.getTime() - 86_400_000) date = new Date(now.getFullYear() + 1, monthIndex, dayNumber, 12);
      return localDateKey(date);
    }
  }
  return null;
}

export interface PlannerRequest {
  busy: BusyBlock[];
  exams: ExamEvent[];
  planDays: string[];
  reply?: string;
  source: 'model' | 'rules';
}

export function parsePlannerRequest(rawText: string, state: AppState, now = new Date()): PlannerRequest {
  const text = rawText.replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  const today = localDateKey(now);
  const tomorrow = localDateKey(addDays(now, 1));
  const busy: BusyBlock[] = [];
  const exams: ExamEvent[] = [];

  const dayForBusy = /tomorrow|next day/.test(lower) && !/today|tonight/.test(lower) ? tomorrow : today;

  // Busy ranges: "busy 4-6 pm", "class from 10 to 12", "tuition 5:30 till 7"
  const rangeRe = new RegExp(
    `(busy|occupied|class|classes|tuition|tution|coaching|school|sleep|function|game|practice|programme|program)\\b[^.;\\n]{0,26}?${TIME_PATTERN}\\s*(?:to|till|until|til|and|-)\\s*${TIME_PATTERN}`,
    'i',
  );
  const rangeMatch = rangeRe.exec(text);
  if (rangeMatch) {
    const range = resolveTimeRange(rangeMatch[2], rangeMatch[3]);
    if (range) {
      const keyword = rangeMatch[1].toLowerCase();
      const title = keyword === 'busy' || keyword === 'occupied' ? 'Busy' : keyword.charAt(0).toUpperCase() + keyword.slice(1);
      busy.push({ id: makeId(), title, date: dayForBusy, start: toTime(range[0]), end: toTime(range[1]) });
    }
  }
  if (!busy.length) {
    const untilRe = new RegExp(`(busy|occupied|class|tuition|coaching|school)\\b[^.;\\n]{0,22}?(?:until|till|to)\\s+${TIME_PATTERN}`, 'i');
    const untilMatch = untilRe.exec(text);
    if (untilMatch) {
      const token = parseTimeToken(untilMatch[2]);
      const end = token ? minutesWithMeridian(token, token.mer ?? (token.h >= 1 && token.h <= 5 ? 'pm' : null)) : Number.NaN;
      if (Number.isFinite(end) && end > 0) {
        const keyword = untilMatch[1].toLowerCase();
        const title = keyword === 'busy' || keyword === 'occupied' ? 'Busy' : keyword.charAt(0).toUpperCase() + keyword.slice(1);
        busy.push({ id: makeId(), title, date: dayForBusy, start: '00:00', end: toTime(end) });
      }
    }
  }
  if (!busy.length) {
    const freeRe = new RegExp(`(?:free|available)\\s+(?:after|from)\\s+${TIME_PATTERN}`, 'i');
    const freeMatch = freeRe.exec(text);
    if (freeMatch) {
      const token = parseTimeToken(freeMatch[1]);
      const end = token ? minutesWithMeridian(token, token.mer ?? (token.h >= 1 && token.h <= 5 ? 'pm' : null)) : Number.NaN;
      if (Number.isFinite(end) && end > 0) {
        busy.push({ id: makeId(), title: 'Busy before', date: dayForBusy, start: '00:00', end: toTime(end) });
      }
    }
  }

  // Exams: "physics exam next Friday", "exam in 3 days", "history test tomorrow"
  const examRe = /\b(exam|test|mock|quiz|assessment|paper)\b/i;
  if (examRe.test(text)) {
    const date = parseExamDate(lower, now) ?? localDateKey(addDays(now, 7));
    const subject = matchSubject(state, lower);
    const titleText = subject ? `${subject.name} exam` : 'Exam';
    exams.push({ id: makeId(), subjectId: subject?.id ?? '', title: titleText, date });
  }

  // Which days should be replanned?
  const planDays: string[] = [];
  const wantsTomorrow = /\btomorrow\b|\bnext day\b/.test(lower);
  if (exams.length) {
    const examDate = parseDateKey(exams[0].date);
    const span = Math.max(0, Math.min(6, Math.round((examDate.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime()) / 86_400_000)));
    for (let i = 0; i <= span; i += 1) planDays.push(localDateKey(addDays(now, i)));
    if (/\bthis week\b|\bnext week\b|\bweek\b/.test(lower) && planDays.length < 7) {
      for (let i = planDays.length; i < 7; i += 1) planDays.push(localDateKey(addDays(now, i)));
    }
  } else if (/\bweek\b/.test(lower)) {
    for (let i = 0; i < 7; i += 1) planDays.push(localDateKey(addDays(now, i)));
  } else if (wantsTomorrow) {
    planDays.push(tomorrow);
    if (/\btoday\b|\btonight\b|\brest of\b/.test(lower)) planDays.unshift(today);
  } else if (busy.length || /\bplan\b|\bschedule\b|\btoday\b|\btonight\b|\brest of\b/.test(lower)) {
    planDays.push(dayForBusy);
  } else {
    planDays.push(today);
  }

  return { busy, exams, planDays: [...new Set(planDays)], source: 'rules' };
}

/* ------------------------------ plan building ------------------------------ */

function busyForDay(busyBlocks: BusyBlock[], dateKey: string): BusyBlock[] {
  const weekday = parseDateKey(dateKey).getDay();
  return busyBlocks.filter((block) => (block.date ? block.date === dateKey : Array.isArray(block.weekdays) && block.weekdays.includes(weekday)));
}

function subtractInterval(segments: Array<[number, number]>, start: number, end: number): Array<[number, number]> {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return segments;
  const next: Array<[number, number]> = [];
  for (const [s, e] of segments) {
    if (end <= s || start >= e) { next.push([s, e]); continue; }
    if (start > s) next.push([s, start]);
    if (end < e) next.push([end, e]);
  }
  return next;
}

function freeSegmentsForDay(state: AppState, dateKey: string, now: Date, onlyFuture: boolean): Array<[number, number]> {
  const day = parseDateKey(dateKey);
  const weekday = day.getDay();
  const windows = state.profile.studyWindows.filter((w) => Array.isArray(w.days) && w.days.includes(weekday));
  const effectiveWindows = windows.length ? windows : [{ id: 'default', start: '08:00', end: '12:00', label: 'Morning', days: [] }, { id: 'default2', start: '16:00', end: '21:00', label: 'Evening', days: [] }];
  let segments: Array<[number, number]> = [];
  for (const w of effectiveWindows) {
    const start = toMinutes(w.start); const end = toMinutes(w.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    let s = start;
    if (onlyFuture && localDateKey(now) === dateKey) s = Math.max(s, now.getHours() * 60 + now.getMinutes() + 5);
    if (end > s) segments.push([s, end]);
  }
  for (const block of busyForDay(state.busyBlocks, dateKey)) {
    segments = subtractInterval(segments, toMinutes(block.start), toMinutes(block.end));
  }
  // Keep manual, completed and past revision blocks untouched.
  const kept = state.tasks.filter((task) => task.date === dateKey && (task.completed || task.source === 'manual' || task.source === 'revision'));
  for (const task of kept) {
    segments = subtractInterval(segments, toMinutes(task.start), toMinutes(task.end));
  }
  return segments.sort((a, b) => a[0] - b[0]);
}

function examBoostForSubject(state: AppState, subjectId: string, dateKey: string): number {
  const day = parseDateKey(dateKey);
  let boost = 1;
  for (const exam of state.examEvents) {
    if (exam.subjectId && exam.subjectId !== subjectId) continue;
    const daysLeft = Math.round((parseDateKey(exam.date).getTime() - day.getTime()) / 86_400_000);
    if (daysLeft < 0 || daysLeft > 30) continue;
    const weight = daysLeft === 0 ? 2.4 : daysLeft <= 2 ? 2.0 : daysLeft <= 6 ? 1.6 : daysLeft <= 13 ? 1.3 : 1.1;
    boost = Math.max(boost, weight);
  }
  return boost;
}

function pickSubject(state: AppState, usage: Map<string, number>, lastSubjectId: string | undefined, dateKey: string): Subject | undefined {
  const day = parseDateKey(dateKey);
  const candidates = state.subjects.filter((subject) => subject.chapters.some((chapter) => chapter.status !== 'completed'));
  if (!candidates.length) return undefined;
  const scored = candidates.map((subject) => {
    const base = getSubjectPriorityScore(state, subject, day) * examBoostForSubject(state, subject.id, dateKey);
    const score = base / (1 + (usage.get(subject.id) ?? 0) / 60) - (subject.id === lastSubjectId ? 3 : 0);
    return { subject, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.subject;
}

/** Build adaptive study blocks for one day inside the free windows left after busy blocks and kept tasks. */
export function buildDayPlan(state: AppState, dateKey: string, now = new Date(), options: { onlyFuture?: boolean; maxBlocks?: number } = {}): PlannedTask[] {
  const day = parseDateKey(dateKey);
  const onlyFuture = (options.onlyFuture ?? true) && localDateKey(now) === dateKey;
  const segments = freeSegmentsForDay(state, dateKey, now, onlyFuture);
  const focus = Math.max(25, Math.min(60, Math.round(state.profile.focusMinutes || 40)));
  const breakMinutes = Math.max(5, Math.min(20, Math.round(state.profile.breakMinutes ?? 10)));
  const maxBlocks = options.maxBlocks ?? 5;
  const tasks: PlannedTask[] = [];
  const usage = new Map<string, number>();
  const chapterUses = new Map<string, number>();
  let lastSubjectId: string | undefined;

  for (const [start, end] of segments) {
    let cursor = start;
    while (cursor + 20 <= end && tasks.length < maxBlocks) {
      const subject = pickSubject(state, usage, lastSubjectId, dateKey);
      if (!subject) break;
      // Rotate chapters through the day: due and weak chapters first, but do not
      // repeat the same chapter block after block.
      const openChapters = subject.chapters.filter((item) => item.status !== 'completed');
      if (!openChapters.length) break;
      const chapter = [...openChapters].sort((a, b) => {
        const scoreA = (chapterUses.get(a.id) ?? 0) * 120 + (a.status === 'revision-due' || (a.revisionDueAt && new Date(a.revisionDueAt) <= day) ? -100 : 0) + (a.status === 'learning' ? -8 : 0) + a.confidence * 5;
        const scoreB = (chapterUses.get(b.id) ?? 0) * 120 + (b.status === 'revision-due' || (b.revisionDueAt && new Date(b.revisionDueAt) <= day) ? -100 : 0) + (b.status === 'learning' ? -8 : 0) + b.confidence * 5;
        return scoreA - scoreB;
      })[0];
      if (!chapter) break;
      const remaining = end - cursor;
      const duration = Math.min(focus, remaining, Math.max(20, chapter.estimatedMinutes || 40));
      if (duration < 20) break;
      const isRevision = chapter.status === 'revision-due' || Boolean(chapter.revisionDueAt && new Date(chapter.revisionDueAt) <= day);
      const kind: PlannedTask['kind'] = isRevision ? 'revision' : chapter.status === 'learning' ? 'practice' : 'learn';
      tasks.push({
        id: makeId(), date: dateKey, subjectId: subject.id, chapterId: chapter.id,
        title: `${kind === 'revision' ? 'Revise ' : kind === 'practice' ? 'Practice ' : 'Study '}${chapter.title}`,
        start: toTime(cursor), end: toTime(cursor + duration), durationMinutes: duration,
        kind, completed: false, source: 'ai', autoQuiz: true, note: subject.name,
      });
      usage.set(subject.id, (usage.get(subject.id) ?? 0) + duration);
      chapterUses.set(chapter.id, (chapterUses.get(chapter.id) ?? 0) + 1);
      lastSubjectId = subject.id;
      cursor += duration + (cursor + duration + breakMinutes <= end ? breakMinutes : 0);
    }
  }
  return tasks;
}

function addMockTasksForExams(state: AppState, planDays: string[], tasks: PlannedTask[], now: Date): PlannedTask[] {
  const today = localDateKey(now);
  const extra: PlannedTask[] = [];
  for (const exam of state.examEvents) {
    const daysLeft = daysUntilKey(exam.date, now);
    if (daysLeft < 0 || daysLeft > 7) continue;
    const mockDate = daysLeft >= 1 ? localDateKey(addDays(now, daysLeft - 1)) : today;
    if (!planDays.includes(mockDate)) continue;
    const subject = state.subjects.find((item) => item.id === exam.subjectId);
    const title = `Mock test — ${subject?.name ?? 'Mixed subjects'}`;
    const exists = [...state.tasks, ...tasks, ...extra].some((task) => task.date === mockDate && (task.kind === 'mock' || task.title === title) && !task.completed);
    if (exists) continue;
    // Free time left on that day after busy blocks, kept tasks and generated blocks.
    let segments = freeSegmentsForDay(state, mockDate, now, mockDate === today);
    for (const task of [...tasks, ...extra]) {
      if (task.date === mockDate) segments = subtractInterval(segments, toMinutes(task.start), toMinutes(task.end));
    }
    const tail = [...segments].reverse().find(([s, e]) => e - s >= 20);
    if (!tail) continue;
    extra.push({
      id: makeId(), date: mockDate, subjectId: exam.subjectId || state.subjects[0]?.id || '', chapterId: undefined,
      title, start: toTime(tail[1] - 20), end: toTime(tail[1]), durationMinutes: 20, kind: 'mock',
      completed: false, source: 'ai', autoQuiz: true, note: subject?.name ?? 'Mock test',
    });
  }
  return extra;
}

/* ------------------------------ applying a request ------------------------------ */

export interface ApplyResult { state: AppState; reply: string; addedTasks: number }

export function applyPlannerRequest(state: AppState, request: PlannerRequest, now = new Date()): ApplyResult {
  const today = localDateKey(now);
  const latest = localDateKey(addDays(now, 30));
  const validDate = (key: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= today && key <= latest;

  const busyBlocks = [...state.busyBlocks];
  for (const block of request.busy) {
    if (!validDate(block.date ?? today)) continue;
    const duplicate = busyBlocks.some((item) => item.date === block.date && item.start === block.start && item.end === block.end);
    if (!duplicate) busyBlocks.push(block);
  }
  const examEvents = [...state.examEvents];
  for (const exam of request.exams) {
    if (!validDate(exam.date)) continue;
    const duplicate = examEvents.some((item) => item.date === exam.date && item.subjectId === exam.subjectId);
    if (!duplicate) examEvents.push(exam);
  }

  let planDays = [...new Set(request.planDays.filter(validDate))].slice(0, 7);
  if (!planDays.length) {
    if (examEvents.length) {
      for (let i = 0; i < 7; i += 1) planDays.push(localDateKey(addDays(now, i)));
    } else if (busyBlocks.length) {
      planDays = [busyBlocks[busyBlocks.length - 1].date ?? today];
    } else {
      planDays = [today];
    }
  }

  const keepTask = (task: PlannedTask): boolean => {
    if (task.completed) return true;
    if (task.source === 'manual' || task.source === 'revision') return true;
    return !planDays.includes(task.date);
  };
  const keptTasks = state.tasks.filter(keepTask);
  const interim: AppState = { ...state, tasks: keptTasks, busyBlocks, examEvents };
  let tasks = [...keptTasks];
  let addedTasks = 0;
  for (const day of planDays) {
    const generated = buildDayPlan(interim, day, now, { onlyFuture: day === today });
    tasks = [...tasks, ...generated];
    addedTasks += generated.length;
  }
  const mocks = addMockTasksForExams(interim, planDays, tasks, now);
  tasks = [...tasks, ...mocks];
  addedTasks += mocks.length;

  const nextState: AppState = { ...state, tasks, busyBlocks, examEvents };

  // Build an honest, short reply from what was actually applied.
  const parts: string[] = [];
  const newBusy = request.busy.filter((block) => busyBlocks.includes(block));
  for (const block of newBusy) {
    const label = block.date === today ? 'today' : block.date === localDateKey(addDays(now, 1)) ? 'tomorrow' : formatDayHuman(block.date ?? today);
    if (block.title === 'Busy before') parts.push(`${label === 'today' ? 'Today' : label} is blocked until ${formatTime12(block.end)}`);
    else parts.push(`Blocked ${formatTime12(block.start)}–${formatTime12(block.end)} ${label} for ${block.title.toLowerCase() === 'busy' ? 'being busy' : block.title.toLowerCase()}`);
  }
  const newExams = request.exams.filter((exam) => examEvents.includes(exam));
  for (const exam of newExams) {
    const left = daysUntilKey(exam.date, now);
    parts.push(`${exam.title} added for ${formatDayHuman(exam.date)}${left >= 0 ? ` (${left} day${left === 1 ? '' : 's'} away)` : ''}`);
  }
  if (addedTasks > 0) {
    const dayLabels = planDays.length === 1 ? (planDays[0] === today ? 'today' : planDays[0] === localDateKey(addDays(now, 1)) ? 'tomorrow' : formatDayHuman(planDays[0])) : `the next ${planDays.length} days`;
    parts.push(`planned ${addedTasks} study block${addedTasks === 1 ? '' : 's'} for ${dayLabels}`);
    const next = tasks.filter((task) => task.date === today && !task.completed && !task.source?.includes('manual')).sort((a, b) => a.start.localeCompare(b.start))[0]
      ?? tasks.filter((task) => task.date >= today && !task.completed).sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`))[0];
    if (next) parts.push(`next up: ${next.title} at ${formatTime12(next.start)}${next.date === today ? '' : ` on ${formatDayHuman(next.date)}`}`);
  } else {
    const onlyToday = planDays.every((day) => day === today);
    const windowsToday = state.profile.studyWindows.filter((w) => Array.isArray(w.days) && w.days.includes(now.getDay()));
    const allPassed = onlyToday && windowsToday.length > 0 && windowsToday.every((w) => {
      const end = toMinutes(w.end);
      return Number.isFinite(end) && end <= now.getHours() * 60 + now.getMinutes();
    });
    if (allPassed) parts.push('today\'s study windows have already passed — add an evening window in You → When can you study, or say “plan tomorrow”');
    else if (onlyToday && windowsToday.length === 0) parts.push('no study window is set for today — add one in You → When can you study');
    else parts.push('there was no free study time left to plan — free a window or adjust your study hours');
  }
  const reply = parts.length ? `${parts.join('; ')}.` : 'Nothing to change — your plan is already up to date.';
  return { state: nextState, reply, addedTasks };
}

/* ------------------------------ model-assisted planning ------------------------------ */

function buildPlannerPrompt(text: string, state: AppState, now: Date): string {
  const windows = state.profile.studyWindows.map((w) => `${w.label} ${w.start}-${w.end}`).join(', ');
  const exams = state.examEvents.map((exam) => `${exam.title} on ${exam.date}`).join(', ') || 'none';
  const busy = state.busyBlocks.filter((b) => b.date && b.date >= localDateKey(now)).map((b) => `${b.title} ${b.date} ${b.start}-${b.end}`).join(', ') || 'none';
  return [
    `Now: ${formatDayHuman(localDateKey(now))} ${localDateKey(now)}, local time ${toTime(now.getHours() * 60 + now.getMinutes())}.`,
    `Student subjects: ${state.subjects.map((s) => s.name).join(', ')}.`,
    `Study windows: ${windows || 'none set'}.`,
    `Existing exams: ${exams}. Existing busy blocks: ${busy}.`,
    `Student message: "${text}"`,
    'Return the JSON object only.',
  ].join('\n');
}

function parseModelPlannerJson(raw: string, state: AppState, now: Date): PlannerRequest | null {
  const start = raw.indexOf('{'); const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try { data = JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  const root = data as Record<string, unknown>;
  const today = localDateKey(now);
  const latest = localDateKey(addDays(now, 30));
  const validDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= today && value <= latest && !Number.isNaN(parseDateKey(value).getTime());
  const validTime = (value: unknown): value is string => typeof value === 'string' && /^\d{2}:\d{2}$/.test(value) && Number.isFinite(toMinutes(value));

  const busy: BusyBlock[] = Array.isArray(root.busy)
    ? root.busy.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const raw = item as Record<string, unknown>;
        if (!validDate(raw.date) || !validTime(raw.start) || !validTime(raw.end)) return [];
        if (toMinutes(raw.end as string) <= toMinutes(raw.start as string)) return [];
        return [{ id: makeId(), title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 40) : 'Busy', date: raw.date, start: raw.start as string, end: raw.end as string }];
      })
    : [];

  const exams: ExamEvent[] = Array.isArray(root.exams)
    ? root.exams.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const raw = item as Record<string, unknown>;
        if (!validDate(raw.date)) return [];
        const subjectName = typeof raw.subject === 'string' ? raw.subject : '';
        const subject = subjectName ? matchSubject(state, subjectName.toLowerCase()) : undefined;
        const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 60) : subject ? `${subject.name} exam` : 'Exam';
        return [{ id: makeId(), subjectId: subject?.id ?? '', title, date: raw.date }];
      })
    : [];

  const planDays: string[] = Array.isArray(root.planDays) ? root.planDays.filter(validDate).slice(0, 7) : [];
  const reply = typeof root.reply === 'string' && root.reply.trim() ? root.reply.trim().slice(0, 240) : undefined;

  if (!busy.length && !exams.length && !planDays.length) return null;
  return { busy, exams, planDays, ...(reply ? { reply } : {}), source: 'model' };
}

function mergeRequests(model: PlannerRequest, rules: PlannerRequest): PlannerRequest {
  const busy = model.busy.length ? model.busy : rules.busy;
  const exams = model.exams.length ? model.exams : rules.exams;
  let planDays = model.planDays.length ? model.planDays : rules.planDays;
  if (!planDays.length && (busy.length || exams.length)) planDays = rules.planDays;
  return { busy, exams, planDays, ...(model.reply ? { reply: model.reply } : {}), source: 'model' };
}

/** Understand a free-text planner request (offline rules, refined by the local Gemma model when loaded) and apply it. */
export async function requestPlannerPlan(rawText: string, state: AppState, now = new Date()): Promise<ApplyResult & { source: 'model' | 'rules' }> {
  const rules = parsePlannerRequest(rawText, state, now);
  let request = rules;
  try {
    const status = await getGemmaStatus();
    if (status.available && status.loaded) {
      const output = await askLocalGemma(buildPlannerPrompt(rawText, state, now), plannerSystemInstruction, 500);
      const model = parseModelPlannerJson(output, state, now);
      if (model) request = mergeRequests(model, rules);
    }
  } catch {
    // Model unavailable or returned unusable output — the built-in planner still runs fully offline.
  }
  const applied = applyPlannerRequest(state, request, now);
  return { ...applied, source: request.source };
}

/** Rebuild the next 7 days around the current busy blocks and exams, keeping completed/manual work. */
export function rebuildWeek(state: AppState, now = new Date()): ApplyResult {
  const days: string[] = [];
  for (let i = 0; i < 7; i += 1) days.push(localDateKey(addDays(now, i)));
  return applyPlannerRequest(state, { busy: [], exams: [], planDays: days, source: 'rules' }, now);
}

export function nextUpTask(state: AppState, now = new Date()): PlannedTask | undefined {
  const today = localDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return state.tasks
    .filter((task) => task.date >= today && !task.completed)
    .sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`))
    .find((task) => task.date > today || toMinutes(task.start) + task.durationMinutes >= nowMinutes) ?? undefined;
}

export function dayLabel(dateKey: string, now = new Date()): string {
  const today = localDateKey(now);
  if (dateKey === today) return 'Today';
  if (dateKey === localDateKey(addDays(now, 1))) return 'Tomorrow';
  return new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }).format(parseDateKey(dateKey));
}
