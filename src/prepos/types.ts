export type Language = 'English' | 'বাংলা' | 'Mixed';
export type Page = 'dashboard' | 'planner' | 'learn' | 'practice' | 'progress' | 'workspace' | 'settings';
export type ChapterStatus = 'not-started' | 'learning' | 'completed' | 'revision-due';
export type QuestionKind = 'mcq' | 'vsa' | 'sa' | 'la';
export type QuizMode = 'practice' | 'mock';
export type RevisionRating = 'again' | 'hard' | 'good' | 'easy';

export interface Chapter {
  id: string;
  title: string;
  status: ChapterStatus;
  confidence: number; // 1..5, changed only from explicit student feedback or checked practice
  estimatedMinutes: number;
  lastStudiedAt?: string;
  revisionDueAt?: string;
  attempts?: number;
  correctAnswers?: number;
  totalAnswers?: number;
}

export interface Subject {
  id: string;
  name: string;
  color: string;
  confidence: number; // 1..5
  priority: number; // 1..5
  weeklyTargetMinutes: number;
  chapters: Chapter[];
}

export interface StudyWindow {
  id: string;
  start: string;
  end: string;
  label: string;
  days: number[]; // 0 Sunday .. 6 Saturday
}

export interface StudentProfile {
  studentName: string;
  board: string;
  className: string;
  examDate: string;
  language: Language;
  focusMinutes: number;
  breakMinutes: number;
  studyWindows: StudyWindow[];
  reminderEnabled?: boolean;
  reminderTime?: string;
  schoolHours?: string;
}

export interface PlannedTask {
  id: string;
  date: string;
  subjectId: string;
  chapterId?: string;
  title: string;
  start: string;
  end: string;
  durationMinutes: number;
  kind: 'learn' | 'practice' | 'revision' | 'mock';
  completed: boolean;
  source?: 'planner' | 'manual' | 'revision' | 'mock' | 'ai';
  autoQuiz?: boolean;
  note?: string;
}

export interface BusyBlock {
  id: string;
  title: string;
  date: string | null; // YYYY-MM-DD for a one-off; null for a weekly pattern
  weekdays?: number[]; // 0 Sunday .. 6 Saturday, used when date is null
  start: string;
  end: string;
}

export interface ExamEvent {
  id: string;
  subjectId: string; // '' means any subject / general exam
  title: string;
  date: string; // YYYY-MM-DD
}

export interface StudyLog {
  id: string;
  date: string;
  subjectId: string;
  chapterId?: string;
  minutes: number;
  correct?: number;
  total?: number;
  source?: 'focus' | 'practice' | 'mock' | 'legacy-planx';
}

export interface RevisionEvent {
  id: string;
  chapterId: string;
  subjectId: string;
  date: string;
  rating: RevisionRating;
  nextReviewAt: string;
  correct?: number;
  total?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  source?: 'textbook' | 'general';
}

export interface QuizQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  options: string[];
  correctIndex?: number;
  modelAnswer?: string;
  keyPoints?: string[];
  marks: number;
  explanation: string;
  topic?: string;
}

export interface QuizSet {
  id: string;
  title: string;
  subjectId: string;
  chapterTitle: string;
  questions: QuizQuestion[];
  createdAt: string;
  source: 'sample' | 'local-ai' | 'manual' | 'imported-pro';
  mode?: QuizMode;
  durationMinutes?: number;
}

export interface QuizDraft {
  quizId: string;
  currentIndex: number;
  answers: Record<string, string>;
  startedAt: string;
  deadlineMs?: number;
  updatedAt: string;
}

export interface WrittenAnswerReview {
  questionId: string;
  question: string;
  answer: string;
  awardedMarks: number;
  maxMarks: number;
  feedback: string;
  missingKeyPoints: string[];
  status: 'evaluated' | 'pending-review' | 'unanswered';
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  title: string;
  subjectId: string;
  startedAt: string;
  submittedAt: string;
  answers: Record<string, string>;
  objectiveCorrect: number;
  objectiveTotal: number;
  writtenPending: number;
  totalMarks: number;
  awardedMarks: number;
  mode: QuizMode;
  writtenReviews?: WrittenAnswerReview[];
}

export interface ProNote {
  id: string;
  title: string;
  originalText: string;
  summary: string;
  date: string;
  folder?: string;
  origin?: string;
}

export interface ProFlashcard {
  id: string;
  question: string;
  answer: string;
  mastery?: 'unseen' | 'learning' | 'mastered';
}

export interface ProFlashcardSet {
  id: string;
  title: string;
  cards: ProFlashcard[];
  updatedAt?: string;
}

export interface ProLibrary {
  notes: ProNote[];
  flashcardSets: ProFlashcardSet[];
  quizSets: Array<{ id: string; title: string; questionCount: number; source: 'imported-pro' }>;
  importedAt?: string;
}

export interface LegacyImportSummary {
  planXImportedAt?: string;
  proImportedAt?: string;
  tasksImported?: number;
  sessionsImported?: number;
  notesImported?: number;
  flashcardSetsImported?: number;
  quizzesImported?: number;
}

export interface AppState {
  profile: StudentProfile;
  subjects: Subject[];
  tasks: PlannedTask[];
  logs: StudyLog[];
  revisionEvents: RevisionEvent[];
  chat: ChatMessage[];
  quizzes: QuizSet[];
  attempts: QuizAttempt[];
  proLibrary: ProLibrary;
  legacyImport: LegacyImportSummary;
  legacyRoutineChecks?: Record<string, Record<string, boolean>>;
  legacyExamChecklist?: Record<string, boolean>;
  activeQuizId?: string;
  activeQuizDraft?: QuizDraft;
  onboardingComplete: boolean;
  busyBlocks: BusyBlock[];
  examEvents: ExamEvent[];
}