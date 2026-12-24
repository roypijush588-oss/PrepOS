import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Home, CalendarDays, BookOpen, UserRound, Sparkles, Send, Check, Clock, Plus, Trash2,
  Image as ImageIcon, X, Flame, BrainCircuit, LoaderCircle, ListChecks, RotateCw, Upload, Download,
  ChevronRight, GraduationCap, CircleAlert, ArrowUpRight,
} from 'lucide-react';
import type { AppState, BusyBlock, ChatMessage, ExamEvent, PlannedTask, QuizQuestion, QuizSet, Subject } from '../prepos/types';
import { loadAppState, saveAppState, exportBackup, importBackup } from '../prepos/lib/storage';
import { generateQuestionSet, gradeObjectiveAnswers } from '../prepos/lib/practice';
import {
  askLocalGemma, getGemmaStatus, importLocalGemmaModel, loadLocalGemmaModel, unloadLocalGemmaModel,
  tutorSystemInstruction, imageTutorNote, type GemmaStatus,
} from '../prepos/lib/ai';
import { getStudyStreak } from '../prepos/lib/planner';
import {
  applyPlannerRequest, requestPlannerPlan, rebuildWeek, localDateKey, addDays, formatTime12, formatDayHuman,
  dayLabel, daysUntilKey, nextUpTask,
} from './plannerAI';
import './simple.css';

type Tab = 'today' | 'plan' | 'study' | 'you';

const uid = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const SAMPLE_MATH_QUESTIONS: QuizQuestion[] = [
  { id: 'sq-1', kind: 'mcq', prompt: 'Which of the following is the value of sin 30°?', options: ['0', '1/2', '√3/2', '1'], correctIndex: 1, marks: 1, explanation: 'In standard trigonometry values, sin 30° = 1/2.' },
  { id: 'sq-2', kind: 'mcq', prompt: 'What is the HCF of 12 and 18?', options: ['2', '3', '6', '36'], correctIndex: 2, marks: 1, explanation: 'The greatest common divisor of 12 and 18 is 6.' },
  { id: 'sq-3', kind: 'mcq', prompt: 'If x² = 49, what are the possible values of x?', options: ['7 only', '−7 only', '±7', '±49'], correctIndex: 2, marks: 1, explanation: 'Both 7 and −7 square to 49.' },
];

const sampleMathQuiz = (): QuizSet => ({
  id: uid(), title: 'Mathematics quick check', subjectId: 'math', chapterTitle: 'General practice',
  questions: SAMPLE_MATH_QUESTIONS, createdAt: new Date().toISOString(), source: 'sample', mode: 'practice',
});

function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

