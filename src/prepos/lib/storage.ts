import { initialState } from '../data/defaults';
import type { AppState, PlannedTask, ProFlashcardSet, ProNote, QuizQuestion, QuizSet, StudyLog } from '../types';

const DB_NAME = 'PrepOSDB';
const DB_VERSION = 1;
const STORE_NAME = 'appState';
const RECORD_ID = 'main';

function cloneInitial(): AppState { return structuredClone(initialState); }
function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function validDate(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : new Date().toISOString().slice(0, 10);
}
function toHHMM(value: unknown): string {
  if (typeof value === 'string' && /^\d{2}:\d{2}$/.test(value)) return value;
  if (typeof value === 'string' && /^\d{1,2}:\d{2}\s?(AM|PM)$/i.test(value)) {
    const match = value.match(/^(\d{1,2}):(\d{2})\s?(AM|PM)$/i)!;
    let hours = Number(match[1]) % 12; if (match[3].toUpperCase() === 'PM') hours += 12;
    return `${String(hours).padStart(2, '0')}:${match[2]}`;
  }
  return '18:00';
}
function plusMinutes(time: string, duration: number): string {
  const [h, m] = time.split(':').map(Number); const total = Math.min(1439, h * 60 + m + Math.max(1, duration));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
function matchSubjectId(subjects: AppState['subjects'], value: unknown): string {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return subjects.find((subject) => subject.name.trim().toLowerCase() === text || subject.id === text)?.id ?? subjects[0]?.id ?? 'other';
}

function normalizeProNote(raw: unknown, index: number): ProNote | null {
  const item = asRecord(raw); if (!item) return null;
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  const summary = typeof item.summary === 'string' ? item.summary : '';
  const originalText = typeof item.originalText === 'string' ? item.originalText : '';
  if (!title && !summary && !originalText) return null;
  return { id: typeof item.id === 'string' ? item.id : `pro-note-${index}`, title: title || 'Imported note', originalText, summary, date: typeof item.date === 'string' ? item.date : new Date().toISOString(), folder: typeof item.folder === 'string' ? item.folder : 'Imported from Pro', origin: typeof item.origin === 'string' ? item.origin : 'imported-pro' };
}
function normalizeProFlashcards(raw: unknown, index: number): ProFlashcardSet | null {
  const item = asRecord(raw); if (!item || !Array.isArray(item.cards)) return null;
  const cards = item.cards.map((card, cardIndex) => {
    const c = asRecord(card); if (!c) return null;
    const question = typeof c.question === 'string' ? c.question : '';
    const answer = typeof c.answer === 'string' ? c.answer : '';
    if (!question || !answer) return null;
    const mastery = c.mastery === 'learning' || c.mastery === 'mastered' ? c.mastery : 'unseen';
    return { id: typeof c.id === 'string' ? c.id : `pro-card-${index}-${cardIndex}`, question, answer, mastery } as const;
  }).filter((card): card is NonNullable<typeof card> => card !== null);
  if (!cards.length) return null;
  return { id: typeof item.id === 'string' ? item.id : `pro-flashcards-${index}`, title: typeof item.title === 'string' ? item.title : 'Imported flashcards', cards, updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString() };
}
function convertProQuiz(raw: unknown, index: number, subjects: AppState['subjects']): QuizSet | null {
  const item = asRecord(raw); if (!item || !Array.isArray(item.questions)) return null;
  const questions: QuizQuestion[] = item.questions.map((entry, qIndex) => {
    const q = asRecord(entry); if (!q) return null;
    const prompt = typeof q.question === 'string' ? q.question : typeof q.prompt === 'string' ? q.prompt : '';
    if (!prompt.trim()) return null;
    const options = Array.isArray(q.options) ? q.options.filter((v): v is string => typeof v === 'string') : [];
    const rawAnswer = typeof q.correctAnswer === 'string' ? q.correctAnswer : '';
    let correctIndex: number | undefined = options.findIndex((value) => value === rawAnswer);
    if (correctIndex < 0) {
      const letter = rawAnswer.trim().match(/^([A-D])(?:[.)])?$/i)?.[1]?.toUpperCase();
      correctIndex = letter ? letter.charCodeAt(0) - 65 : undefined;
    }
    const kind = q.kind === 'vsa' || q.kind === 'sa' || q.kind === 'la' ? q.kind : options.length ? 'mcq' : 'sa';
    return { id: typeof q.id === 'string' ? q.id : `pro-q-${index}-${qIndex}`, kind, prompt, options, ...(correctIndex !== undefined && correctIndex >= 0 ? { correctIndex } : {}), ...(typeof q.modelAnswer === 'string' ? { modelAnswer: q.modelAnswer } : kind !== 'mcq' && rawAnswer ? { modelAnswer: rawAnswer } : {}), keyPoints: Array.isArray(q.keyPoints) ? q.keyPoints.filter((v): v is string => typeof v === 'string') : [], marks: typeof q.marks === 'number' ? q.marks : kind === 'mcq' || kind === 'vsa' ? 1 : kind === 'sa' ? 2 : 5, explanation: typeof q.explanation === 'string' ? q.explanation : '', topic: typeof q.topic === 'string' ? q.topic : undefined } as QuizQuestion;
  }).filter((q): q is QuizQuestion => q !== null && (q.kind !== 'mcq' || q.correctIndex !== undefined));
  if (!questions.length) return null;
  return { id: typeof item.id === 'string' ? item.id : `pro-quiz-${index}`, title: typeof item.title === 'string' ? item.title : 'Imported Pro quiz', subjectId: matchSubjectId(subjects, Array.isArray(item.subjects) ? item.subjects[0] : undefined), chapterTitle: 'Imported from Pro', questions, createdAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(), source: 'imported-pro', mode: item.examMode === 'mixed' || item.examMode === 'written' ? 'mock' : 'practice', durationMinutes: typeof item.durationMinutes === 'number' ? item.durationMinutes : undefined };
}

