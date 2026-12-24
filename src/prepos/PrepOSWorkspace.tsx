import './styles.css';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import {
  ArrowDownToLine, ArrowRight, Atom, BarChart3, BookOpen, BookMarked, BrainCircuit, CalendarDays,
  Check, CheckCircle2, ChevronRight, Clock3, CloudOff, FileText, Flame, GraduationCap, Home, Languages,
  Layers, Library, ListChecks, Menu, MessageCircle, NotebookPen, Plus, RefreshCw, Send, Settings, ShieldCheck, Sparkles,
  Target, Timer, Trash2, Upload, X,
} from 'lucide-react';
import type { AppState, ChatMessage, Page, PlannedTask, QuizQuestion, QuizSet, Subject, ProNote, ProFlashcardSet } from './types';
import { loadAppState, saveAppState, exportBackup, importBackup } from './lib/storage';
import { daysUntil, generateDailyPlan, generateWeeklyPlan, minutesAvailableToday, todayKey, getAdaptiveStudyInsights, getStudyStreak } from './lib/planner';
import { askLocalGemma, getGemmaStatus, tutorSystemInstruction, importLocalGemmaModel, loadLocalGemmaModel, unloadLocalGemmaModel, type GemmaStatus } from './lib/ai';
import { generateQuestionSet, gradeObjectiveAnswers, evaluateWrittenAnswer } from './lib/practice';
import { applyPracticePerformance, applyRevisionResult, getDueRevisions } from './lib/revision';
import { requestPrepOSReminderPermissions, syncPrepOSTaskReminders, setPrepOSDailyReminder } from './lib/reminders';

const navItems: { id: Page; label: string; short: string; icon: typeof Home }[] = [
  { id: 'dashboard', label: 'Dashboard', short: 'Home', icon: Home },
  { id: 'planner', label: 'Study Plan', short: 'Plan', icon: CalendarDays },
  { id: 'learn', label: 'AI Tutor', short: 'Tutor', icon: BrainCircuit },
  { id: 'practice', label: 'Practice', short: 'Practice', icon: ListChecks },
  { id: 'progress', label: 'Progress & Revision', short: 'Progress', icon: BarChart3 },
  { id: 'workspace', label: 'PRO Workspace', short: 'PRO Tools', icon: Library },
];

const demoQuestions: QuizQuestion[] = [
  { id: 'demo-1', kind: 'mcq', marks: 1, prompt: 'Which of the following is the value of sin 30°?', options: ['0', '1/2', '√3/2', '1'], correctIndex: 1, explanation: 'In standard trigonometric values, sin 30° = 1/2.' },
  { id: 'demo-2', kind: 'mcq', marks: 1, prompt: 'What is the degree of the polynomial 5x³ + 2x − 7?', options: ['1', '2', '3', '5'], correctIndex: 2, explanation: 'The highest exponent of x is 3, so the degree is 3.' },
  { id: 'demo-3', kind: 'mcq', marks: 1, prompt: 'If the sum of two angles of a triangle is 90°, the third angle is…', options: ['30°', '60°', '90°', '180°'], correctIndex: 2, explanation: 'The sum of the interior angles of a triangle is 180°.' },
];