async function resizeImageToBase64(file: File, maxSide = 1100): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('Could not decode the image.'));
    element.src = dataUrl;
  });
  const width = image.naturalWidth || image.width; const height = image.naturalHeight || image.height;
  const scale = Math.min(1, maxSide / Math.max(width || 1, height || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not read this image on your device.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export default function SimpleApp({ onOpenClassic }: { onOpenClassic: () => void }) {
  const [state, setState] = useState<AppState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('today');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [gemma, setGemma] = useState<GemmaStatus>({ available: false, loaded: false });

  const flash = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => {
    let alive = true;
    loadAppState().then((data) => {
      if (!alive) return;
      setState(data);
      setLoaded(true);
    }).catch(() => setLoaded(true));
    getGemmaStatus().then((status) => { if (alive) setGemma(status); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!loaded || !state) return;
    saveAppState(state).catch(() => undefined);
  }, [state, loaded]);

  const refreshGemma = useCallback(async () => {
    try { setGemma(await getGemmaStatus()); } catch { /* keep previous status */ }
  }, []);

  const update = useCallback((fn: (current: AppState) => AppState) => {
    setState((current) => (current ? fn(current) : current));
  }, []);

  const now = new Date();
  const today = localDateKey(now);
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [plannerLog, setPlannerLog] = useState<Array<{ id: string; role: 'user' | 'assistant'; text: string }>>([]);
  const [quiz, setQuiz] = useState<{ set: QuizSet; fromTaskId?: string } | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);

  /* ------------------------------- AI planner ------------------------------- */
  const sendPlannerRequest = async (textArg?: string) => {
    const text = (textArg ?? aiText).trim();
    if (!text || !state || aiBusy) return;
    setAiText('');
    setAiBusy(true);
    setPlannerLog((prev) => [...prev, { id: uid(), role: 'user' as const, text }].slice(-6));
    try {
      const result = await requestPlannerPlan(text, state, new Date());
      setState(result.state);
      setPlannerLog((prev) => [...prev, { id: uid(), role: 'assistant' as const, text: result.reply }].slice(-6));
    } catch (error) {
      setPlannerLog((prev) => [...prev, { id: uid(), role: 'assistant' as const, text: error instanceof Error ? error.message : 'I could not plan that — try “busy 4–6 pm today” or “physics exam next Friday”.' }].slice(-6));
    } finally {
      setAiBusy(false);
    }
  };

  const todayTasks = useMemo(() => (state ? state.tasks.filter((task) => task.date === today).sort((a, b) => a.start.localeCompare(b.start)) : []), [state, today]);
  const doneToday = todayTasks.filter((task) => task.completed).length;
  const streak = state ? getStudyStreak(state.logs) : 0;
  const upcomingExams = state ? [...state.examEvents].filter((exam) => exam.date >= today).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const nextExam = upcomingExams[0];
  const nextUp = state ? nextUpTask(state, now) : undefined;

  const chips = state ? [
    'Busy 4–6 pm today',
    `${state.subjects.find((s) => s.id === 'physical-science')?.name ?? state.subjects[0]?.name ?? 'Science'} exam next Friday`,
    'Plan tomorrow',
    'Free after 6 pm',
  ] : [];

  /* --------------------------------- tasks ---------------------------------- */
  const launchQuizForTask = async (task: PlannedTask, fromState: AppState) => {
    const subject = fromState.subjects.find((item) => item.id === task.subjectId);
    if (!subject) return;
    if (!gemma.available || !gemma.loaded) {
      if (subject.id === 'math') {
        setQuiz({ set: sampleMathQuiz(), fromTaskId: task.id });
        return;
      }
      flash('Block done! Load a Gemma model in You → AI model to auto-generate the quiz for this chapter.');
      return;
    }
    if (quizLoading) return;
    setQuizLoading(true);
    try {
      const set = await generateQuestionSet({
        state: fromState, subjectId: subject.id, ...(task.chapterId ? { chapterId: task.chapterId } : {}),
        questionCount: 3, mode: 'practice', kinds: ['mcq'],
      });
      setState((cur) => (cur ? { ...cur, quizzes: [set, ...cur.quizzes].slice(0, 30) } : cur));
      setQuiz({ set, fromTaskId: task.id });
    } catch (error) {
      flash(`Quiz could not be generated: ${error instanceof Error ? error.message : 'model error'}`);
    } finally {
      setQuizLoading(false);
    }
  };

  const toggleTask = (task: PlannedTask) => {
    if (!state) return;
    if (task.completed) {
      update((cur) => ({ ...cur, tasks: cur.tasks.map((item) => (item.id === task.id ? { ...item, completed: false } : item)) }));
      return;
    }
    const nextState: AppState = {
      ...state,
      tasks: state.tasks.map((item) => (item.id === task.id ? { ...item, completed: true } : item)),
      logs: [...state.logs, { id: uid(), date: task.date, subjectId: task.subjectId, ...(task.chapterId ? { chapterId: task.chapterId } : {}), minutes: task.durationMinutes, source: task.kind === 'mock' ? 'mock' : 'focus' }],
    };
    setState(nextState);
    if (task.autoQuiz) void launchQuizForTask(task, nextState);
  };

  const finishQuiz = (set: QuizSet, answers: Record<string, string>) => {
    const graded = gradeObjectiveAnswers(set.questions, answers);
    update((cur) => ({
      ...cur,
      attempts: [{
        id: uid(), quizId: set.id, title: set.title, subjectId: set.subjectId,
        startedAt: new Date().toISOString(), submittedAt: new Date().toISOString(), answers,
        objectiveCorrect: graded.correct, objectiveTotal: graded.total, writtenPending: 0,
        totalMarks: graded.maxMarks, awardedMarks: graded.marks, mode: 'practice' as const,
      }, ...cur.attempts].slice(0, 40),
      logs: [...cur.logs, { id: uid(), date: localDateKey(new Date()), subjectId: set.subjectId, minutes: Math.max(2, set.questions.length * 2), correct: graded.correct, total: graded.total, source: 'practice' }],
    }));
    flash(`Quiz done — ${graded.correct} of ${graded.total} correct.`);
  };

  /* ---------------------------------- plan ---------------------------------- */
  const addBusy = (title: string, date: string, start: string, end: string) => {
    if (!state) return;
    if (!title.trim() || !date || !start || !end || end <= start) { flash('Fill a label, date, start and end time (end after start).'); return; }
    const block: BusyBlock = { id: uid(), title: title.trim(), date, start, end };
    const withBlock: AppState = { ...state, busyBlocks: [...state.busyBlocks, block] };
    const res = applyPlannerRequest(withBlock, { busy: [], exams: [], planDays: [date], source: 'rules' }, new Date());
    setState(res.state);
    flash(res.reply);
  };

  const addExam = (subjectId: string, date: string, title: string) => {
    if (!state || !date) { flash('Pick an exam date first.'); return; }
    const subject = state.subjects.find((item) => item.id === subjectId);
    const exam: ExamEvent = { id: uid(), subjectId, title: title.trim() || (subject ? `${subject.name} exam` : 'Exam'), date };
    if (state.examEvents.some((item) => item.date === date && item.subjectId === subjectId)) { flash('That exam is already in your plan.'); return; }
    const withExam: AppState = { ...state, examEvents: [...state.examEvents, exam] };
    const days = Math.max(1, Math.min(7, daysUntilKey(date, new Date()) + 1));
    const planDays = Array.from({ length: days }, (_, index) => localDateKey(addDays(new Date(), index)));
    const res = applyPlannerRequest(withExam, { busy: [], exams: [], planDays, source: 'rules' }, new Date());
    setState(res.state);
    flash(res.reply);
  };

  const removeExam = (id: string) => update((cur) => ({ ...cur, examEvents: cur.examEvents.filter((exam) => exam.id !== id) }));
  const removeBusy = (id: string) => update((cur) => ({ ...cur, busyBlocks: cur.busyBlocks.filter((block) => block.id !== id) }));

  const rebuildNextWeek = () => {
    if (!state) return;
    const res = rebuildWeek(state, new Date());
    setState(res.state);
    flash(res.reply);
  };

  /* --------------------------------- study ---------------------------------- */
  const [quizSubjectId, setQuizSubjectId] = useState('math');
  const [quizCount, setQuizCount] = useState(5);
  const [studyBusy, setStudyBusy] = useState(false);
  const [studyError, setStudyError] = useState<string | null>(null);
  const [studyPane, setStudyPane] = useState<'quiz' | 'tutor'>('quiz');
  const [tutorText, setTutorText] = useState('');
  const [tutorImage, setTutorImage] = useState<{ name: string; dataUrl: string } | null>(null);
  const [tutorBusy, setTutorBusy] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (state && !state.subjects.some((subject) => subject.id === quizSubjectId)) {
      setQuizSubjectId(state.subjects[0]?.id ?? '');
    }
  }, [state, quizSubjectId]);

  const makeQuiz = async () => {
    if (!state) return;
    if (!gemma.available || !gemma.loaded) {
      setStudyError('Auto quizzes need the on-device Gemma model. You can try the built-in sample quiz below, or load a model in You → AI model.');
      return;
    }
    setStudyError(null);
    setStudyBusy(true);
    try {
      const set = await generateQuestionSet({ state, subjectId: quizSubjectId, questionCount: quizCount, mode: 'practice', kinds: ['mcq'] });
      setState((cur) => (cur ? { ...cur, quizzes: [set, ...cur.quizzes].slice(0, 30) } : cur));
      setQuiz({ set });
    } catch (error) {
      setStudyError(error instanceof Error ? error.message : 'Could not generate questions.');
    } finally {
      setStudyBusy(false);
    }
  };

  const startExamMock = async (exam: ExamEvent) => {
    if (!state) return;
    if (!gemma.available || !gemma.loaded) { setStudyError('Mock tests need the on-device Gemma model. Load a model in You → AI model.'); return; }
    const subjectId = exam.subjectId || state.subjects[0]?.id;
    if (!subjectId) return;
    setStudyError(null);
    setStudyBusy(true);
    try {
      const set = await generateQuestionSet({ state, subjectId, questionCount: 10, mode: 'mock', kinds: ['mcq'] });
      setState((cur) => (cur ? { ...cur, quizzes: [set, ...cur.quizzes].slice(0, 30) } : cur));
      setQuiz({ set });
    } catch (error) {
      setStudyError(error instanceof Error ? error.message : 'Could not generate the mock test.');
    } finally {
      setStudyBusy(false);
    }
  };

  const pickTutorImage = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageToBase64(file);
      setTutorImage({ name: file.name || 'image', dataUrl });
    } catch {
      flash('That image could not be read. Try a JPG or PNG photo.');
    }
  };

  const sendTutor = async () => {
    if (!state) return;
    const question = tutorText.trim();
    if ((!question && !tutorImage) || tutorBusy) return;
    if (!gemma.available || !gemma.loaded) { flash('Load a Gemma model in You → AI model to chat with the tutor.'); return; }
    const prompt = question || 'Explain what is in this image and how it helps my studies.';
    const system = tutorImage ? `${tutorSystemInstruction}\n${imageTutorNote}` : tutorSystemInstruction;
    const attachment = tutorImage;
    const userMessage: ChatMessage = { id: uid(), role: 'user', text: question || '[Image attached]', createdAt: new Date().toISOString() };
    setTutorText('');
    setTutorImage(null);
    setTutorBusy(true);
    update((cur) => ({ ...cur, chat: [...cur.chat, userMessage].slice(-40) }));
    try {
      const reply = await askLocalGemma(prompt, system, 800, attachment?.dataUrl);
      update((cur) => ({ ...cur, chat: [...cur.chat, { id: uid(), role: 'assistant' as const, text: reply, createdAt: new Date().toISOString() }].slice(-40) }));
    } catch (error) {
      update((cur) => ({ ...cur, chat: [...cur.chat, { id: uid(), role: 'assistant' as const, text: error instanceof Error ? error.message : 'The model could not answer. Try again.', createdAt: new Date().toISOString() }].slice(-40) }));
    } finally {
      setTutorBusy(false);
    }
  };

  /* ---------------------------------- you ----------------------------------- */
  const [profileDraft, setProfileDraft] = useState({ studentName: '', candidate: '', examDate: '', language: 'Mixed' as AppState['profile']['language'] });
  useEffect(() => {
    if (!state) return;
    setProfileDraft({
      studentName: state.profile.studentName === 'Student' ? '' : state.profile.studentName,
      candidate: state.profile.className,
      examDate: state.profile.examDate,
      language: state.profile.language,
    });
  }, [state?.profile.studentName, state?.profile.className, state?.profile.examDate, state?.profile.language]);

  const saveProfile = () => {
    update((cur) => ({ ...cur, onboardingComplete: true, profile: { ...cur.profile, studentName: profileDraft.studentName.trim() || 'Student', className: profileDraft.candidate.trim() || 'Class 10', examDate: profileDraft.examDate, language: profileDraft.language } }));
    flash('Profile saved.');
  };

  const setWindow = (id: string, field: 'start' | 'end', value: string) => {
    update((cur) => ({ ...cur, profile: { ...cur.profile, studyWindows: cur.profile.studyWindows.map((window) => (window.id === id ? { ...window, [field]: value } : window)) } }));
  };
  const addWindow = () => {
    update((cur) => ({ ...cur, profile: { ...cur.profile, studyWindows: [...cur.profile.studyWindows, { id: `window-${uid()}`, start: '16:00', end: '18:00', label: 'Study time', days: [0, 1, 2, 3, 4, 5, 6] }] } }));
  };
  const removeWindow = (id: string) => update((cur) => ({ ...cur, profile: { ...cur.profile, studyWindows: cur.profile.studyWindows.filter((window) => window.id !== id) } }));

  const importModel = async () => {
    try {
      const imported = await importLocalGemmaModel();
      flash(`Imported ${imported.modelName}. Tap “Load model” to start it.`);
      await refreshGemma();
    } catch (error) { flash(error instanceof Error ? error.message : 'Could not import the model.'); }
  };
  const loadModel = async () => {
    try { setGemma({ available: true, loaded: false, message: 'Loading the local model…' }); const status = await loadLocalGemmaModel(); setGemma(status); flash(status.loaded ? 'Gemma is ready for offline planning and chat.' : status.message ?? 'Model did not load.'); }
    catch (error) { await refreshGemma(); flash(error instanceof Error ? error.message : 'Could not load the model.'); }
  };
  const unloadModel = async () => {
    try { const status = await unloadLocalGemmaModel(); setGemma(status); flash('Model unloaded. The offline planner still works.'); }
    catch (error) { flash(error instanceof Error ? error.message : 'Could not unload the model.'); }
  };

  const exportData = async () => {
    if (!state) return;
    try { await exportBackup(state); flash('Backup file exported.'); } catch (error) { flash(error instanceof Error ? error.message : 'Export failed.'); }
  };
  const importData = async (file: File | null) => {
    if (!file) return;
    try { const imported = await importBackup(file); setState(imported); flash('Backup restored.'); } catch (error) { flash(error instanceof Error ? error.message : 'Import failed.'); }
  };

  if (!loaded || !state) {
    return <div className="simple-root"><div className="simple-loading"><LoaderCircle className="spin" size={22} /> Opening PrepOS…</div></div>;
  }

  const firstName = state.profile.studentName === 'Student' ? '' : state.profile.studentName.split(' ')[0];
  const days = Array.from({ length: 7 }, (_, index) => localDateKey(addDays(new Date(), index)));
  const recentChat = state.chat.slice(-30);
  const nextExamLine = nextExam
    ? `${nextExam.title} · ${formatDayHuman(nextExam.date)}`
    : state.profile.examDate && state.profile.examDate >= today
      ? `${state.profile.board} ${state.profile.className} exam · ${formatDayHuman(state.profile.examDate)}`
      : null;
  const nextExamLeft = nextExam ? daysUntilKey(nextExam.date, now) : state.profile.examDate ? daysUntilKey(state.profile.examDate, now) : null;

  return (
    <div className="simple-root">
      <div className="simple-shell">
        <header className="simple-top">
          <div>
            <div className="s-brand">PrepOS</div>
            <div className="s-date">{new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(now)}</div>
          </div>
          <button type="button" className={`s-ai-pill ${gemma.available && gemma.loaded ? 'ready' : ''}`} onClick={() => setTab('you')}>
            <span className="s-ai-dot" />
            {gemma.available && gemma.loaded ? 'Gemma ready' : 'Offline planner'}
          </button>
        </header>

        {/* ------------------------------- TODAY ------------------------------- */}
        {tab === 'today' && (
          <main>
            <section className="s-hero">
              <div className="s-hero-top">
                <span className="s-eyebrow">{greetingFor(now)}{firstName ? `, ${firstName}` : ''}</span>
                {streak > 0 && <span className="s-streak"><Flame size={13} /> {streak}-day streak</span>}
              </div>
              <h1>Let’s plan your day.</h1>
              <p>Tell me what you’re doing or what exam is coming — I’ll fit the study time around it.</p>
              <div className="s-ask">
                <textarea
                  value={aiText}
                  onChange={(event) => setAiText(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendPlannerRequest(); } }}
                  rows={2}
                  placeholder="e.g. I’m busy from 4 to 6 pm today, or Physics exam next Friday"
                  aria-label="Tell the planner about your day"
                />
                <button type="button" className="s-send" onClick={() => void sendPlannerRequest()} disabled={aiBusy || !aiText.trim()} aria-label="Plan it">
                  {aiBusy ? <LoaderCircle className="spin" size={18} /> : <Send size={17} />}
                </button>
              </div>
              <div className="s-chips">
                {chips.map((chip) => (
                  <button key={chip} type="button" className="s-chip" onClick={() => void sendPlannerRequest(chip)} disabled={aiBusy}>{chip}</button>
                ))}
              </div>
              {plannerLog.length > 0 && (
                <div className="s-planner-log">
                  {plannerLog.map((entry) => (
                    <div key={entry.id} className={`s-planner-msg ${entry.role}`}>
                      {entry.role === 'assistant' && <Sparkles size={14} />}
                      <span>{entry.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {nextExamLine && (
              <section className="s-card s-exam-card">
                <div className="s-exam-icon"><GraduationCap size={20} /></div>
                <div className="s-exam-copy">
                  <strong>{nextExamLine}</strong>
                  <span>{nextExamLeft !== null ? (nextExamLeft <= 0 ? 'Today — you’ve got this' : `${nextExamLeft} day${nextExamLeft === 1 ? '' : 's'} away`) : ''}</span>
                </div>
                <button type="button" className="s-link" onClick={() => setTab('plan')}>View plan <ChevronRight size={15} /></button>
              </section>
            )}

            <section className="s-section-head">
              <h2>Today’s blocks</h2>
              {todayTasks.length > 0 && <span className="s-count">{doneToday}/{todayTasks.length} done</span>}
            </section>

            {todayTasks.length === 0 ? (
              <section className="s-card s-empty">
                <div className="s-empty-icon"><CalendarDays size={22} /></div>
                <strong>No plan for today yet</strong>
                <p>Ask the planner above, or build today’s blocks around your study hours.</p>
                <button type="button" className="s-btn primary" onClick={() => void sendPlannerRequest('Plan today')} disabled={aiBusy}>
                  <Sparkles size={16} /> Plan today for me
                </button>
              </section>
            ) : (
              <div className="s-blocks">
                {todayTasks.map((task) => {
                  const subject = state.subjects.find((item) => item.id === task.subjectId);
                  const isNext = nextUp?.id === task.id;
                  return (
                    <div key={task.id} className={`s-block ${task.completed ? 'done' : ''} ${isNext ? 'next' : ''}`}>
                      <button type="button" className="s-check" onClick={() => toggleTask(task)} aria-label={task.completed ? 'Mark not done' : 'Mark done'}>
                        {task.completed && <Check size={14} />}
                      </button>
                      <div className="s-block-main">
                        <div className="s-block-title">
                          {isNext && !task.completed && <span className="s-now">Next</span>}
                          <strong>{task.title}</strong>
                        </div>
                        <div className="s-block-meta">
                          <span className="s-dot" style={{ background: subject?.color ?? '#4b5ee4' }} />
                          {subject?.name ?? 'Study'} · {formatTime12(task.start)}–{formatTime12(task.end)}
                          {task.autoQuiz && <span className="s-quiz-tag"><ListChecks size={12} /> quiz after</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {todayTasks.length > 0 && (
              <div className="s-actions-row">
                <button type="button" className="s-btn soft" onClick={() => setTab('plan')}><CalendarDays size={16} /> See the week</button>
                <button type="button" className="s-btn soft" onClick={() => setTab('study')}><BookOpen size={16} /> Study &amp; quiz</button>
              </div>
            )}
          </main>
        )}

        {/* -------------------------------- PLAN -------------------------------- */}
        {tab === 'plan' && (
          <main>
            <section className="s-section-head">
              <h2>Next seven days</h2>
              <button type="button" className="s-link" onClick={rebuildNextWeek}><RotateCw size={14} /> Rebuild plan</button>
            </section>

            <div className="s-days">
              {days.map((day) => {
                const dayTasks = state.tasks.filter((task) => task.date === day).sort((a, b) => a.start.localeCompare(b.start));
                const dayExams = state.examEvents.filter((exam) => exam.date === day);
                const dayBusy = state.busyBlocks.filter((block) => block.date === day);
                return (
                  <section key={day} className={`s-card s-day ${day === today ? 'today' : ''}`}>
                    <div className="s-day-head">
                      <div>
                        <strong>{dayLabel(day, now)}</strong>
                        {(day === today || day === days[1]) && <span>{formatDayHuman(day)}</span>}
                      </div>
                      {dayExams.map((exam) => <span key={exam.id} className="s-badge exam"><GraduationCap size={12} /> {exam.title}</span>)}
                      {dayBusy.map((block) => <span key={block.id} className="s-badge busy"><Clock size={12} /> {block.title} {formatTime12(block.start)}–{formatTime12(block.end)}</span>)}
                    </div>
                    {dayTasks.length === 0 ? (
                      <p className="s-day-empty">No blocks planned.</p>
                    ) : (
                      <ul className="s-day-list">
                        {dayTasks.map((task) => {
                          const subject = state.subjects.find((item) => item.id === task.subjectId);
                          return (
                            <li key={task.id} className={task.completed ? 'done' : ''}>
                              <button type="button" className="s-check small" onClick={() => toggleTask(task)} aria-label={task.completed ? 'Mark not done' : 'Mark done'}>
                                {task.completed && <Check size={12} />}
                              </button>
                              <span className="s-dot" style={{ background: subject?.color ?? '#4b5ee4' }} />
                              <span className="s-day-task-title">{task.title}</span>
                              <span className="s-day-task-time">{formatTime12(task.start)}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>

            <section className="s-card">
              <h2 className="s-card-title"><GraduationCap size={17} /> Exams</h2>
              {upcomingExams.length === 0 && <p className="s-muted">No exams added yet. Add one and PrepOS builds a plan around it.</p>}
              <ul className="s-manage-list">
                {upcomingExams.map((exam) => {
                  const left = daysUntilKey(exam.date, now);
                  return (
                    <li key={exam.id}>
                      <div><strong>{exam.title}</strong><span>{formatDayHuman(exam.date)} · {left <= 0 ? 'today' : `${left} day${left === 1 ? '' : 's'} away`}</span></div>
                      <button type="button" className="s-icon-btn" onClick={() => removeExam(exam.id)} aria-label={`Remove ${exam.title}`}><Trash2 size={15} /></button>
                    </li>
                  );
                })}
              </ul>
              <ExamForm subjects={state.subjects} onAdd={addExam} />
            </section>

            <section className="s-card">
              <h2 className="s-card-title"><Clock size={17} /> Busy times</h2>
              {state.busyBlocks.length === 0 && <p className="s-muted">Add a class, tuition or outing and the plan is rebuilt around it.</p>}
              <ul className="s-manage-list">
                {[...state.busyBlocks].sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`)).map((block) => (
                  <li key={block.id}>
                    <div><strong>{block.title}</strong><span>{block.date ? formatDayHuman(block.date) : 'Weekly'} · {formatTime12(block.start)}–{formatTime12(block.end)}</span></div>
                    <button type="button" className="s-icon-btn" onClick={() => removeBusy(block.id)} aria-label={`Remove ${block.title}`}><Trash2 size={15} /></button>
                  </li>
                ))}
              </ul>
              <BusyForm onAdd={addBusy} today={today} />
            </section>
          </main>
        )}

        {/* -------------------------------- STUDY ------------------------------- */}
        {tab === 'study' && (
          <main>
            <div className="s-segmented" role="tablist" aria-label="Study tools">
              <button type="button" role="tab" aria-selected={studyPane === 'quiz'} className={studyPane === 'quiz' ? 'active' : ''} onClick={() => setStudyPane('quiz')}><ListChecks size={15} /> Quiz</button>
              <button type="button" role="tab" aria-selected={studyPane === 'tutor'} className={studyPane === 'tutor' ? 'active' : ''} onClick={() => setStudyPane('tutor')}><BrainCircuit size={15} /> Tutor</button>
            </div>

            {studyPane === 'quiz' && (
              <>
                <section className="s-card">
                  <h2 className="s-card-title"><Sparkles size={17} /> Quick quiz</h2>
                  <p className="s-muted">Generate a short check from your chapters. The local model makes the questions; the built-in sample works without it.</p>
                  <div className="s-form-row">
                    <label className="s-field">Subject
                      <select value={quizSubjectId} onChange={(event) => setQuizSubjectId(event.target.value)}>
                        {state.subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                      </select>
                    </label>
                    <div className="s-field">Questions
                      <div className="s-count-pills">
                        {[3, 5, 10].map((count) => (
                          <button key={count} type="button" className={quizCount === count ? 'active' : ''} onClick={() => setQuizCount(count)}>{count}</button>
                        ))}
                      </div>
                    </div>
                  </div>
                  {studyError && <div className="s-note warn"><CircleAlert size={15} /><span>{studyError}</span></div>}
                  <div className="s-actions-row">
                    <button type="button" className="s-btn primary" onClick={() => void makeQuiz()} disabled={studyBusy || quizLoading}>
                      {(studyBusy || quizLoading) ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />} Generate quiz
                    </button>
                    <button type="button" className="s-btn soft" onClick={() => setQuiz({ set: sampleMathQuiz() })}>Sample quiz</button>
                  </div>
                  {upcomingExams.length > 0 && (
                    <div className="s-exam-mocks">
                      <div className="s-mini-label">Mock tests from your exams</div>
                      {upcomingExams.map((exam) => (
                        <button key={exam.id} type="button" className="s-mock-row" onClick={() => void startExamMock(exam)} disabled={studyBusy}>
                          <span><GraduationCap size={15} /> {exam.title} · {formatDayHuman(exam.date)}</span>
                          <ChevronRight size={15} />
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {state.attempts.length > 0 && (
                  <section className="s-card">
                    <h2 className="s-card-title">Recent quizzes</h2>
                    <ul className="s-manage-list">
                      {state.attempts.slice(0, 5).map((attempt) => (
                        <li key={attempt.id}>
                          <div><strong>{attempt.title}</strong><span>{new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(attempt.submittedAt))}</span></div>
                          <span className="s-score">{attempt.objectiveCorrect}/{attempt.objectiveTotal}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}

            {studyPane === 'tutor' && (
              <section className="s-card s-tutor">
                <h2 className="s-card-title"><BrainCircuit size={17} /> Ask the offline tutor</h2>
                {!(gemma.available && gemma.loaded) && (
                  <div className="s-note">
                    <CircleAlert size={15} />
                    <span>Chat and image questions need the on-device Gemma model. <button type="button" className="s-link inline" onClick={() => setTab('you')}>Load a model</button></span>
                  </div>
                )}
                <div className="s-chat">
                  {recentChat.length === 0 && <p className="s-muted center">Ask a doubt, or attach a photo of a textbook page or question and ask about it.</p>}
                  {recentChat.map((message) => (
                    <div key={message.id} className={`s-bubble ${message.role}`}>{message.text}</div>
                  ))}
                  {tutorBusy && <div className="s-bubble assistant typing"><LoaderCircle className="spin" size={14} /> Thinking…</div>}
                </div>
                {tutorImage && (
                  <div className="s-image-preview">
                    <img src={tutorImage.dataUrl} alt="Attached" />
                    <span>{tutorImage.name}</span>
                    <button type="button" className="s-icon-btn" onClick={() => setTutorImage(null)} aria-label="Remove image"><X size={14} /></button>
                  </div>
                )}
                <div className="s-tutor-input">
                  <button type="button" className="s-attach" onClick={() => imageInputRef.current?.click()} aria-label="Attach an image" disabled={tutorBusy}><ImageIcon size={18} /></button>
                  <input ref={imageInputRef} type="file" accept="image/*" hidden onChange={(event) => { void pickTutorImage(event.target.files?.[0] ?? null); event.target.value = ''; }} />
                  <textarea
                    rows={1}
                    value={tutorText}
                    onChange={(event) => setTutorText(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendTutor(); } }}
                    placeholder="Ask a question…"
                    aria-label="Ask the tutor"
                  />
                  <button type="button" className="s-send" onClick={() => void sendTutor()} disabled={tutorBusy || (!tutorText.trim() && !tutorImage) || !(gemma.available && gemma.loaded)} aria-label="Send"><Send size={16} /></button>
                </div>
                <p className="s-tiny">Gemma 4 E2B-IT runs on this device. Nothing leaves your phone.</p>
              </section>
            )}
          </main>
        )}

        {/* --------------------------------- YOU -------------------------------- */}
        {tab === 'you' && (
          <main>
            <section className="s-card">
              <h2 className="s-card-title"><UserRound size={17} /> You</h2>
              <div className="s-form-grid">
                <label className="s-field">Your name
                  <input value={profileDraft.studentName} onChange={(event) => setProfileDraft({ ...profileDraft, studentName: event.target.value })} placeholder="Student" />
                </label>
                <label className="s-field">Class
                  <input value={profileDraft.candidate} onChange={(event) => setProfileDraft({ ...profileDraft, candidate: event.target.value })} placeholder="Class 10" />
                </label>
                <label className="s-field">Main exam date
                  <input type="date" value={profileDraft.examDate} onChange={(event) => setProfileDraft({ ...profileDraft, examDate: event.target.value })} />
                </label>
                <label className="s-field">Language
                  <select value={profileDraft.language} onChange={(event) => setProfileDraft({ ...profileDraft, language: event.target.value as AppState['profile']['language'] })}>
                    <option>Mixed</option><option>English</option><option>বাংলা</option>
                  </select>
                </label>
              </div>
              <div className="s-actions-row"><button type="button" className="s-btn primary" onClick={saveProfile}>Save profile</button></div>
            </section>

            <section className="s-card">
              <h2 className="s-card-title"><Clock size={17} /> When can you study?</h2>
              <p className="s-muted">Plans only go inside these windows. Busy times you tell the planner are taken out of them.</p>
              <div className="s-windows">
                {state.profile.studyWindows.map((window) => (
                  <div key={window.id} className="s-window-row">
                    <input type="time" value={window.start} onChange={(event) => setWindow(window.id, 'start', event.target.value)} aria-label="Start time" />
                    <span>to</span>
                    <input type="time" value={window.end} onChange={(event) => setWindow(window.id, 'end', event.target.value)} aria-label="End time" />
                    <button type="button" className="s-icon-btn" onClick={() => removeWindow(window.id)} aria-label="Remove window"><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
              <div className="s-actions-row">
                <button type="button" className="s-btn soft" onClick={addWindow}><Plus size={15} /> Add a window</button>
                <button type="button" className="s-btn soft" onClick={rebuildNextWeek}><RotateCw size={15} /> Rebuild plan</button>
              </div>
            </section>

            <section className="s-card">
              <h2 className="s-card-title"><BrainCircuit size={17} /> AI model</h2>
              <p className="s-muted">
                Recommended: <strong>Gemma 4 E2B-IT</strong> — a Gemma 4 model with image input, used for free-text planning, quizzes, the tutor and photo questions. The planner, schedule and progress work fully offline without it.
              </p>
              <div className={`s-model-status ${gemma.available && gemma.loaded ? 'ready' : ''}`}>
                <span className="s-ai-dot" />
                <div>
                  <strong>{gemma.available && gemma.loaded ? `Loaded: ${gemma.modelName ?? 'local model'}` : 'No model loaded'}</strong>
                  <span>{gemma.message ?? (gemma.available ? 'Pick a .litertlm file, then load it.' : 'Importing a model works in the Android app; this web preview has no on-device model.')}</span>
                </div>
              </div>
              <div className="s-actions-row">
                <button type="button" className="s-btn soft" onClick={() => void importModel()}><Upload size={15} /> Import .litertlm</button>
                <button type="button" className="s-btn primary" onClick={() => void loadModel()} disabled={!gemma.available}><Sparkles size={15} /> Load model</button>
                {gemma.available && gemma.loaded && <button type="button" className="s-btn ghost" onClick={() => void unloadModel()}>Unload</button>}
              </div>
            </section>

            <section className="s-card">
              <h2 className="s-card-title"><Download size={17} /> Backup</h2>
              <p className="s-muted">Everything stays on this device. Export a copy you can restore later.</p>
              <div className="s-actions-row">
                <button type="button" className="s-btn soft" onClick={() => void exportData()}><Download size={15} /> Export backup</button>
                <label className="s-btn soft"><Upload size={15} /> Import backup
                  <input type="file" accept="application/json,.json" hidden onChange={(event) => { void importData(event.target.files?.[0] ?? null); event.target.value = ''; }} />
                </label>
              </div>
            </section>

            <section className="s-card s-more">
              <button type="button" className="s-classic-link" onClick={onOpenClassic}>
                <span><strong>Open the detailed workspace</strong><small>Full planner, practice library, flashcards, notes and academy tools</small></span>
                <ArrowUpRight size={18} />
              </button>
            </section>
            <p className="s-footer">PrepOS · offline-first study workspace</p>
          </main>
        )}
      </div>

      {toast && <div className="s-toast" role="status">{toast}</div>}

      <nav className="simple-nav" aria-label="Main">
        <button type="button" className={tab === 'today' ? 'active' : ''} onClick={() => setTab('today')}><Home size={19} /><span>Today</span></button>
        <button type="button" className={tab === 'plan' ? 'active' : ''} onClick={() => setTab('plan')}><CalendarDays size={19} /><span>Plan</span></button>
        <button type="button" className={tab === 'study' ? 'active' : ''} onClick={() => setTab('study')}><BookOpen size={19} /><span>Study</span></button>
        <button type="button" className={tab === 'you' ? 'active' : ''} onClick={() => setTab('you')}><UserRound size={19} /><span>You</span></button>
      </nav>

      {quiz && <SimpleQuiz set={quiz.set} onClose={() => setQuiz(null)} onFinish={(answers) => finishQuiz(quiz.set, answers)} />}
    </div>
  );
}

/* ------------------------------- small forms ------------------------------- */

function ExamForm({ subjects, onAdd }: { subjects: Subject[]; onAdd: (subjectId: string, date: string, title: string) => void }) {
  const [subjectId, setSubjectId] = useState('');
  const [date, setDate] = useState(localDateKey(addDays(new Date(), 7)));
  const [title, setTitle] = useState('');
  return (
    <div className="s-inline-form">
      <label className="s-field">Subject
        <select value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>
          <option value="">Any subject</option>
          {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
        </select>
      </label>
      <label className="s-field">Date
        <input type="date" value={date} min={localDateKey(new Date())} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="s-field">Label (optional)
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Unit test" />
      </label>
      <button type="button" className="s-btn primary" onClick={() => { onAdd(subjectId, date, title); setTitle(''); }}><Plus size={15} /> Add exam</button>
    </div>
  );
}

function BusyForm({ onAdd, today }: { onAdd: (title: string, date: string, start: string, end: string) => void; today: string }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today);
  const [start, setStart] = useState('16:00');
  const [end, setEnd] = useState('18:00');
  return (
    <div className="s-inline-form">
      <label className="s-field">What
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Class, tuition, outing…" />
      </label>
      <label className="s-field">Day
        <input type="date" value={date} min={today} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="s-field">From
        <input type="time" value={start} onChange={(event) => setStart(event.target.value)} />
      </label>
      <label className="s-field">To
        <input type="time" value={end} onChange={(event) => setEnd(event.target.value)} />
      </label>
      <button type="button" className="s-btn primary" onClick={() => { onAdd(title, date, start, end); setTitle(''); }}><Plus size={15} /> Add busy time</button>
    </div>
  );
}

/* ------------------------------- quiz runner ------------------------------- */

function SimpleQuiz({ set, onFinish, onClose }: { set: QuizSet; onFinish: (answers: Record<string, string>) => void; onClose: () => void }) {
  const questions = useMemo(() => set.questions.filter((question) => question.kind === 'mcq' && question.options.length > 0), [set]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<'taking' | 'result'>('taking');
  const question = questions[index];
  const selected = question ? answers[question.id] : undefined;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onClose(); return; }
      if (phase === 'taking' && question && /^[1-4]$/.test(event.key)) {
        const choice = Number(event.key) - 1;
        if (selected === undefined && choice < question.options.length) { event.preventDefault(); setAnswers((prev) => ({ ...prev, [question.id]: String(choice) })); }
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (phase === 'result') { onFinish(answers); onClose(); return; }
        if (selected === undefined) return;
        if (index + 1 < questions.length) setIndex(index + 1);
        else { setPhase('result'); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answers, index, onClose, onFinish, phase, question, questions.length, selected]);

  if (!questions.length) {
    return <div className="s-modal-backdrop"><div className="s-modal"><p className="s-muted">This quiz has no multiple-choice questions.</p><button type="button" className="s-btn primary" onClick={onClose}>Close</button></div></div>;
  }

  const graded = phase === 'result' ? gradeObjectiveAnswers(questions, answers) : null;

  return (
    <div className="s-modal-backdrop" role="dialog" aria-modal="true" aria-label={set.title}>
      <div className="s-modal">
        <div className="s-modal-head">
          <div>
            <span className="s-eyebrow">{set.title}</span>
            <strong>{phase === 'taking' ? `Question ${index + 1} of ${questions.length}` : 'Quiz complete'}</strong>
          </div>
          <button type="button" className="s-icon-btn" onClick={onClose} aria-label="Close quiz"><X size={18} /></button>
        </div>
        <div className="s-quiz-progress"><div style={{ width: `${phase === 'result' ? 100 : ((index + 1) / questions.length) * 100}%` }} /></div>

        {phase === 'taking' && question && (
          <div className="s-quiz-body">
            <h3 className="s-quiz-prompt">{question.prompt}</h3>
            <div className="s-quiz-options">
              {question.options.map((option, optionIndex) => {
                const isChosen = selected === String(optionIndex);
                const revealed = selected !== undefined;
                const isCorrect = question.correctIndex === optionIndex;
                return (
                  <button
                    key={`${optionIndex}-${option}`}
                    type="button"
                    className={`s-quiz-option ${revealed && isCorrect ? 'correct' : ''} ${isChosen && revealed && !isCorrect ? 'wrong' : ''}`}
                    disabled={revealed}
                    onClick={() => setAnswers((prev) => ({ ...prev, [question.id]: String(optionIndex) }))}
                  >
                    <span className="s-option-letter">{String.fromCharCode(65 + optionIndex)}</span>
                    <span className="s-option-text">{option}</span>
                    {revealed && isCorrect && <Check size={16} />}
                    {isChosen && revealed && !isCorrect && <X size={16} />}
                  </button>
                );
              })}
            </div>
            {selected !== undefined && (
              <div className={`s-quiz-explain ${Number(selected) === question.correctIndex ? 'ok' : 'no'}`}>
                <strong>{Number(selected) === question.correctIndex ? 'Correct' : 'Not quite'}</strong>
                <p>{question.explanation}</p>
              </div>
            )}
            {selected !== undefined && (
              <button type="button" className="s-btn primary full" onClick={() => { if (index + 1 < questions.length) setIndex(index + 1); else setPhase('result'); }}>
                {index + 1 < questions.length ? 'Next question' : 'See result'} <ChevronRight size={16} />
              </button>
            )}
          </div>
        )}

        {phase === 'result' && graded && (
          <div className="s-quiz-body">
            <div className="s-result">
              <strong>{graded.correct}/{graded.total}</strong>
              <span>{graded.correct === graded.total ? 'Perfect score!' : graded.correct >= graded.total / 2 ? 'Good work — review the ones you missed.' : 'Keep practising — try another quick quiz.'}</span>
            </div>
            <ul className="s-result-list">
              {questions.map((item) => {
                const chosen = answers[item.id];
                const right = chosen !== undefined && Number(chosen) === item.correctIndex;
                return (
                  <li key={item.id} className={right ? 'ok' : 'no'}>
                    {right ? <Check size={14} /> : <X size={14} />}
                    <span>{item.prompt}</span>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="s-btn primary full" onClick={() => { onFinish(answers); onClose(); }}>Done</button>
          </div>
        )}
      </div>
    </div>
  );
}