function mergePlanXState(base: AppState, rawValue: unknown): AppState {
  const raw = asRecord(rawValue); if (!raw) return base;
  const tasksRaw = Array.isArray(raw.tasks) ? raw.tasks : [];
  const tasks: PlannedTask[] = tasksRaw.map((entry, index) => {
    const item = asRecord(entry); if (!item || typeof item.title !== 'string') return null;
    const start = toHHMM(item.time); const duration = Math.max(15, Math.min(180, Number(item.duration) || 25));
    return { id: `planx-${String(item.id ?? index)}`, date: validDate(item.date), subjectId: matchSubjectId(base.subjects, item.subject), title: item.title, start, end: plusMinutes(start, duration), durationMinutes: duration, kind: item.done ? 'practice' : 'learn', completed: Boolean(item.done), source: 'manual' } as PlannedTask;
  }).filter((task): task is PlannedTask => task !== null);
  const sessionsRaw = Array.isArray(raw.sessions) ? raw.sessions : [];
  const logs: StudyLog[] = sessionsRaw.map((entry, index) => {
    const item = asRecord(entry); if (!item) return null;
    return { id: `planx-session-${index}-${String(item.date ?? '')}`, date: validDate(item.date), subjectId: matchSubjectId(base.subjects, item.subject), minutes: Math.max(0, Number(item.minutes) || 0), source: 'legacy-planx' } as StudyLog;
  }).filter((log): log is StudyLog => log !== null && log.minutes > 0);
  const reminderTime = typeof raw.reminderTime === 'string' ? raw.reminderTime : base.profile.reminderTime;
  return {
    ...base,
    tasks: [...base.tasks, ...tasks],
    logs: [...base.logs, ...logs],
    profile: { ...base.profile, reminderTime, reminderEnabled: raw.motivationalNotificationsEnabled === true },
    legacyRoutineChecks: asRecord(raw.routineChecks) as Record<string, Record<string, boolean>> | undefined,
    legacyExamChecklist: asRecord(raw.examChecklist) as Record<string, boolean> | undefined,
    legacyImport: { ...base.legacyImport, planXImportedAt: new Date().toISOString(), tasksImported: tasks.length, sessionsImported: logs.length },
  };
}