const todayLabel = () => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
};
const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const getSubject = (subjects: Subject[], id: string) => subjects.find((subject) => subject.id === id);
const formatMinutes = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60 ? `${minutes % 60}m` : ''}`.trim() : `${minutes}m`;

export interface PrepOSWorkspaceProps { legacyState?: unknown; onExitToMadhyamikFocus?: () => void }

export default function PrepOSWorkspace({ legacyState, onExitToMadhyamikFocus }: PrepOSWorkspaceProps = {}) {
  const [state, setState] = useState<AppState | null>(null);
  const legacyStateRef = useRef(legacyState);
  const [page, setPage] = useState<Page>('dashboard');
  const [modelStatus, setModelStatus] = useState<GemmaStatus>({ available: false, loaded: false, message: 'Checking local model…' });
  const [toast, setToast] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quiz, setQuiz] = useState<{ set: QuizSet; index: number; answers: string[]; startedAt: string; deadlineMs?: number } | null>(null);
  const quizSubmitLockRef = useRef(false);
  const quizDraftRestoreCheckedRef = useRef(false);
  const [questionCount, setQuestionCount] = useState(20);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [questionSourceText, setQuestionSourceText] = useState('');
  const [tutorSourceText, setTutorSourceText] = useState('');
  const [practiceMode, setPracticeMode] = useState<'practice' | 'mock'>('practice');
  const [clockNow, setClockNow] = useState(Date.now());
  const [dayTick, setDayTick] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [tutorInput, setTutorInput] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    void loadAppState(legacyStateRef.current).then((loaded) => {
      if (!cancelled) { setState(loaded); setIsReady(true); }
    });
    void getGemmaStatus().then((status) => { if (!cancelled) setModelStatus(status); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (state && isReady) void saveAppState(state).catch(() => setToast('Could not save local data. Check device storage.'));
  }, [state, isReady]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [state?.chat, page]);

  const prevReminderEnabledRef = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (!state || !isReady) return;
    const enabled = state.profile.reminderEnabled === true;
    const prev = prevReminderEnabledRef.current;
    prevReminderEnabledRef.current = enabled;
    // Do not overwrite existing Plan-X native alarms merely by opening PrepOS while PrepOS reminders are off.
    if (!enabled && prev !== true) return;
    void syncPrepOSTaskReminders(state.tasks, state.subjects);
    void setPrepOSDailyReminder(state.profile, enabled);
  }, [state?.tasks, state?.profile.reminderEnabled, state?.profile.reminderTime, state?.subjects, isReady]);

  useEffect(() => {
    if (!quiz?.deadlineMs) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [quiz?.set.id, quiz?.deadlineMs]);

  useEffect(() => {
    if (!quiz || !quiz.deadlineMs || quiz.deadlineMs > clockNow) return;
    void finishQuiz();
  }, [quiz?.set.id, quiz?.deadlineMs, clockNow]);

  // Refresh date-dependent labels (topbar date, today's plan) when the day rolls over.
  useEffect(() => {
    const now = new Date();
    const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 30);
    const timer = window.setTimeout(() => setDayTick((tick) => tick + 1), Math.max(1000, nextDay.getTime() - now.getTime()));
    return () => window.clearTimeout(timer);
  }, [dayTick]);

  useEffect(() => {
    // Restore a saved draft once after load. After the student closes the quiz
    // modal, keep it closed until they choose "Start / resume" again.
    if (!isReady || quizDraftRestoreCheckedRef.current || quiz) return;
    quizDraftRestoreCheckedRef.current = true;
    if (!state?.activeQuizDraft) return;
    const draft = state.activeQuizDraft;
    const savedSet = state.quizzes.find((item) => item.id === draft.quizId);
    if (!savedSet) return;
    const answers = savedSet.questions.map((question) => draft.answers[question.id] ?? '');
    setQuiz({ set: savedSet, index: Math.min(draft.currentIndex, savedSet.questions.length - 1), answers, startedAt: draft.startedAt, ...(draft.deadlineMs ? { deadlineMs: draft.deadlineMs } : {}) });
  }, [isReady, state?.activeQuizDraft, state?.quizzes, quiz]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const todayTasks = useMemo(() => state?.tasks.filter((task) => task.date === todayKey()).sort((a, b) => a.start.localeCompare(b.start)) ?? [], [state]);
  const completedToday = todayTasks.filter((task) => task.completed).length;
  const minutesPlanned = todayTasks.reduce((sum, task) => sum + task.durationMinutes, 0);
  const minutesCompleted = todayTasks.filter((task) => task.completed).reduce((sum, task) => sum + task.durationMinutes, 0);
  const totalChapters = state?.subjects.reduce((sum, subject) => sum + subject.chapters.length, 0) ?? 0;
  const completedChapters = state?.subjects.reduce((sum, subject) => sum + subject.chapters.filter((chapter) => chapter.status === 'completed').length, 0) ?? 0;

  const update = (updater: (current: AppState) => AppState) => setState((current) => current ? updater(current) : current);
  const flash = (message: string) => setToast(message);

  const createPlan = () => {
    if (!state) return;
    const today = todayKey();
    // Completed and manually-created blocks reserve their time. Generated blocks
    // must not overlap with either kind of protected session.
    const protectedTasks = state.tasks.filter((task) => task.date === today && (task.completed || task.source === 'manual'));
    const plannerState = { ...state, tasks: state.tasks.filter((task) => task.date !== today || task.completed || task.source === 'manual') };
    const generated = generateDailyPlan(plannerState, new Date(), { onlyFuture: true });
    const safeGenerated = generated.filter((task) => !protectedTasks.some((reserved) => task.start < reserved.end && task.end > reserved.start));
    update((current) => ({
      ...current,
      tasks: [
        ...current.tasks.filter((task) => task.date !== today || task.completed || task.source === 'manual'),
        ...safeGenerated,
      ],
    }));
    flash(safeGenerated.length ? `PrepOS created ${safeGenerated.length} adaptive study blocks. Completed and manual sessions were preserved.` : 'No free future study blocks fit today. Check your available study windows or move a conflicting manual task.');
  };

  const createWeeklyPlan = () => {
    if (!state) return;
    const today = todayKey();
    const keptTasks = state.tasks.filter((task) => task.date < today || task.completed || task.source === 'manual');
    const generated = generateWeeklyPlan(state, new Date());
    const safeGenerated = generated.filter((task) => !keptTasks.some((reserved) => reserved.date === task.date && task.start < reserved.end && task.end > reserved.start));
    update((current) => ({
      ...current,
      tasks: [...current.tasks.filter((task) => task.date < today || task.completed || task.source === 'manual'), ...safeGenerated],
    }));
    flash(safeGenerated.length ? `PrepOS prepared ${safeGenerated.length} study blocks across the next seven days.` : 'No free study blocks fit the next seven days. Check your study windows in Settings.');
  };

  const completeTask = (task: PlannedTask) => {
    update((current) => {
      const exists = current.logs.some((log) => log.id === `log-${task.id}`);
      return {
        ...current,
        tasks: current.tasks.map((item) => item.id === task.id ? { ...item, completed: !item.completed } : item),
        subjects: current.subjects.map((subject) => subject.id !== task.subjectId ? subject : {
          ...subject,
          chapters: subject.chapters.map((chapter) => chapter.id !== task.chapterId ? chapter : {
            ...chapter,
            ...(task.completed ? {} : { status: chapter.status === 'not-started' ? 'learning' as const : chapter.status, lastStudiedAt: new Date().toISOString() }),
          }),
        }),
        logs: task.completed
          ? current.logs.filter((log) => log.id !== `log-${task.id}`)
          : exists ? current.logs : [...current.logs, { id: `log-${task.id}`, date: task.date, subjectId: task.subjectId, chapterId: task.chapterId, minutes: task.durationMinutes }],
      };
    });
  };

  const addWindow = () => update((current) => ({ ...current, profile: { ...current.profile, studyWindows: [...current.profile.studyWindows, { id: makeId(), start: '17:00', end: '18:00', label: 'Extra study', days: [0, 1, 2, 3, 4, 5, 6] }] } }));
  const updateWindow = (id: string, field: 'start' | 'end' | 'label', value: string) => update((current) => ({ ...current, profile: { ...current.profile, studyWindows: current.profile.studyWindows.map((window) => window.id === id ? { ...window, [field]: value } : window) } }));
  const removeWindow = (id: string) => update((current) => ({ ...current, profile: { ...current.profile, studyWindows: current.profile.studyWindows.filter((window) => window.id !== id) } }));
  const toggleWindowDay = (id: string, day: number) => update((current) => ({ ...current, profile: { ...current.profile, studyWindows: current.profile.studyWindows.map((window) => window.id === id ? { ...window, days: window.days.includes(day) ? window.days.filter((item) => item !== day) : [...window.days, day].sort() } : window) } }));

  const sendTutorMessage = async (text = tutorInput) => {
    const clean = text.trim();
    if (!clean || !state) return;
    const userMessage: ChatMessage = { id: makeId(), role: 'user', text: clean, createdAt: new Date().toISOString() };
    update((current) => ({ ...current, chat: [...current.chat, userMessage] }));
    setTutorInput('');
    try {
      const context = `Student profile: ${state.profile.board}, ${state.profile.className}. Language preference: ${state.profile.language}.\nSubjects and chapters: ${state.subjects.map((subject) => `${subject.name}: ${subject.chapters.map((chapter) => chapter.title).join(', ')}`).join('; ')}\nSOURCE MATERIAL (use only when relevant; do not invent citations):\n${tutorSourceText.slice(0, 8000) || 'No textbook passage supplied; label the explanation as general knowledge.'}\nStudent request: ${clean}`;
      const answer = await askLocalGemma(context, tutorSystemInstruction);
      update((current) => ({ ...current, chat: [...current.chat, { id: makeId(), role: 'assistant', text: answer, createdAt: new Date().toISOString() }] }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Local AI is unavailable.';
      update((current) => ({ ...current, chat: [...current.chat, { id: makeId(), role: 'assistant', text: `**Local AI is not ready yet.**\n\n${message}\n\nYou can still use your saved study plan, syllabus and progress tracker offline.`, createdAt: new Date().toISOString() }] }));
    }
  };

  const startQuiz = (set: QuizSet) => {
    const savedDraft = state?.activeQuizDraft?.quizId === set.id ? state.activeQuizDraft : undefined;
    const startedAt = savedDraft?.startedAt ?? new Date().toISOString();
    const deadlineMs = savedDraft?.deadlineMs ?? (set.mode === 'mock' && set.durationMinutes ? Date.now() + set.durationMinutes * 60_000 : undefined);
    const answers = set.questions.map((question) => savedDraft?.answers[question.id] ?? '');
    const index = Math.min(savedDraft?.currentIndex ?? 0, Math.max(0, set.questions.length - 1));
    setQuiz({ set, index, answers, startedAt, ...(deadlineMs ? { deadlineMs } : {}) });
    update((current) => ({ ...current, activeQuizId: set.id, activeQuizDraft: savedDraft ?? { quizId: set.id, currentIndex: index, answers: Object.fromEntries(set.questions.map((question, i) => [question.id, answers[i] ?? ''])), startedAt, ...(deadlineMs ? { deadlineMs } : {}), updatedAt: new Date().toISOString() } }));
  };

  const saveQuizAnswer = (value: string) => {
    setQuiz((current) => {
      if (!current) return current;
      const nextAnswers = [...current.answers]; nextAnswers[current.index] = value;
      const answerMap = Object.fromEntries(current.set.questions.map((question, index) => [question.id, nextAnswers[index] ?? '']));
      update((saved) => ({ ...saved, activeQuizDraft: { quizId: current.set.id, currentIndex: current.index, answers: answerMap, startedAt: current.startedAt, ...(current.deadlineMs ? { deadlineMs: current.deadlineMs } : {}), updatedAt: new Date().toISOString() } }));
      return { ...current, answers: nextAnswers };
    });
  };

  const startDemoQuiz = () => {
    if (!state) return;
    const existing = state.quizzes.find((item) => item.source === 'sample' && item.title === 'Mathematics quick check');
    if (existing) { startQuiz(existing); return; }
    const subject = state.subjects.find((item) => item.id === 'math') ?? state.subjects[0];
    if (!subject) return;
    const set: QuizSet = { id: makeId(), title: 'Mathematics quick check', subjectId: subject.id, chapterTitle: 'General practice', questions: demoQuestions, createdAt: new Date().toISOString(), source: 'sample', mode: 'practice' };
    update((current) => ({ ...current, quizzes: [set, ...current.quizzes] }));
    startQuiz(set);
  };

  const deleteQuiz = (quizId: string) => {
    update((current) => ({
      ...current,
      quizzes: current.quizzes.filter((item) => item.id !== quizId),
      ...(current.activeQuizId === quizId ? { activeQuizId: undefined, activeQuizDraft: undefined } : {}),
    }));
    if (quiz?.set.id === quizId) setQuiz(null);
    flash('Question set removed from this device.');
  };

  const createAiQuiz = async () => {
    if (!state) return;
    const subject = state.subjects.find((item) => item.id === (selectedSubjectId || state.subjects[0]?.id));
    if (!subject) { flash('Add a subject before generating questions.'); return; }
    setIsGenerating(true);
    try {
      const newSet = await generateQuestionSet({ state, subjectId: subject.id, chapterId: selectedChapterId || undefined, questionCount, mode: practiceMode, kinds: practiceMode === 'mock' ? ['mcq', 'vsa', 'sa', 'la'] : ['mcq'], sourceText: questionSourceText, durationMinutes: practiceMode === 'mock' ? Math.max(20, questionCount * 2) : undefined });
      update((current) => ({ ...current, quizzes: [newSet, ...current.quizzes] }));
      startQuiz(newSet);
      flash(`${newSet.questions.length} questions generated in local Gemma batches.`);
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Could not create the local question set.');
    } finally { setIsGenerating(false); }
  };

  const finishQuiz = async () => {
    if (!quiz || !state || quizSubmitLockRef.current) return;
    quizSubmitLockRef.current = true;
    try {
    const answerMap = Object.fromEntries(quiz.set.questions.map((question, index) => [question.id, quiz.answers[index] ?? '']));
    const objective = gradeObjectiveAnswers(quiz.set.questions, answerMap);
    let awardedMarks = objective.marks;
    let writtenPending = 0;
    const writtenReviews: Array<{ questionId: string; question: string; answer: string; awardedMarks: number; maxMarks: number; feedback: string; missingKeyPoints: string[]; status: 'evaluated' | 'pending-review' | 'unanswered' }> = [];
    for (const question of quiz.set.questions) {
      if (question.kind === 'mcq') continue;
      const answer = answerMap[question.id] ?? '';
      if (!answer.trim()) {
        writtenReviews.push({ questionId: question.id, question: question.prompt, answer: '', awardedMarks: 0, maxMarks: question.marks, feedback: 'No answer submitted.', missingKeyPoints: question.keyPoints ?? [], status: 'unanswered' });
        continue;
      }
      try {
        const evaluation = await evaluateWrittenAnswer(question, answer);
        awardedMarks += evaluation.awardedMarks;
        writtenReviews.push({ questionId: question.id, question: question.prompt, answer, awardedMarks: evaluation.awardedMarks, maxMarks: evaluation.maxMarks, feedback: evaluation.feedback, missingKeyPoints: evaluation.missingKeyPoints, status: 'evaluated' });
      } catch (error) {
        writtenPending += 1;
        writtenReviews.push({ questionId: question.id, question: question.prompt, answer, awardedMarks: 0, maxMarks: question.marks, feedback: error instanceof Error ? error.message : 'Local written-answer evaluation is pending.', missingKeyPoints: question.keyPoints ?? [], status: 'pending-review' });
      }
    }
    const totalMarks = quiz.set.questions.reduce((sum, question) => sum + question.marks, 0);
    const elapsedMinutes = Math.max(1, Math.round((Date.now() - new Date(quiz.startedAt).getTime()) / 60_000));
    const attempt = { id: `attempt-${Date.now()}`, quizId: quiz.set.id, title: quiz.set.title, subjectId: quiz.set.subjectId, startedAt: quiz.startedAt, submittedAt: new Date().toISOString(), answers: answerMap, objectiveCorrect: objective.correct, objectiveTotal: objective.total, writtenPending, totalMarks, awardedMarks, mode: quiz.set.mode ?? 'practice', writtenReviews } as const;
    update((current) => {
      let next: AppState = { ...current, attempts: [attempt, ...current.attempts].slice(0, 300), activeQuizId: undefined, activeQuizDraft: undefined, logs: [...current.logs, { id: `attempt-log-${attempt.id}`, date: todayKey(), subjectId: quiz.set.subjectId, minutes: elapsedMinutes, correct: objective.correct, total: objective.total, source: quiz.set.mode === 'mock' ? 'mock' as const : 'practice' as const }] };
      const subject = next.subjects.find((item) => item.id === quiz.set.subjectId);
      const chapter = subject?.chapters.find((item) => item.title === quiz.set.chapterTitle);
      if (subject && chapter && objective.total > 0) next = applyPracticePerformance(next, subject.id, chapter.id, objective.correct, objective.total);
      return next;
    });
    flash(`Submitted: ${awardedMarks}/${totalMarks} marks${writtenPending ? ` · ${writtenPending} written answer(s) pending local AI review` : ''}.`);
    setQuiz(null);
    } catch (error) {
      flash(error instanceof Error ? `Could not submit this attempt: ${error.message}` : 'Could not submit this attempt. Your draft is still saved.');
    } finally {
      quizSubmitLockRef.current = false;
    }
  };

  if (!isReady || !state) return <div className="loading-screen"><div className="brand-mark"><GraduationCap size={26} /></div><strong>PrepOS</strong><span>Preparing your local study space…</span></div>;

  return (
    <div className="app-shell prepos-shell">
      <aside className={`sidebar ${mobileMenuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-row"><div className="brand-mark"><GraduationCap size={22} /></div><div><strong>PrepOS</strong><small>OFFLINE AI STUDY OS</small></div><button className="icon-button close-sidebar" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu"><X size={18} /></button></div>
        <div className="profile-mini"><div className="avatar">{state.profile.studentName.slice(0, 1).toUpperCase()}</div><div className="profile-mini-copy"><strong>{state.profile.studentName}</strong><span>{state.profile.board} · {state.profile.className}</span></div><button className="icon-button" onClick={() => setShowProfile(true)} aria-label="Edit profile"><Settings size={16} /></button></div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="side-nav">
          {navItems.map((item) => <button key={item.id} className={`nav-button ${page === item.id ? 'active' : ''}`} onClick={() => { setPage(item.id); setMobileMenuOpen(false); }}><item.icon size={18} /><span>{item.label}</span>{page === item.id && <span className="nav-dot" />}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="offline-card"><div className="offline-icon"><CloudOff size={16} /></div><div><strong>Local-first mode</strong><small>Your study data stays on this device.</small></div></div>
          {onExitToMadhyamikFocus && (
            <button className="nav-button" onClick={() => { setMobileMenuOpen(false); onExitToMadhyamikFocus(); }}>
              <ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /><span>Back to Plan-X</span>
            </button>
          )}
          <button className={`nav-button ${page === 'settings' ? 'active' : ''}`} onClick={() => { setPage('settings'); setMobileMenuOpen(false); }}><Settings size={18} /><span>Settings & backup</span></button>
          <div className="sidebar-footer">Built for focused learning <span>✦</span></div>
        </div>
      </aside>

      {mobileMenuOpen && <button className="mobile-scrim" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation" />}

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-trigger" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu"><Menu size={20} /></button><div><div className="breadcrumb">Workspace <ChevronRight size={13} /> <strong>{navItems.find((item) => item.id === page)?.label ?? 'Settings'}</strong></div><div className="topbar-date">{todayLabel()}</div></div></div>
          <div className="topbar-actions"><div className={`ai-status ${modelStatus.loaded ? 'ready' : ''}`}><span className="status-light" />{modelStatus.loaded ? 'Gemma ready' : 'AI not connected'}</div><button className="icon-button" onClick={() => setPage('settings')} aria-label="Settings"><Settings size={18} /></button></div>
        </header>

        {page === 'dashboard' && <Dashboard state={state} tasks={todayTasks} modelStatus={modelStatus} completedToday={completedToday} minutesPlanned={minutesPlanned} minutesCompleted={minutesCompleted} completedChapters={completedChapters} totalChapters={totalChapters} onCreatePlan={createPlan} onCompleteTask={completeTask} onGo={setPage} onEditProfile={() => setShowProfile(true)} />}
        {page === 'planner' && <PlannerPage state={state} tasks={todayTasks} allTasks={state.tasks} onCreatePlan={createPlan} onCreateWeeklyPlan={createWeeklyPlan} onCompleteTask={completeTask} onGoSettings={() => setPage('settings')} />}
        {page === 'learn' && <TutorPage state={state} modelStatus={modelStatus} input={tutorInput} setInput={setTutorInput} sourceText={tutorSourceText} setSourceText={setTutorSourceText} onSend={sendTutorMessage} chatEndRef={chatEndRef} onGoSettings={() => setPage('settings')} />}
        {page === 'practice' && <PracticePage state={state} modelStatus={modelStatus} questionCount={questionCount} mode={practiceMode} isGenerating={isGenerating} subjectId={selectedSubjectId || state.subjects[0]?.id || ''} chapterId={selectedChapterId} sourceText={questionSourceText} onSubjectChange={(id) => { setSelectedSubjectId(id); setSelectedChapterId(''); }} onChapterChange={setSelectedChapterId} onSourceTextChange={setQuestionSourceText} onQuestionCountChange={setQuestionCount} onModeChange={setPracticeMode} onDemo={startDemoQuiz} onCreateAiQuiz={createAiQuiz} onStartQuiz={startQuiz} onDeleteQuiz={deleteQuiz} />}
        {page === 'progress' && <ProgressPage state={state} onUpdate={(next) => setState(next)} />}
        {page === 'workspace' && <ProWorkspacePage state={state} modelStatus={modelStatus} onUpdate={(next) => setState(next)} onOpenTutor={() => setPage('learn')} onStartQuiz={startQuiz} />}
        {page === 'settings' && <SettingsPage state={state} modelStatus={modelStatus} onUpdate={(next) => setState(next)} onAddWindow={addWindow} onUpdateWindow={updateWindow} onRemoveWindow={removeWindow} onToggleWindowDay={toggleWindowDay} onExport={() => void exportBackup(state)} onImport={() => fileRef.current?.click()} onOpenProfile={() => setShowProfile(true)} onRefreshModel={() => void getGemmaStatus().then(setModelStatus)} onImportModel={async () => { try { const picked = await importLocalGemmaModel(); const loaded = await loadLocalGemmaModel(picked.modelPath); setModelStatus(loaded); flash(loaded.loaded ? `Loaded ${picked.modelName}.` : loaded.message || 'Model import complete.'); } catch (error) { flash(error instanceof Error ? error.message : 'Model import failed.'); } }} onLoadModel={async () => { try { const loaded = await loadLocalGemmaModel(modelStatus.modelPath); setModelStatus(loaded); flash(loaded.loaded ? `Loaded ${loaded.modelName ?? 'local model'}.` : loaded.message || 'Could not load model.'); } catch (error) { flash(error instanceof Error ? error.message : 'Model load failed.'); } }} onUnloadModel={async () => { try { const status = await unloadLocalGemmaModel(); setModelStatus(status); flash(status.message || 'Local model unloaded.'); } catch (error) { flash(error instanceof Error ? error.message : 'Could not unload model.'); } }} onEnableReminders={async () => { try { await requestPrepOSReminderPermissions(); update((current) => ({ ...current, profile: { ...current.profile, reminderEnabled: true } })); flash('Reminder permissions checked. PrepOS will sync scheduled sessions with Android alarms.'); } catch (error) { flash(error instanceof Error ? error.message : 'Could not enable reminders.'); } }} />}
        <footer className="app-footer"><span>PrepOS · Offline-first study workspace</span><span>Made for WBBSE Class 10</span></footer>
      </main>

      <nav className="mobile-nav">{navItems.map((item) => <button key={item.id} className={page === item.id ? 'active' : ''} onClick={() => setPage(item.id)}><item.icon size={19} /><span>{item.short}</span></button>)}</nav>
      {toast && <div className="toast"><CheckCircle2 size={16} />{toast}</div>}
      {showProfile && <ProfileModal state={state} onClose={() => setShowProfile(false)} onSave={(profile) => { update((current) => ({ ...current, profile, onboardingComplete: true })); setShowProfile(false); flash('Student profile updated.'); }} />}
      {!state.onboardingComplete && !showProfile && <OnboardingModal profile={state.profile} onSave={(profile) => { update((current) => ({ ...current, profile, onboardingComplete: true })); flash(`Welcome, ${profile.studentName.split(' ')[0] || 'student'}. Your study space is ready.`); }} onSkip={() => { update((current) => ({ ...current, onboardingComplete: true })); }} />}
      <input ref={fileRef} type="file" accept="application/json" hidden onChange={async (event) => { const file = event.target.files?.[0]; if (!file) return; try { const imported = await importBackup(file); setState(imported); flash('Backup restored successfully.'); } catch (error) { flash(error instanceof Error ? error.message : 'Import failed.'); } event.currentTarget.value = ''; }} />
      {quiz && <QuizModal quiz={quiz} secondsRemaining={quiz.deadlineMs ? Math.max(0, Math.ceil((quiz.deadlineMs - clockNow) / 1000)) : null} onAnswer={saveQuizAnswer} onNext={() => setQuiz((current) => { if (!current) return current; const nextIndex = Math.min(current.set.questions.length - 1, current.index + 1); update((saved) => ({ ...saved, activeQuizDraft: saved.activeQuizDraft ? { ...saved.activeQuizDraft, currentIndex: nextIndex, updatedAt: new Date().toISOString() } : undefined })); return { ...current, index: nextIndex }; })} onPrevious={() => setQuiz((current) => current ? { ...current, index: Math.max(0, current.index - 1) } : current)} onFinish={finishQuiz} onClose={() => setQuiz(null)} />}
    </div>
  );
}

function Dashboard({ state, tasks, modelStatus, completedToday, minutesPlanned, minutesCompleted, completedChapters, totalChapters, onCreatePlan, onCompleteTask, onGo, onEditProfile }: {
  state: AppState; tasks: PlannedTask[]; modelStatus: GemmaStatus; completedToday: number; minutesPlanned: number; minutesCompleted: number; completedChapters: number; totalChapters: number;
  onCreatePlan: () => void; onCompleteTask: (task: PlannedTask) => void; onGo: (page: Page) => void; onEditProfile: () => void;
}) {
  const days = daysUntil(state.profile.examDate);
  const focusPercent = minutesPlanned ? Math.round(minutesCompleted / minutesPlanned * 100) : 0;
  const weakSubject = [...state.subjects].sort((a, b) => a.confidence - b.confidence)[0];
  const streak = getStudyStreak(state.logs);
  return <div className="page-wrap">
    <section className="welcome-row"><div><div className="eyebrow">YOUR PERSONAL STUDY SPACE</div><h1>{greeting()}, {state.profile.studentName.split(' ')[0]} <span className="wave">✦</span></h1><p>Small, consistent study sessions make a strong result.</p></div><button className="button button-secondary profile-edit" onClick={onEditProfile}><Settings size={16} /> Edit profile</button></section>
    {!modelStatus.loaded && <section className="notice-card"><div className="notice-symbol"><BrainCircuit size={19} /></div><div className="notice-copy"><strong>Connect your offline AI tutor</strong><span>The app workspace is ready. The Android LiteRT-LM bridge and a compatible Gemma model still need to be connected.</span></div><button className="text-link" onClick={() => onGo('settings')}>Setup <ArrowRight size={15} /></button></section>}
    <section className="hero-card"><div className="hero-copy"><div className="hero-kicker"><Sparkles size={14} /> TODAY'S FOCUS</div><h2>Make today<br />count.</h2><p>{tasks.length ? `${completedToday} of ${tasks.length} study blocks completed. Keep your momentum going.` : 'Your study plan is waiting. Generate a routine based on your available time and chapter priorities.'}</p><button className="button button-white" onClick={tasks.length ? () => onGo('planner') : onCreatePlan}>{tasks.length ? 'Open study plan' : 'Generate today’s plan'} <ArrowRight size={16} /></button></div><div className="hero-visual"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-book"><BookOpen size={54} strokeWidth={1.45} /></div><div className="floating-chip chip-top"><Flame size={14} /> {streak > 0 ? `${streak}-day streak` : 'Start your streak'}</div><div className="floating-chip chip-bottom"><Target size={14} /> One block at a time</div></div></section>
    <section className="stats-grid">
      <StatCard icon={<Clock3 size={17} />} label="Study time planned" value={formatMinutes(minutesPlanned)} sub={`${formatMinutes(minutesCompleted)} completed`} progress={focusPercent} />
      <StatCard icon={<CheckCircle2 size={17} />} label="Today's sessions" value={`${completedToday}/${tasks.length}`} sub="Completed study blocks" progress={tasks.length ? completedToday / tasks.length * 100 : 0} />
      <StatCard icon={<BookOpen size={17} />} label="Chapters completed" value={`${completedChapters}/${totalChapters}`} sub="Across all subjects" progress={totalChapters ? completedChapters / totalChapters * 100 : 0} />
      <StatCard icon={<CalendarDays size={17} />} label="Exam countdown" value={days === null ? 'Not set' : days < 0 ? 'Date passed' : `${days} days`} sub={state.profile.examDate || 'Add your exam date'} progress={days === null ? 0 : Math.max(0, Math.min(100, 100 - days / 365 * 100))} />
    </section>
    <section className="content-grid dashboard-grid"><div className="panel schedule-panel"><div className="panel-heading"><div><div className="eyebrow">YOUR SCHEDULE</div><h3>Today's study plan</h3></div><button className="text-link" onClick={() => onGo('planner')}>View all <ArrowRight size={15} /></button></div>
      {tasks.length ? <div className="task-list">{tasks.slice(0, 5).map((task) => <TaskRow key={task.id} task={task} subject={getSubject(state.subjects, task.subjectId)} onToggle={() => onCompleteTask(task)} />)}</div> : <EmptyState icon={<CalendarDays size={22} />} title="No plan for today" text="Create a routine from your saved study windows." action="Generate daily plan" onAction={onCreatePlan} />}
      {tasks.length > 5 && <button className="button button-ghost full-width" onClick={() => onGo('planner')}>See {tasks.length - 5} more sessions</button>}
    </div><div className="right-stack"><div className="panel focus-panel"><div className="panel-heading"><div><div className="eyebrow">SMART INSIGHT</div><h3>Focus suggestion</h3></div><div className="insight-icon"><Sparkles size={17} /></div></div>{weakSubject ? <><div className="insight-subject" style={{ '--subject-color': weakSubject.color } as CSSProperties}><div className="subject-initial">{weakSubject.name.slice(0, 1)}</div><div><strong>{weakSubject.name}</strong><span>Needs more attention</span></div></div><p className="muted-copy">This subject has your lowest self-rated confidence. Add one focused revision block and update your confidence after practice.</p></> : <p className="muted-copy">Add a subject in Settings to receive adaptive focus suggestions.</p>}<button className="button button-secondary full-width" onClick={() => onGo('progress')}>Review subject progress <ArrowRight size={15} /></button></div><div className="panel quick-panel"><div className="eyebrow">QUICK ACCESS</div><h3>Keep learning</h3><div className="quick-actions"><button onClick={() => onGo('learn')}><span className="quick-icon purple"><MessageCircle size={17} /></span><span><b>Ask your tutor</b><small>Understand a topic</small></span><ChevronRight size={16} /></button><button onClick={() => onGo('practice')}><span className="quick-icon orange"><ListChecks size={17} /></span><span><b>Practice questions</b><small>Check your knowledge</small></span><ChevronRight size={16} /></button></div></div></div></section>
  </div>;
}

function StatCard({ icon, label, value, sub, progress }: { icon: ReactNode; label: string; value: string; sub: string; progress: number }) {
  return <div className="stat-card"><div className="stat-top"><span className="stat-icon">{icon}</span><span className="stat-label">{label}</span></div><strong className="stat-value">{value}</strong><span className="stat-sub">{sub}</span><div className="progress-track"><div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} /></div></div>;
}

function TaskRow({ task, subject, onToggle }: { task: PlannedTask; subject?: Subject; onToggle: () => void }) {
  return <div className={`task-row ${task.completed ? 'task-complete' : ''}`}><button className={`task-check ${task.completed ? 'checked' : ''}`} onClick={onToggle} aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}>{task.completed && <Check size={13} />}</button><div className="task-time">{task.start}<span>{task.end}</span></div><div className="task-main"><strong>{task.title}</strong><span><i style={{ background: subject?.color ?? '#9ca3af' }} />{subject?.name ?? 'Subject'} · {task.kind}</span></div><div className="task-duration">{task.durationMinutes}m</div></div>;
}

