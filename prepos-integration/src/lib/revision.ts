import type { AppState, Chapter, RevisionEvent, RevisionRating, Subject } from '../types';

const DAY_MS = 86_400_000;
const INTERVALS: Record<RevisionRating, number> = {
  again: 1,
  hard: 2,
  good: 7,
  easy: 14,
};

export function addDaysISO(from: Date, days: number): string {
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days, 12, 0, 0);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}

export function computeNextReviewDate(rating: RevisionRating, previousDueAt?: string, now = new Date()): string {
  // A deterministic interval; no LLM decides when a chapter must be reviewed.
  let days = INTERVALS[rating];
  if (rating === 'good' && previousDueAt) {
    const previous = new Date(`${previousDueAt}T12:00:00`);
    if (!Number.isNaN(previous.getTime()) && previous.getTime() > now.getTime()) days = 10;
  }
  return addDaysISO(now, days);
}

export function getDueRevisions(subjects: Subject[], now = new Date()): Array<{ subject: Subject; chapter: Chapter; dueDays: number }> {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const result: Array<{ subject: Subject; chapter: Chapter; dueDays: number }> = [];
  for (const subject of subjects) {
    for (const chapter of subject.chapters) {
      if (chapter.status === 'completed' && !chapter.revisionDueAt) continue;
      const hasDueDate = Boolean(chapter.revisionDueAt && new Date(`${chapter.revisionDueAt}T00:00:00`) <= today);
      const legacyDueWithoutDate = chapter.status === 'revision-due' && !chapter.revisionDueAt;
      if (hasDueDate || legacyDueWithoutDate) {
        const due = chapter.revisionDueAt ? new Date(`${chapter.revisionDueAt}T00:00:00`) : today;
        const dueDays = Math.floor((today.getTime() - due.getTime()) / DAY_MS);
        result.push({ subject, chapter, dueDays: Math.max(0, dueDays) });
      }
    }
  }
  return result.sort((a, b) => b.dueDays - a.dueDays || a.chapter.confidence - b.chapter.confidence);
}

export function applyRevisionResult(state: AppState, subjectId: string, chapterId: string, rating: RevisionRating, metrics?: { correct: number; total: number }, now = new Date()): AppState {
  const subject = state.subjects.find((item) => item.id === subjectId);
  const chapter = subject?.chapters.find((item) => item.id === chapterId);
  if (!subject || !chapter) return state;
  const nextReviewAt = computeNextReviewDate(rating, chapter.revisionDueAt, now);
  const confidenceDelta = rating === 'again' ? -1 : rating === 'hard' ? 0 : rating === 'good' ? 1 : 1;
  const nextConfidence = Math.max(1, Math.min(5, chapter.confidence + confidenceDelta));
  const updatedSubjects = state.subjects.map((item) => item.id !== subjectId ? item : {
    ...item,
    chapters: item.chapters.map((entry) => entry.id !== chapterId ? entry : {
      ...entry,
      confidence: nextConfidence,
      status: rating === 'again'
        ? 'revision-due' as const
        : entry.status === 'completed'
          ? 'completed' as const
          : 'learning' as const,
      lastStudiedAt: now.toISOString(),
      revisionDueAt: nextReviewAt,
      attempts: (entry.attempts ?? 0) + 1,
      correctAnswers: (entry.correctAnswers ?? 0) + (metrics?.correct ?? 0),
      totalAnswers: (entry.totalAnswers ?? 0) + (metrics?.total ?? 0),
    }),
  });
  const event: RevisionEvent = {
    id: `rev-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    chapterId, subjectId, date: now.toISOString(), rating, nextReviewAt,
    ...(metrics ? { correct: metrics.correct, total: metrics.total } : {}),
  };
  return { ...state, subjects: updatedSubjects, revisionEvents: [event, ...state.revisionEvents].slice(0, 500) };
}

export function applyPracticePerformance(state: AppState, subjectId: string, chapterId: string, correct: number, total: number, now = new Date()): AppState {
  if (total <= 0) return state;
  const rate = Math.max(0, Math.min(1, correct / total));
  const rating: RevisionRating = rate < 0.45 ? 'again' : rate < 0.65 ? 'hard' : rate < 0.85 ? 'good' : 'easy';
  return applyRevisionResult(state, subjectId, chapterId, rating, { correct, total }, now);
}