function mergeProState(base: AppState, value: unknown): AppState {
  const root = asRecord(value); if (!root) return base;
  const state = asRecord(root.state) ?? root;
  const notes = Array.isArray(state.notes) ? state.notes.map(normalizeProNote).filter((item): item is ProNote => item !== null) : [];
  const flashcardSets = Array.isArray(state.flashcardSets) ? state.flashcardSets.map(normalizeProFlashcards).filter((item): item is ProFlashcardSet => item !== null) : [];
  const quizSets = Array.isArray(state.quizSets) ? state.quizSets.map((item, index) => convertProQuiz(item, index, base.subjects)).filter((item): item is QuizSet => item !== null) : [];
  return {
    ...base,
    proLibrary: { notes, flashcardSets, quizSets: quizSets.map((quiz) => ({ id: quiz.id, title: quiz.title, questionCount: quiz.questions.length, source: 'imported-pro' as const })), importedAt: new Date().toISOString() },
    quizzes: [...base.quizzes, ...quizSets],
    legacyImport: { ...base.legacyImport, proImportedAt: new Date().toISOString(), notesImported: notes.length, flashcardSetsImported: flashcardSets.length, quizzesImported: quizSets.length },
  };
}

async function readPlanXIndexedDB(): Promise<unknown> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: unknown) => { if (!settled) { settled = true; resolve(value); } };
    try {
      const request = indexedDB.open('madhyamik-focus-db');
      request.onerror = () => finish(null);
      request.onupgradeneeded = () => { try { request.transaction?.abort(); } catch { /* no-op */ } finish(null); };
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('stateStore')) { db.close(); finish(null); return; }
        const tx = db.transaction('stateStore', 'readonly');
        const get = tx.objectStore('stateStore').get('appState');
        get.onsuccess = () => { const record = asRecord(get.result); finish(record?.state ?? record?.data ?? null); db.close(); };
        get.onerror = () => { db.close(); finish(null); };
      };
    } catch { finish(null); }
  });
}

async function readLegacyLocalStorage(): Promise<{ planX: unknown; pro: unknown }> {
  if (typeof localStorage === 'undefined') return { planX: null, pro: null };
  let planX: unknown = null; let pro: unknown = null;
  try { const raw = localStorage.getItem('madhyamik-focus-v1'); if (raw) planX = JSON.parse(raw); } catch { /* invalid old backup is ignored, never deleted */ }
  try { const raw = localStorage.getItem('ai-summary-storage'); if (raw) pro = JSON.parse(raw); } catch { /* old Pro data remains untouched */ }
  return { planX, pro };
}

const FALLBACK_KEY = 'prepos-state-fallback';

interface StoredEnvelope {
  id?: string;
  version?: number;
  data: AppState;
  updatedAt?: string;
  updatedAtMs: number;
}