function EmptyState({ icon, title, text, action, onAction }: { icon: ReactNode; title: string; text: string; action?: string; onAction?: () => void }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{text}</p>{action && onAction && <button className="button button-primary" onClick={onAction}>{action}</button>}</div>;
}

function PlannerPage({ state, tasks, allTasks, onCreatePlan, onCreateWeeklyPlan, onCompleteTask, onGoSettings }: { state: AppState; tasks: PlannedTask[]; allTasks: PlannedTask[]; onCreatePlan: () => void; onCreateWeeklyPlan: () => void; onCompleteTask: (task: PlannedTask) => void; onGoSettings: () => void }) {
  const total = tasks.reduce((sum, task) => sum + task.durationMinutes, 0);
  const available = minutesAvailableToday(state.profile.studyWindows);
  const weekStart = new Date(); weekStart.setHours(0,0,0,0);
  const weekDates = Array.from({ length: 7 }, (_, i) => { const date = new Date(weekStart); date.setDate(date.getDate() + i); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; });
  return <div className="page-wrap"><PageHeading eyebrow="TIME-BASED ROUTINE" title="Your study plan" description="Adaptive study blocks are scheduled inside your weekday availability windows. Completed work is preserved when you rebuild the plan." action={<div className="heading-action-stack"><button className="button button-primary" onClick={onCreatePlan}><RefreshCw size={16} /> Rebuild today</button><button className="button button-secondary" onClick={onCreateWeeklyPlan}><CalendarDays size={16} /> Generate 7-day plan</button></div>} />
    <div className="planner-summary"><div><span>Available today</span><strong>{formatMinutes(available)}</strong></div><div><span>Planned study</span><strong>{formatMinutes(total)}</strong></div><div><span>Study blocks</span><strong>{tasks.length}</strong></div><div className="planner-edit"><button className="text-link" onClick={onGoSettings}>Edit study hours <ArrowRight size={15} /></button></div></div>
    <div className="panel planner-panel"><div className="panel-heading"><div><div className="eyebrow">{todayLabel().toUpperCase()}</div><h3>Daily timeline</h3></div><span className="soft-pill">{tasks.filter((task) => task.completed).length} completed</span></div>
      {tasks.length ? <div className="timeline">{tasks.map((task) => <div className="timeline-item" key={task.id}><div className="timeline-time">{task.start}<span>{task.end}</span></div><div className="timeline-rail"><span className={`timeline-dot ${task.completed ? 'done' : ''}`} /><span className="timeline-line" /></div><div className={`timeline-card ${task.completed ? 'done-card' : ''}`}><div className="timeline-card-top"><span className="kind-pill">{task.kind}</span><span>{task.durationMinutes} min</span></div><strong>{task.title}</strong><span className="timeline-subject"><i style={{ background: getSubject(state.subjects, task.subjectId)?.color }} />{getSubject(state.subjects, task.subjectId)?.name}</span><button className={`button ${task.completed ? 'button-success' : 'button-secondary'} mark-button`} onClick={() => onCompleteTask(task)}>{task.completed ? <><Check size={14} /> Completed</> : 'Mark complete'}</button></div></div>)}</div> : <EmptyState icon={<Clock3 size={22} />} title="Your timeline is clear" text="Generate a plan or add available study windows in Settings." action="Generate plan" onAction={onCreatePlan} />}
    </div>
    <div className="panel weekly-plan-panel"><div className="panel-heading"><div><div className="eyebrow">NEXT SEVEN DAYS</div><h3>Weekly routine preview</h3></div><span className="soft-pill">{allTasks.filter((task) => weekDates.includes(task.date)).length} blocks</span></div>{weekDates.map((date, index) => { const dayTasks = allTasks.filter((task) => task.date === date).sort((a,b) => a.start.localeCompare(b.start)); const d = new Date(`${date}T12:00:00`); return <div className="weekly-day-row" key={date}><div className="weekly-day-label"><strong>{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]}</strong><span>{d.toLocaleDateString('en-IN',{day:'numeric',month:'short'})}{index===0?' · Today':''}</span></div><div className="weekly-day-tasks">{dayTasks.length ? dayTasks.slice(0,3).map((task) => <span key={task.id} className={task.completed?'weekly-task done':'weekly-task'}>{task.start} · {getSubject(state.subjects,task.subjectId)?.name ?? 'Study'}</span>) : <span className="weekly-empty">No plan generated</span>}{dayTasks.length>3 && <small>+{dayTasks.length-3} more</small>}</div></div>; })}</div>
    <div className="planner-footnote"><ShieldCheck size={16} /><span>Routine times are determined by transparent app logic using subject confidence, exam date, weekly targets, practice accuracy and due revisions—not by an unconstrained AI response.</span></div>
  </div>;
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action && <div className="heading-action">{action}</div>}</div>;
}