function parseTimestampMs(value: unknown): number {
  if (typeof value !== 'string' || !value.trim()) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isValidAppState(value: unknown): value is AppState {
  const rec = asRecord(value);
  if (!rec) return false;
  return Boolean(asRecord(rec.profile) && Array.isArray(rec.subjects));
}

function hydrateAppState(raw: AppState): AppState {
  const defaults = cloneInitial();
  return {
    ...defaults,
    ...raw,
    profile: { ...defaults.profile, ...raw.profile },
    subjects: Array.isArray(raw.subjects) ? raw.subjects : defaults.subjects,
    tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    logs: Array.isArray(raw.logs) ? raw.logs : [],
    revisionEvents: Array.isArray(raw.revisionEvents) ? raw.revisionEvents : [],
    quizzes: Array.isArray(raw.quizzes) ? raw.quizzes : [],
    attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
    chat: Array.isArray(raw.chat) ? raw.chat : [],
    proLibrary: asRecord(raw.proLibrary)
      ? {
          notes: Array.isArray(raw.proLibrary.notes) ? raw.proLibrary.notes : [],
          flashcardSets: Array.isArray(raw.proLibrary.flashcardSets) ? raw.proLibrary.flashcardSets : [],
          quizSets: Array.isArray(raw.proLibrary.quizSets) ? raw.proLibrary.quizSets : [],
          ...(raw.proLibrary.importedAt ? { importedAt: raw.proLibrary.importedAt } : {}),
        }
      : defaults.proLibrary,
    legacyImport: asRecord(raw.legacyImport) ? raw.legacyImport : {},
    busyBlocks: Array.isArray(raw.busyBlocks) ? raw.busyBlocks : [],
    examEvents: Array.isArray(raw.examEvents) ? raw.examEvents : [],
  };
}

function readFallbackState(): StoredEnvelope | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const rawText = localStorage.getItem(FALLBACK_KEY);
    if (!rawText) return null;
    const parsed: unknown = JSON.parse(rawText);
    const root = asRecord(parsed);
    if (!root) return null;

    // Support both timestamped envelope ({ version, updatedAt, data }) and legacy raw AppState.
    if (isValidAppState(root.data)) {
      const updatedAt = typeof root.updatedAt === 'string' ? root.updatedAt : undefined;
      return {
        data: hydrateAppState(root.data),
        updatedAt,
        updatedAtMs: parseTimestampMs(updatedAt),
      };
    }

    if (isValidAppState(root)) {
      const updatedAt = typeof root.updatedAt === 'string' ? root.updatedAt : undefined;
      return {
        data: hydrateAppState(root),
        updatedAt,
        updatedAtMs: parseTimestampMs(updatedAt),
      };
    }

    return null;
  } catch {
    // Keep invalid data untouched rather than silently discarding user data.
    return null;
  }
}

function writeFallbackState(data: AppState, updatedAt: string): void {
  if (typeof localStorage === 'undefined') {
    throw new Error('Device storage is unavailable. Export a backup before continuing.');
  }
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify({ version: 2, updatedAt, data }));
  } catch {
    throw new Error('Device storage is unavailable. Export a backup before continuing.');
  }
}

function clearFallbackIfNotNewer(savedUpdatedAtMs: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const existing = readFallbackState();
    if (!existing) return;
    if (existing.updatedAtMs <= savedUpdatedAtMs) {
      localStorage.removeItem(FALLBACK_KEY);
    }
  } catch {
    // Ignore storage cleanup errors after a successful IndexedDB save.
  }
}

async function readIndexedDbState(): Promise<{ available: boolean; record: StoredEnvelope | null }> {
  if (typeof indexedDB === 'undefined') return { available: false, record: null };
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const raw = await new Promise<unknown>((resolve, reject) => {
      const request = db!.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(RECORD_ID);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rec = asRecord(raw);
    if (rec && isValidAppState(rec.data)) {
      const updatedAt = typeof rec.updatedAt === 'string' ? rec.updatedAt : undefined;
      return {
        available: true,
        record: {
          data: hydrateAppState(rec.data),
          updatedAt,
          updatedAtMs: parseTimestampMs(updatedAt),
        },
      };
    }
    return { available: true, record: null };
  } catch {
    return { available: false, record: null };
  } finally {
    try { db?.close(); } catch { /* no-op */ }
  }
}

async function writeIndexedDbState(data: AppState, updatedAt: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ id: RECORD_ID, data, updatedAt });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save PrepOS data.'));
      tx.onabort = () => reject(tx.error ?? new Error('PrepOS save was cancelled.'));
    });
  } finally {
    try { db.close(); } catch { /* no-op */ }
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open PrepOS local database.'));
  });
}

export async function loadAppState(legacyPlanXState?: unknown): Promise<AppState> {
  const [{ available: idbAvailable, record: idbRecord }, fallbackRecord] = await Promise.all([
    readIndexedDbState(),
    Promise.resolve(readFallbackState()),
  ]);

  if (idbRecord && fallbackRecord) {
    // Compare timestamps so an older snapshot never overwrites a newer one.
    if (fallbackRecord.updatedAtMs > idbRecord.updatedAtMs) {
      if (idbAvailable) {
        const syncTimestamp = fallbackRecord.updatedAt ?? new Date(fallbackRecord.updatedAtMs || Date.now()).toISOString();
        try {
          await writeIndexedDbState(fallbackRecord.data, syncTimestamp);
          clearFallbackIfNotNewer(parseTimestampMs(syncTimestamp));
        } catch {
          // Keep fallback intact if IndexedDB sync fails.
        }
      }
      return fallbackRecord.data;
    }
    // IndexedDB is equally new or newer — remove the stale fallback copy.
    clearFallbackIfNotNewer(idbRecord.updatedAtMs || Date.now());
    return idbRecord.data;
  }

  if (fallbackRecord) {
    if (idbAvailable) {
      const syncTimestamp = fallbackRecord.updatedAt ?? new Date().toISOString();
      try {
        await writeIndexedDbState(fallbackRecord.data, syncTimestamp);
        clearFallbackIfNotNewer(parseTimestampMs(syncTimestamp));
      } catch {
        // Keep fallback intact until IndexedDB accepts writes again.
      }
    }
    return fallbackRecord.data;
  }

  if (idbRecord) {
    return idbRecord.data;
  }

  let migrated = cloneInitial();
  const local = await readLegacyLocalStorage();
  const planX = legacyPlanXState ?? await readPlanXIndexedDB() ?? local.planX;
  if (planX) migrated = mergePlanXState(migrated, asRecord(planX)?.data ?? planX);
  if (local.pro) migrated = mergeProState(migrated, local.pro);
  await saveAppState(migrated).catch(() => undefined);
  return migrated;
}

export async function saveAppState(data: AppState): Promise<void> {
  const updatedAt = new Date().toISOString();
  const updatedAtMs = parseTimestampMs(updatedAt);

  if (typeof indexedDB === 'undefined') {
    writeFallbackState(data, updatedAt);
    return;
  }

  try {
    await writeIndexedDbState(data, updatedAt);
    clearFallbackIfNotNewer(updatedAtMs);
  } catch {
    // IndexedDB write failed — preserve the latest state in LocalStorage fallback.
    writeFallbackState(data, updatedAt);
  }
}

export async function exportBackup(data: AppState): Promise<void> {
  const blob = new Blob([JSON.stringify({ app: 'PrepOS', version: 2, exportedAt: new Date().toISOString(), data }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url;
  anchor.download = `prepos-backup-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
  URL.revokeObjectURL(url);
}

export async function importBackup(file: File): Promise<AppState> {
  const parsed: unknown = JSON.parse(await file.text());
  const root = asRecord(parsed); if (!root) throw new Error('This file is not a valid JSON backup.');
  if (isValidAppState(root.data)) {
    const data = hydrateAppState(root.data);
    await saveAppState(data); return data;
  }
  let data = cloneInitial();
  const looksLikePro = 'state' in root || 'notes' in root || 'flashcardSets' in root || 'quizSets' in root;
  if (looksLikePro) data = mergeProState(data, root);
  else if ('tasks' in root || 'sessions' in root || 'routineChecks' in root) data = mergePlanXState(data, root.data ?? root.state ?? root);
  else throw new Error('Unsupported backup. Use a PrepOS backup, a Plan-X state export, or a Pro Zustand storage export.');
  await saveAppState(data); return data;
}