function TutorPage({ state, modelStatus, input, setInput, sourceText, setSourceText, onSend, chatEndRef, onGoSettings }: { state: AppState; modelStatus: GemmaStatus; input: string; setInput: (value: string) => void; sourceText: string; setSourceText: (value: string) => void; onSend: (text?: string) => void; chatEndRef: RefObject<HTMLDivElement | null>; onGoSettings: () => void }) {
  const prompts = ['Explain this simply', 'Show a step-by-step solution', 'Give an example', 'Check my understanding'];
  return <div className="page-wrap tutor-wrap"><PageHeading eyebrow="LOCAL LEARNING ASSISTANT" title="Ask your tutor" description="Ask questions and learn step by step with the Gemma model stored on your phone." />
    <div className="tutor-layout"><section className="panel tutor-panel"><div className="chat-header"><div className="tutor-avatar"><BrainCircuit size={20} /></div><div><strong>PrepOS Offline Tutor</strong><span><i className={modelStatus.loaded ? 'green-dot' : 'grey-dot'} />{modelStatus.loaded ? ` ${modelStatus.modelName ?? 'Gemma'} · On device` : ' Gemma model not connected'}</span></div><span className="local-tag"><ShieldCheck size={13} /> Local only</span></div>
      <div className="chat-scroll">{state.chat.length === 0 ? <div className="chat-welcome"><div className="chat-welcome-icon"><Sparkles size={24} /></div><h2>What are you learning today?</h2><p>Paste the textbook passage below, then ask for an explanation, example or practice check.</p><div className="prompt-grid">{prompts.map((prompt) => <button key={prompt} onClick={() => onSend(prompt)}>{prompt}<ArrowUpRightIcon /></button>)}</div></div> : state.chat.map((message) => <div className={`chat-message ${message.role}`} key={message.id}><div className="message-avatar">{message.role === 'assistant' ? <BrainCircuit size={15} /> : state.profile.studentName.slice(0, 1).toUpperCase()}</div><div className="message-bubble"><div className="message-role">{message.role === 'assistant' ? 'PrepOS Tutor' : 'You'}</div><div className="message-text">{message.text.split('\n').map((line, index) => <p key={index}>{line}</p>)}</div></div></div>)}<div ref={chatEndRef} /></div>
      <div className="tutor-source"><label htmlFor="tutor-source-text">Textbook context (optional)</label><textarea id="tutor-source-text" value={sourceText} onChange={(event) => setSourceText(event.target.value)} rows={3} maxLength={8000} placeholder="Paste the relevant paragraph or textbook extract. This stays on this device." /><small>{sourceText.length}/8000 characters · Source-grounded when supplied</small></div>
      <form className="chat-compose" onSubmit={(event) => { event.preventDefault(); onSend(); }}><textarea value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask about your lesson…" rows={1} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); onSend(); } }} /><button className="send-button" type="submit" disabled={!input.trim() || !modelStatus.loaded} aria-label="Send message"><Send size={17} /></button><div className="compose-note"><ShieldCheck size={12} /> No cloud fallback. Responses use the local model when connected.</div></form>
    </section><aside className="tutor-side"><div className="panel model-card"><div className="model-card-top"><div className="model-symbol"><Atom size={22} /></div><span className={modelStatus.loaded ? 'status-tag positive' : 'status-tag neutral'}>{modelStatus.loaded ? 'READY' : 'SETUP NEEDED'}</span></div><h3>Gemma on your device</h3><p>{modelStatus.loaded ? 'Your tutor is ready. Messages and supplied text stay on this device.' : 'Import a compatible .litertlm model in Settings on the Android app. The web preview does not emulate local inference.'}</p><button className="button button-secondary full-width" onClick={onGoSettings}>Model setup <ArrowRight size={15} /></button></div><div className="panel tutor-context"><div className="eyebrow">YOUR STUDY CONTEXT</div><h3>Personalized learning</h3><div className="context-line"><GraduationCap size={16} /><span>{state.profile.board} · {state.profile.className}</span></div><div className="context-line"><Languages size={16} /><span>{state.profile.language} explanations</span></div><div className="context-line"><BookOpen size={16} /><span>{state.subjects.length} subjects · {state.subjects.reduce((sum, subject) => sum + subject.chapters.length, 0)} chapters</span></div><p>Without a supplied textbook extract, answers are general explanations and are not labelled as verified textbook facts.</p></div></aside></div>
  </div>;
}

function ArrowUpRightIcon() { return <ArrowRight size={14} />; }

function PracticePage({ state, modelStatus, questionCount, mode, isGenerating, subjectId, chapterId, sourceText, onSubjectChange, onChapterChange, onSourceTextChange, onQuestionCountChange, onModeChange, onDemo, onCreateAiQuiz, onStartQuiz, onDeleteQuiz }: {
  state: AppState; modelStatus: GemmaStatus; questionCount: number; mode: 'practice' | 'mock'; isGenerating: boolean; subjectId: string; chapterId: string; sourceText: string;
  onSubjectChange: (id: string) => void; onChapterChange: (id: string) => void; onSourceTextChange: (value: string) => void;
  onQuestionCountChange: (value: number) => void; onModeChange: (value: 'practice' | 'mock') => void;
  onDemo: () => void; onCreateAiQuiz: () => void; onStartQuiz: (set: QuizSet) => void; onDeleteQuiz: (quizId: string) => void;
}) {
  const selectedSubject = state.subjects.find((item) => item.id === subjectId);
  return <div className="page-wrap"><PageHeading eyebrow="ACTIVE RECALL" title="Practice & mock tests" description="Create objective and written question sets, timed mock tests and local answer reviews." action={<button className="button button-primary" onClick={onCreateAiQuiz} disabled={!modelStatus.loaded || isGenerating}><Sparkles size={16} /> {isGenerating ? 'Generating batches…' : 'Generate with Gemma'}</button>} />
    <div className="practice-config panel"><label>Subject<select value={subjectId} onChange={(event) => onSubjectChange(event.target.value)}>{state.subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label><label>Chapter<select value={chapterId} onChange={(event) => onChapterChange(event.target.value)}><option value="">All chapters / general</option>{(selectedSubject?.chapters ?? []).map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></label><label>Mode<select value={mode} onChange={(event) => onModeChange(event.target.value as 'practice' | 'mock')}><option value="practice">Quick practice · MCQ</option><option value="mock">Mock test · Mixed questions</option></select></label><label>Question count<select value={questionCount} onChange={(event) => onQuestionCountChange(Number(event.target.value))}>{[5,10,20,30,50,75,100].map((count) => <option key={count} value={count}>{count} questions</option>)}</select></label><div className="config-note"><Timer size={16}/>{mode === 'mock' ? `${Math.max(20, questionCount * 2)} minute timed test · MCQ + written answers` : 'Untimed MCQ practice with explanations'}</div><label className="source-passage-field">Textbook passage (optional)<textarea rows={3} value={sourceText} onChange={(event) => onSourceTextChange(event.target.value)} maxLength={8000} placeholder="Paste source text to keep generated questions grounded in your textbook."/><small>{sourceText.length}/8000 characters</small></label><button className="button button-primary generate-practice" onClick={onCreateAiQuiz} disabled={!modelStatus.loaded || isGenerating}><Sparkles size={16}/>{isGenerating ? 'Generating questions…' : `Generate ${questionCount} questions`}</button></div>
    <div className="practice-banner"><div className="practice-banner-copy"><div className="hero-kicker"><Target size={14} /> PRACTICE WITH PURPOSE</div><h2>Learn it. Try it.<br />Know it.</h2><p>Requests up to 100 questions are generated in smaller batches. If a batch fails validation, the app reports an error instead of inventing replacement questions.</p><button className="button button-white" onClick={onDemo}>Try sample quiz <ArrowRight size={15} /></button></div><div className="practice-art"><div className="practice-paper"><div /><div /><div /><span><CheckCircle2 size={24} /></span></div><div className="practice-orbit" /></div></div>
    <div className="section-title-row"><div><div className="eyebrow">PRO LEARNING TOOLS · INTEGRATED</div><h3>Practice library</h3></div></div><div className="panel quiz-history"><div className="panel-heading"><div><div className="eyebrow">SAVED SETS</div><h3>Your question bank</h3></div><span className="soft-pill">{state.quizzes.length} saved</span></div>{state.quizzes.length ? state.quizzes.map((set) => <div className="saved-quiz-row" key={set.id}><div className="quiz-list-icon"><BookOpen size={17} /></div><div><strong>{set.title}</strong><span>{set.questions.length} questions · {set.chapterTitle} · {set.mode === 'mock' ? 'Timed mock' : 'Practice'}</span></div><span className="source-tag">{set.source}</span><button className="text-link" onClick={() => onStartQuiz(set)}>Start / resume <ArrowRight size={14}/></button><button className="icon-button danger" aria-label={`Delete ${set.title}`} onClick={() => onDeleteQuiz(set.id)}><Trash2 size={14} /></button></div>) : <EmptyState icon={<ListChecks size={22} />} title="No saved tests yet" text="Generated question sets are saved on this device." action="Try sample quiz" onAction={onDemo} />}</div>
    <div className="panel quiz-history"><div className="panel-heading"><div><div className="eyebrow">EXAM HISTORY</div><h3>Submitted attempts</h3></div><span className="soft-pill">{state.attempts.length} attempts</span></div>{state.attempts.slice(0,8).map((attempt) => <div className="saved-quiz-row" key={attempt.id}><div className="quiz-list-icon"><CheckCircle2 size={17}/></div><div><strong>{attempt.title}</strong><span>{attempt.objectiveCorrect}/{attempt.objectiveTotal} objective correct · {attempt.awardedMarks}/{attempt.totalMarks} marks · {attempt.writtenPending} pending written</span></div><span className="source-tag">{attempt.mode}</span>{attempt.writtenReviews?.length ? <details className="attempt-review"><summary>Review written answers</summary>{attempt.writtenReviews.map((review) => <div className="written-review-item" key={review.questionId}><strong>{review.question}</strong><span>{review.awardedMarks}/{review.maxMarks} · {review.status}</span><p>{review.feedback}</p>{review.missingKeyPoints.length > 0 && <small>Review points: {review.missingKeyPoints.join(' · ')}</small>}</div>)}</details> : null}</div>)}</div>
    <p className="verification-note"><ShieldCheck size={15} /> Generated questions are practice material, not verified official WBBSE questions unless they come from a verified source you provide.</p>
  </div>;
}

function ProgressPage({ state, onUpdate }: { state: AppState; onUpdate: (state: AppState) => void }) {
  const totalMinutes = state.logs.reduce((sum, log) => sum + log.minutes, 0);
  const totalCorrect = state.logs.reduce((sum, log) => sum + (log.correct ?? 0), 0);
  const totalQuestions = state.logs.reduce((sum, log) => sum + (log.total ?? 0), 0);
  const due = getDueRevisions(state.subjects);
  const insights = getAdaptiveStudyInsights(state).slice(0, 5);
  const updateChapter = (subjectId: string, chapterId: string, status: 'not-started' | 'learning' | 'completed' | 'revision-due') => onUpdate({ ...state, subjects: state.subjects.map((subject) => subject.id !== subjectId ? subject : { ...subject, chapters: subject.chapters.map((chapter) => chapter.id === chapterId ? { ...chapter, status, lastStudiedAt: status === 'completed' ? new Date().toISOString() : chapter.lastStudiedAt } : chapter) }) });
  const updateConfidence = (subjectId: string, confidence: number) => onUpdate({ ...state, subjects: state.subjects.map((subject) => subject.id === subjectId ? { ...subject, confidence } : subject) });
  const rateRevision = (subjectId: string, chapterId: string, rating: 'again' | 'hard' | 'good' | 'easy') => onUpdate(applyRevisionResult(state, subjectId, chapterId, rating));
  return <div className="page-wrap"><PageHeading eyebrow="LEARNING ANALYTICS" title="Progress & revision intelligence" description="See what is complete, where practice is difficult and which chapters need another review." />
    <div className="stats-grid progress-stats"><StatCard icon={<Clock3 size={17} />} label="Study time logged" value={formatMinutes(totalMinutes)} sub="Completed sessions" progress={Math.min(100, totalMinutes / 1200 * 100)} /><StatCard icon={<BookOpen size={17} />} label="Chapters complete" value={`${state.subjects.reduce((sum, s) => sum + s.chapters.filter((c) => c.status === 'completed').length, 0)}`} sub={`Out of ${state.subjects.reduce((sum, s) => sum + s.chapters.length, 0)} tracked chapters`} progress={state.subjects.reduce((sum, s) => sum + s.chapters.length, 0) ? state.subjects.reduce((sum, s) => sum + s.chapters.filter((c) => c.status === 'completed').length, 0) / state.subjects.reduce((sum, s) => sum + s.chapters.length, 0) * 100 : 0} /><StatCard icon={<Target size={17} />} label="Practice accuracy" value={totalQuestions ? `${Math.round(totalCorrect / totalQuestions * 100)}%` : '—'} sub={`${totalCorrect}/${totalQuestions} correct answers`} progress={totalQuestions ? totalCorrect / totalQuestions * 100 : 0} /><StatCard icon={<Flame size={17} />} label="Study sessions" value={`${state.logs.filter((log) => log.minutes > 0).length}`} sub="Recorded sessions" progress={Math.min(100, state.logs.length / 30 * 100)} /></div>
    <div className="progress-two-column"><section className="panel revision-panel"><div className="panel-heading"><div><div className="eyebrow">SPACED REVISION</div><h3>Due for review</h3></div><span className="soft-pill">{due.length} due</span></div>{due.length ? due.slice(0,10).map(({ subject, chapter, dueDays }) => <div className="revision-row" key={`${subject.id}-${chapter.id}`}><div><strong>{chapter.title}</strong><span>{subject.name} · {dueDays === 0 ? 'Due today' : `${dueDays} day(s) overdue`} · confidence {chapter.confidence}/5</span></div><div className="revision-ratings"><button onClick={() => rateRevision(subject.id, chapter.id, 'again')}>Again</button><button onClick={() => rateRevision(subject.id, chapter.id, 'hard')}>Hard</button><button onClick={() => rateRevision(subject.id, chapter.id, 'good')}>Good</button><button onClick={() => rateRevision(subject.id, chapter.id, 'easy')}>Easy</button></div></div>) : <EmptyState icon={<CheckCircle2 size={20}/>} title="No revision due" text="Your next review queue will appear here based on chapter review dates." />}</section>
    <section className="panel insight-panel"><div className="panel-heading"><div><div className="eyebrow">ADAPTIVE PRIORITY</div><h3>Where to focus next</h3></div><BrainCircuit size={18}/></div>{insights.length ? insights.map((item) => <div className="priority-row" key={item.subject}><div><strong>{item.subject}</strong><span>{item.reason}</span></div><b>{item.score.toFixed(1)}</b></div>) : <p className="settings-intro">Add chapters to receive priority suggestions.</p>}<p className="settings-intro">Priority is calculated from confidence, due revisions, recent practice accuracy, backlog and weekly study targets. It is app logic—not an AI guess.</p></section></div>
    <div className="panel subjects-panel"><div className="panel-heading"><div><div className="eyebrow">SUBJECT-BY-SUBJECT</div><h3>Learning map</h3></div><span className="soft-pill">Edit confidence and chapter status</span></div><div className="subject-progress-list">{state.subjects.map((subject) => { const complete = subject.chapters.filter((chapter) => chapter.status === 'completed').length; const percent = subject.chapters.length ? complete / subject.chapters.length * 100 : 0; return <div className="subject-progress-item" key={subject.id}><div className="subject-progress-head"><div className="subject-name"><span className="subject-color-dot" style={{ background: subject.color }} /><strong>{subject.name}</strong><span>{complete}/{subject.chapters.length} chapters</span></div><div className="confidence-control"><label htmlFor={`confidence-${subject.id}`}>Confidence</label><select id={`confidence-${subject.id}`} value={subject.confidence} onChange={(event) => updateConfidence(subject.id, Number(event.target.value))}><option value={1}>1 · Low</option><option value={2}>2</option><option value={3}>3 · Medium</option><option value={4}>4</option><option value={5}>5 · High</option></select></div></div><div className="progress-track subject-bar"><div className="progress-fill" style={{ width: `${percent}%`, background: subject.color }} /></div><div className="chapter-pills">{subject.chapters.map((chapter) => <label key={chapter.id} className="chapter-status"><span>{chapter.title}</span><select aria-label={`${chapter.title} status`} value={chapter.status} onChange={(event) => updateChapter(subject.id, chapter.id, event.target.value as 'not-started' | 'learning' | 'completed' | 'revision-due')}><option value="not-started">Not started</option><option value="learning">Learning</option><option value="completed">Completed</option><option value="revision-due">Revision due</option></select></label>)}</div></div>; })}</div></div>
  </div>;
}

function ProWorkspacePage({ state, modelStatus, onUpdate, onOpenTutor, onStartQuiz }: { state: AppState; modelStatus: GemmaStatus; onUpdate: (state: AppState) => void; onOpenTutor: () => void; onStartQuiz: (set: QuizSet) => void }) {
  const [title, setTitle] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [working, setWorking] = useState<'summary' | 'flashcards' | null>(null);
  const [error, setError] = useState('');
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);
  const [activeSetId, setActiveSetId] = useState<string | null>(state.proLibrary.flashcardSets[0]?.id ?? null);
  const [cardIndex, setCardIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  const deleteNote = (noteId: string) => {
    onUpdate({ ...state, proLibrary: { ...state.proLibrary, notes: state.proLibrary.notes.filter((n) => n.id !== noteId) } });
  };

  const setCardMastery = (mastery: 'unseen' | 'learning' | 'mastered') => {
    const targetSet = state.proLibrary.flashcardSets.find((set) => set.id === activeSetId) ?? state.proLibrary.flashcardSets[0];
    const targetCard = targetSet?.cards[cardIndex];
    if (!targetSet || !targetCard) return;
    onUpdate({
      ...state,
      proLibrary: {
        ...state.proLibrary,
        flashcardSets: state.proLibrary.flashcardSets.map((set) =>
          set.id !== targetSet.id
            ? set
            : {
                ...set,
                updatedAt: new Date().toISOString(),
                cards: set.cards.map((card, i) => (i === cardIndex ? { ...card, mastery } : card)),
              }
        ),
      },
    });
  };

  const generateSummary = async () => {
    const source = sourceText.trim(); if (!source) { setError('Paste a textbook extract or lesson text first.'); return; }
    setWorking('summary'); setError('');
    try {
      const result = await askLocalGemma(`Create exam-ready revision notes from this source. Use headings, key definitions, formulas/dates where present, and a 5-point recap. Do not add facts that are not in the source. Preferred language: ${state.profile.language}.
SOURCE:
${source.slice(0, 10000)}`, tutorSystemInstruction, 1400);
      const note: ProNote = { id: makeId(), title: title.trim() || 'Untitled study note', originalText: source.slice(0, 10000), summary: result, date: new Date().toISOString(), folder: 'PrepOS Notes', origin: 'local-gemma' };
      onUpdate({ ...state, proLibrary: { ...state.proLibrary, notes: [note, ...state.proLibrary.notes] } });
      setTitle(''); setSourceText('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create the note.'); }
    finally { setWorking(null); }
  };

  const generateFlashcards = async () => {
    const source = sourceText.trim(); if (!source) { setError('Paste a textbook extract or lesson text first.'); return; }
    setWorking('flashcards'); setError('');
    try {
      const response = await askLocalGemma(`Create 8-12 flashcards strictly from the source below. Return JSON only: {"title":"...","cards":[{"question":"...","answer":"..."}]}. Avoid duplicate or vague cards. Preferred language: ${state.profile.language}.
SOURCE:
${source.slice(0, 10000)}`, tutorSystemInstruction, 1400);
      const clean = response.replace(/```(?:json)?/gi, '').trim(); const a = clean.indexOf('{'); const b = clean.lastIndexOf('}');
      if (a < 0 || b <= a) throw new Error('Gemma did not return valid flashcard JSON.');
      const parsed = JSON.parse(clean.slice(a, b + 1)) as { title?: string; cards?: Array<{ question?: string; answer?: string }> };
      const cards = Array.isArray(parsed.cards) ? parsed.cards.filter((card) => typeof card.question === 'string' && !!card.question.trim() && typeof card.answer === 'string' && !!card.answer.trim()).slice(0, 30).map((card) => ({ id: makeId(), question: card.question!.trim(), answer: card.answer!.trim(), mastery: 'unseen' as const })) : [];
      if (cards.length < 2) throw new Error('Fewer than two valid flashcards were returned. Please shorten or clarify the source text.');
      const set: ProFlashcardSet = { id: makeId(), title: title.trim() || parsed.title || 'New flashcard set', cards, updatedAt: new Date().toISOString() };
      onUpdate({ ...state, proLibrary: { ...state.proLibrary, flashcardSets: [set, ...state.proLibrary.flashcardSets] } });
      setActiveSetId(set.id); setCardIndex(0); setShowAnswer(false); setTitle(''); setSourceText('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create flashcards.'); }
    finally { setWorking(null); }
  };

  const activeSet = state.proLibrary.flashcardSets.find((set) => set.id === activeSetId) ?? state.proLibrary.flashcardSets[0];
  const activeCard = activeSet?.cards[cardIndex];
  const importedQuizCount = state.quizzes.filter((quiz) => quiz.source === 'imported-pro').length;
  return <div className="page-wrap pro-workspace-wrap"><PageHeading eyebrow="PRO STUDY WORKSPACE" title="Your learning library" description="Bring Pro-style notes, flashcards, quick doubts and exam practice into the same PrepOS app—using local Gemma when available." action={<button className="button button-secondary" onClick={onOpenTutor}><MessageCircle size={15}/> Ask PRO Tutor</button>} />
    <section className="panel pro-import-status"><div className="pro-import-icon"><Library size={20}/></div><div><strong>Pro data connection</strong><span>{state.legacyImport.notesImported || state.legacyImport.flashcardSetsImported || importedQuizCount ? `Imported ${state.legacyImport.notesImported ?? 0} notes, ${state.legacyImport.flashcardSetsImported ?? 0} flashcard sets and ${importedQuizCount} question set(s).` : 'No Pro backup has been imported yet. Import the Pro Zustand storage export from Settings to bring across saved notes, flashcards and quizzes.'}</span></div><span className="status-tag neutral">LOCAL</span></section>
    <div className="pro-tools-grid"><section className="panel pro-source-panel"><div className="panel-heading"><div><div className="eyebrow">SOURCE-BASED LEARNING</div><h3>Create notes or flashcards</h3></div><NotebookPen size={18}/></div><label className="form-field">Title (optional)<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Chapter or topic name" /></label><label className="form-field">Textbook passage / lesson text<textarea value={sourceText} onChange={(event) => setSourceText(event.target.value)} rows={8} placeholder="Paste a passage from your textbook. Gemma will only use this source for the generated notes and cards." /></label><div className="source-actions"><button className="button button-primary" onClick={() => void generateSummary()} disabled={!modelStatus.loaded || working !== null}><FileText size={15}/>{working === 'summary' ? 'Summarizing…' : 'Make revision notes'}</button><button className="button button-secondary" onClick={() => void generateFlashcards()} disabled={!modelStatus.loaded || working !== null}><Layers size={15}/>{working === 'flashcards' ? 'Making cards…' : 'Create flashcards'}</button></div>{error && <p className="inline-error">{error}</p>}<p className="settings-intro">No online AI fallback is used. When Gemma is unavailable, saved materials remain viewable and editable.</p></section>
    <section className="panel pro-notes-panel"><div className="panel-heading"><div><div className="eyebrow">SAVED NOTES</div><h3>Study notes</h3></div><span className="soft-pill">{state.proLibrary.notes.length}</span></div>{state.proLibrary.notes.length ? <div className="saved-notes-list">{state.proLibrary.notes.slice(0,12).map((note) => { const isExpanded = expandedNoteId === note.id; return <article className="saved-note" key={note.id}><strong>{note.title}</strong><small>{new Date(note.date).toLocaleDateString('en-IN')} · {note.origin ?? 'local'}</small><p>{isExpanded ? note.summary : `${note.summary.slice(0,240)}${note.summary.length > 240 ? '…' : ''}`}</p><div className="source-actions"><button className="text-link" onClick={() => setExpandedNoteId(isExpanded ? null : note.id)}>{isExpanded ? 'Show less' : 'Read full note'}</button><button className="text-link" onClick={() => { setTitle(note.title); setSourceText(note.originalText); }}>Reuse source <ArrowRight size={13}/></button><button className="icon-button danger" aria-label={`Delete ${note.title}`} onClick={() => deleteNote(note.id)}><Trash2 size={14} /></button></div></article>; })}</div> : <EmptyState icon={<BookMarked size={20}/>} title="Your notes will appear here" text="Add a textbook passage to create local revision notes." />}</section></div>
    <section className="panel pro-flashcards-panel"><div className="panel-heading"><div><div className="eyebrow">ACTIVE RECALL</div><h3>Flashcards</h3></div><span className="soft-pill">{state.proLibrary.flashcardSets.length} sets</span></div>{state.proLibrary.flashcardSets.length ? <><div className="flashcard-set-select"><select value={activeSet?.id ?? ''} onChange={(event) => { setActiveSetId(event.target.value); setCardIndex(0); setShowAnswer(false); }}>{state.proLibrary.flashcardSets.map((set) => <option key={set.id} value={set.id}>{set.title} · {set.cards.length} cards</option>)}</select></div>{activeCard && <div className={`flashcard-face ${showAnswer ? 'answer' : ''}`} onClick={() => setShowAnswer((value) => !value)} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setShowAnswer((value) => !value); }}><small>{showAnswer ? 'ANSWER' : 'QUESTION'} · {cardIndex + 1}/{activeSet!.cards.length} · {(activeCard.mastery ?? 'unseen').toUpperCase()}</small><strong>{showAnswer ? activeCard.answer : activeCard.question}</strong><span>Tap to flip</span></div>}<div className="flashcard-controls"><button className="button button-ghost" onClick={() => { setCardIndex((i) => Math.max(0, i - 1)); setShowAnswer(false); }} disabled={cardIndex === 0}>Previous</button><button className="button button-secondary" onClick={() => setShowAnswer((value) => !value)}>{showAnswer ? 'Show question' : 'Show answer'}</button><button className="button button-primary" onClick={() => { setCardIndex((i) => Math.min((activeSet?.cards.length ?? 1) - 1, i + 1)); setShowAnswer(false); }} disabled={cardIndex >= (activeSet?.cards.length ?? 1) - 1}>Next card</button></div>{activeCard && <div className="flashcard-controls"><button className={`button ${activeCard.mastery === 'unseen' ? 'button-secondary' : 'button-ghost'}`} onClick={() => setCardMastery('unseen')}>Reset</button><button className={`button ${activeCard.mastery === 'learning' ? 'button-secondary' : 'button-ghost'}`} onClick={() => setCardMastery('learning')}>Still learning</button><button className={`button ${activeCard.mastery === 'mastered' ? 'button-success' : 'button-ghost'}`} onClick={() => setCardMastery('mastered')}><Check size={14}/> Mastered</button></div>}</> : <EmptyState icon={<Layers size={20}/>} title="No flashcards yet" text="Create flashcards from a textbook passage. Imported Pro cards will also appear here." />}</section>
    {state.proLibrary.quizSets.length > 0 && <section className="panel pro-imported-quizzes"><div className="panel-heading"><div><div className="eyebrow">IMPORTED FROM PRO</div><h3>Saved question sets</h3></div><span className="soft-pill">{state.proLibrary.quizSets.length}</span></div>{state.proLibrary.quizSets.map((quiz) => { const fullSet = state.quizzes.find((q) => q.id === quiz.id); return <div className="saved-quiz-row" key={quiz.id}><div className="quiz-list-icon"><ListChecks size={17}/></div><div><strong>{quiz.title}</strong><span>{quiz.questionCount} questions</span></div><span className="source-tag">Imported</span>{fullSet && <button className="text-link" onClick={() => onStartQuiz(fullSet)}>Start quiz <ArrowRight size={13}/></button>}</div>; })}</section>}
  </div>;
}

function SettingsPage({ state, modelStatus, onUpdate, onAddWindow, onUpdateWindow, onRemoveWindow, onToggleWindowDay, onExport, onImport, onOpenProfile, onRefreshModel, onImportModel, onLoadModel, onUnloadModel, onEnableReminders }: {
  state: AppState; modelStatus: GemmaStatus; onUpdate: (state: AppState) => void; onAddWindow: () => void; onUpdateWindow: (id: string, field: 'start' | 'end' | 'label', value: string) => void; onRemoveWindow: (id: string) => void; onToggleWindowDay: (id: string, day: number) => void; onExport: () => void; onImport: () => void; onOpenProfile: () => void; onRefreshModel: () => void; onImportModel: () => void; onLoadModel: () => void; onUnloadModel: () => void; onEnableReminders: () => void;
}) {
  const [showSubjectForm, setShowSubjectForm] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const addSubject = () => { const name = newSubject.trim(); if (!name) return; onUpdate({ ...state, subjects: [...state.subjects, { id: makeId(), name, color: '#6c83dc', confidence: 3, priority: 3, weeklyTargetMinutes: 150, chapters: [] }] }); setNewSubject(''); setShowSubjectForm(false); };
  return <div className="page-wrap"><PageHeading eyebrow="PERSONALIZE YOUR WORKSPACE" title="Settings" description="Manage your student profile, study availability, offline Gemma model and device reminders." />
    <div className="settings-grid"><section className="panel settings-panel"><div className="panel-heading"><div><div className="eyebrow">STUDENT PROFILE</div><h3>Your learning details</h3></div><button className="text-link" onClick={onOpenProfile}>Edit profile <ArrowRight size={14} /></button></div><div className="settings-profile"><div className="avatar large">{state.profile.studentName.slice(0, 1).toUpperCase()}</div><div><strong>{state.profile.studentName}</strong><span>{state.profile.board} · {state.profile.className}</span><small>{state.profile.examDate ? `Exam date: ${state.profile.examDate}` : 'Exam date not set'}</small></div></div><div className="setting-row"><div><strong>Explanation language</strong><span>Preferred response language for your AI tutor</span></div><select value={state.profile.language} onChange={(event) => onUpdate({ ...state, profile: { ...state.profile, language: event.target.value as AppState['profile']['language'] } })}><option>English</option><option>বাংলা</option><option>Mixed</option></select></div><div className="setting-row"><div><strong>Focus session length</strong><span>Minutes in one study block</span></div><select value={state.profile.focusMinutes} onChange={(event) => onUpdate({ ...state, profile: { ...state.profile, focusMinutes: Number(event.target.value) } })}>{[25, 30, 35, 40, 45, 50, 60].map((n) => <option key={n} value={n}>{n} min</option>)}</select></div><div className="setting-row"><div><strong>Break between blocks</strong><span>Short recovery time</span></div><select value={state.profile.breakMinutes} onChange={(event) => onUpdate({ ...state, profile: { ...state.profile, breakMinutes: Number(event.target.value) } })}>{[0, 5, 10, 15, 20].map((n) => <option key={n} value={n}>{n} min</option>)}</select></div></section>
    <section className="panel settings-panel"><div className="panel-heading"><div><div className="eyebrow">ON-DEVICE AI</div><h3>Gemma runtime</h3></div><span className={`status-tag ${modelStatus.loaded ? 'positive' : 'neutral'}`}>{modelStatus.loaded ? 'CONNECTED' : 'NOT CONNECTED'}</span></div><div className="model-setup-box"><div className="model-symbol"><Atom size={22} /></div><div><strong>Gemma 4 E2B · LiteRT-LM</strong><p>{modelStatus.loaded ? `Loaded: ${modelStatus.modelName ?? 'Local model'}` : modelStatus.message ?? 'The native Android runtime is not available in this web preview.'}</p></div></div><div className="setting-help"><ShieldCheck size={16} /><span>Only compatible .litertlm artifacts can load. The model is stored separately from the APK. The Android native bridge must be installed in the final build.</span></div><button className="button button-primary full-width" onClick={onImportModel}><Upload size={15} /> Import model file</button>{modelStatus.available && modelStatus.modelPath && !modelStatus.loaded && <button className="button button-secondary full-width" onClick={onLoadModel}><RefreshCw size={15} /> Load imported model</button>}{modelStatus.loaded && <button className="button button-ghost full-width" onClick={onUnloadModel}><X size={15} /> Unload model from memory</button>}<button className="button button-secondary full-width" onClick={onRefreshModel}><RefreshCw size={15} /> Check model connection</button><p className="settings-intro">A large model can use substantial memory. Importing it does not guarantee reliable performance on every phone; test load, heat, speed and memory on the target device.</p></section>
    <section className="panel settings-panel"><div className="panel-heading"><div><div className="eyebrow">SMART REMINDERS</div><h3>Daily study notifications</h3></div><span className={`status-tag ${state.profile.reminderEnabled ? 'positive' : 'neutral'}`}>{state.profile.reminderEnabled ? 'ON' : 'OFF'}</span></div><div className="setting-row"><div><strong>Enable daily reminder</strong><span>Uses the existing Android StudyAlarm / AlarmManager bridge.</span></div><input type="checkbox" checked={state.profile.reminderEnabled === true} onChange={(event) => { if (event.target.checked) onEnableReminders(); else onUpdate({ ...state, profile: { ...state.profile, reminderEnabled: false } }); }} /></div><div className="setting-row"><div><strong>Reminder time</strong><span>Daily local notification time</span></div><input type="time" value={state.profile.reminderTime ?? '19:00'} onChange={(event) => onUpdate({ ...state, profile: { ...state.profile, reminderTime: event.target.value } })} /></div><p className="settings-intro">Task reminders follow planned study blocks with a saved start time. Notifications require Android permission; exact alarm access may depend on device settings.</p></section>
    <section className="panel settings-panel wide-settings"><div className="panel-heading"><div><div className="eyebrow">TIME AVAILABILITY</div><h3>Your study windows</h3></div><button className="text-link" onClick={onAddWindow}><Plus size={15} /> Add time</button></div><p className="settings-intro">Choose when you are free. The planner distributes blocks across these weekday windows.</p>{state.profile.studyWindows.length ? <div className="windows-list">{state.profile.studyWindows.map((window) => <div className="window-row" key={window.id}><input aria-label="Window label" value={window.label} onChange={(event) => onUpdateWindow(window.id, 'label', event.target.value)} /><input aria-label="Start time" type="time" value={window.start} onChange={(event) => onUpdateWindow(window.id, 'start', event.target.value)} /><span>to</span><input aria-label="End time" type="time" value={window.end} onChange={(event) => onUpdateWindow(window.id, 'end', event.target.value)} /><button className="icon-button danger" onClick={() => onRemoveWindow(window.id)} aria-label="Remove study window"><Trash2 size={16} /></button><div className="window-days">{['S','M','T','W','T','F','S'].map((label, day) => <button key={`${window.id}-${day}`} className={window.days.includes(day) ? 'day-chip selected' : 'day-chip'} onClick={() => onToggleWindowDay(window.id, day)} aria-label={`Toggle ${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][day]}`}>{label}</button>)}</div></div>)}</div> : <EmptyState icon={<Clock3 size={20} />} title="No study hours added" text="Add at least one available time window to generate a routine." action="Add a time window" onAction={onAddWindow} />}</section>
    <section className="panel settings-panel wide-settings"><div className="panel-heading"><div><div className="eyebrow">YOUR SYLLABUS</div><h3>Subjects & chapters</h3></div><button className="text-link" onClick={() => setShowSubjectForm((current) => !current)}><Plus size={15} /> Add subject</button></div><div className="settings-subjects">{state.subjects.map((subject) => <div className="settings-subject-card" key={subject.id}><div className="settings-subject-row"><span className="subject-color-dot" style={{ background: subject.color }} /><input className="subject-name-input" aria-label="Subject name" value={subject.name} onChange={(event) => onUpdate({ ...state, subjects: state.subjects.map((item) => item.id === subject.id ? { ...item, name: event.target.value } : item) })} /><span className="subject-confidence">Confidence {subject.confidence}/5</span><button className="text-link add-chapter-link" onClick={() => onUpdate({ ...state, subjects: state.subjects.map((item) => item.id === subject.id ? { ...item, chapters: [...item.chapters, { id: makeId(), title: `Chapter ${item.chapters.length + 1}`, status: 'not-started', confidence: 3, estimatedMinutes: 60 }] } : item) })}><Plus size={13} /> Chapter</button></div><div className="editable-chapters">{subject.chapters.length ? subject.chapters.map((chapter) => <div className="editable-chapter" key={chapter.id}><input aria-label="Chapter title" value={chapter.title} onChange={(event) => onUpdate({ ...state, subjects: state.subjects.map((item) => item.id !== subject.id ? item : { ...item, chapters: item.chapters.map((entry) => entry.id === chapter.id ? { ...entry, title: event.target.value } : entry) }) })} /><select aria-label="Chapter status" value={chapter.status} onChange={(event) => onUpdate({ ...state, subjects: state.subjects.map((item) => item.id !== subject.id ? item : { ...item, chapters: item.chapters.map((entry) => entry.id === chapter.id ? { ...entry, status: event.target.value as typeof entry.status } : entry) }) })}><option value="not-started">Not started</option><option value="learning">Learning</option><option value="completed">Completed</option><option value="revision-due">Revision due</option></select><button className="icon-button danger" aria-label="Remove chapter" onClick={() => onUpdate({ ...state, subjects: state.subjects.map((item) => item.id !== subject.id ? item : { ...item, chapters: item.chapters.filter((entry) => entry.id !== chapter.id) }) })}><Trash2 size={14} /></button></div>) : <span className="no-chapters">No chapters added yet.</span>}</div></div>)}</div>{showSubjectForm && <div className="add-subject-form"><input value={newSubject} onChange={(event) => setNewSubject(event.target.value)} placeholder="New subject name" /><button className="button button-primary" onClick={addSubject}>Add subject</button></div>}<p className="settings-intro">Starter chapter rows are editable examples, not a verified official WBBSE syllabus. Enter the exact chapter names from the textbook.</p></section>
    <section className="panel settings-panel"><div className="panel-heading"><div><div className="eyebrow">DATA CONTROL</div><h3>Backup & migration</h3></div><ShieldCheck size={18} /></div><p className="settings-intro">Export or restore PrepOS data. The restore tool accepts a PrepOS backup, a Plan-X state export or Pro's Zustand storage JSON export. Original source files are not deleted.</p><button className="button button-secondary full-width" onClick={onExport}><ArrowDownToLine size={16} /> Export PrepOS backup</button><button className="button button-ghost full-width" onClick={onImport}><Upload size={16} /> Import Plan-X / Pro / PrepOS JSON</button></section>
    </div>
  </div>;
}

function OnboardingModal({ profile: initialProfile, onSave, onSkip }: { profile: AppState['profile']; onSave: (profile: AppState['profile']) => void; onSkip: () => void }) {
  const [profile, setProfile] = useState({ ...initialProfile, studentName: initialProfile.studentName === 'Student' ? '' : initialProfile.studentName });
  const canSave = profile.studentName.trim().length > 0;
  return <div className="modal-backdrop" role="presentation"><div className="modal-card profile-modal onboarding-modal" role="dialog" aria-modal="true" aria-labelledby="onboarding-title"><div className="modal-heading"><div><div className="eyebrow">WELCOME TO PREPOS</div><h2 id="onboarding-title">Let’s set up your study space</h2></div><button className="icon-button" onClick={onSkip} aria-label="Close"><X size={18} /></button></div><p className="onboarding-lead">Your plan, progress and notes stay on this device. Only your name and exam date are needed to start — you can change them any time in Settings.</p><div className="form-grid"><label className="form-field full-span">What should I call you?<input value={profile.studentName} onChange={(event) => setProfile({ ...profile, studentName: event.target.value })} placeholder="Your name" autoFocus /></label><label className="form-field full-span">Board<input value={profile.board} onChange={(event) => setProfile({ ...profile, board: event.target.value })} placeholder="WBBSE" /></label><label className="form-field">Class<input value={profile.className} onChange={(event) => setProfile({ ...profile, className: event.target.value })} placeholder="Class 10" /></label><label className="form-field">Madhyamik exam date<input type="date" value={profile.examDate} onChange={(event) => setProfile({ ...profile, examDate: event.target.value })} /></label><label className="form-field full-span">Preferred explanation language<select value={profile.language} onChange={(event) => setProfile({ ...profile, language: event.target.value as AppState['profile']['language'] })}><option>Mixed</option><option>বাংলা</option><option>English</option></select></label></div><div className="modal-actions"><button className="button button-ghost" onClick={onSkip}>Skip for now</button><button className="button button-primary" onClick={() => onSave({ ...profile, studentName: profile.studentName.trim() })} disabled={!canSave}>Start studying <ArrowRight size={15} /></button></div></div></div>;
}

function ProfileModal({ state, onClose, onSave }: { state: AppState; onClose: () => void; onSave: (profile: AppState['profile']) => void }) {
  const [profile, setProfile] = useState(state.profile);
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-card profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-title"><div className="modal-heading"><div><div className="eyebrow">STUDENT PROFILE</div><h2 id="profile-title">Personalize your plan</h2></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div><div className="form-grid"><label className="form-field full-span">Student name<input value={profile.studentName} onChange={(event) => setProfile({ ...profile, studentName: event.target.value })} placeholder="Your name" /></label><label className="form-field">Board<input value={profile.board} onChange={(event) => setProfile({ ...profile, board: event.target.value })} /></label><label className="form-field">Class<input value={profile.className} onChange={(event) => setProfile({ ...profile, className: event.target.value })} /></label><label className="form-field full-span">Madhyamik exam date<input type="date" value={profile.examDate} onChange={(event) => setProfile({ ...profile, examDate: event.target.value })} /></label><label className="form-field full-span">Preferred explanation language<select value={profile.language} onChange={(event) => setProfile({ ...profile, language: event.target.value as AppState['profile']['language'] })}><option>Mixed</option><option>বাংলা</option><option>English</option></select></label></div><div className="modal-actions"><button className="button button-ghost" onClick={onClose}>Cancel</button><button className="button button-primary" onClick={() => onSave(profile)}>Save profile <Check size={16} /></button></div></div></div>;
}

function QuizModal({ quiz, secondsRemaining, onAnswer, onNext, onPrevious, onFinish, onClose }: { quiz: { set: QuizSet; index: number; answers: string[]; startedAt: string; deadlineMs?: number }; secondsRemaining: number | null; onAnswer: (answer: string) => void; onNext: () => void; onPrevious: () => void; onFinish: () => void; onClose: () => void }) {
  const question = quiz.set.questions[quiz.index];
  const selected = quiz.answers[quiz.index] ?? '';
  const answered = selected.trim().length > 0;
  const last = quiz.index === quiz.set.questions.length - 1;
  const isMcq = question.kind === 'mcq';
  const selectedIndex = isMcq ? Number(selected) : -1;
  const correct = isMcq && answered && selectedIndex === question.correctIndex;
  const mock = quiz.set.mode === 'mock';
  const formatTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Escape') { onClose(); return; }
      if (isMcq && /^[1-9]$/.test(event.key)) {
        const optionIndex = Number(event.key) - 1;
        const locked = secondsRemaining === 0 || (answered && mock);
        if (!locked && optionIndex < question.options.length) { event.preventDefault(); onAnswer(String(optionIndex)); }
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'Enter') { event.preventDefault(); if (last) onFinish(); else onNext(); return; }
      if (event.key === 'ArrowLeft' && quiz.index > 0) { event.preventDefault(); onPrevious(); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isMcq, question, answered, mock, secondsRemaining, last, quiz.index, onAnswer, onNext, onPrevious, onFinish, onClose]);
  return <div className="modal-backdrop" role="presentation"><div className="modal-card quiz-modal" role="dialog" aria-modal="true" aria-labelledby="quiz-title"><div className="quiz-top"><div><div className="eyebrow">{mock ? 'TIMED MOCK TEST' : 'PRACTICE SESSION'}</div><h2 id="quiz-title">{quiz.set.title}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close quiz"><X size={18} /></button></div>
    <div className="quiz-progress-row"><span>Question {quiz.index + 1} of {quiz.set.questions.length} · {question.marks} mark(s)</span><span>{secondsRemaining !== null ? formatTime(secondsRemaining) : `${Math.round((quiz.index + 1) / quiz.set.questions.length * 100)}%`}</span></div><div className="progress-track"><div className="progress-fill" style={{ width: `${(quiz.index + 1) / quiz.set.questions.length * 100}%` }} /></div>
    <div className="quiz-question"><span className="question-number">{question.kind.toUpperCase()}</span><h3>{question.prompt}</h3></div>
    {isMcq ? <div className="quiz-options">{question.options.map((option, index) => <button key={`${index}-${option}`} disabled={(answered && mock) || secondsRemaining === 0} className={`quiz-option ${selectedIndex === index ? 'selected' : ''} ${answered && !mock && index === question.correctIndex ? 'correct' : ''} ${answered && !mock && selectedIndex === index && !correct ? 'incorrect' : ''}`} onClick={() => onAnswer(String(index))}><span>{String.fromCharCode(65 + index)}</span>{option}{answered && !mock && index === question.correctIndex && <CheckCircle2 size={17} />}</button>)}</div> : <label className="written-answer-field">Your written answer<textarea value={selected} onChange={(event) => onAnswer(event.target.value)} rows={7} placeholder="Write your answer in your own words…" disabled={mock && secondsRemaining === 0} /><small>Keep it in your own words. The local model will compare it with the marking points after submission.</small></label>}
    {answered && !mock && isMcq && <div className={`answer-explanation ${correct ? 'is-correct' : 'is-wrong'}`}><strong>{correct ? 'Correct answer' : 'Review this answer'}</strong><p>{question.explanation || 'Compare your selection with the correct answer.'}</p></div>}
    {answered && !mock && !isMcq && <div className="answer-explanation"><strong>Answer saved</strong><p>It will be checked against the local marking rubric when you submit the set.</p></div>}
    <div className="modal-actions quiz-actions"><button className="button button-ghost" onClick={onClose}>Close / save draft</button><span className="quiz-shortcut-hint">{isMcq ? '1–9 answer · Enter next · ← back · Esc close' : 'Enter next · ← back · Esc close'}</span><div className="quiz-action-right">{quiz.index > 0 && <button className="button button-ghost" onClick={onPrevious}>Previous</button>}{!last ? <button className="button button-primary" onClick={onNext}>Next question <ArrowRight size={15} /></button> : <button className="button button-primary" onClick={onFinish}>Submit test <Check size={15} /></button>}</div></div>
  </div></div>;
}