import type { AppState, QuestionKind, QuizQuestion, QuizSet } from '../types';
import { askLocalGemma, tutorSystemInstruction } from './ai';

const SAFE_MAX_QUESTIONS = 100;
const BATCH_SIZE = 10;
const id = () => `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function extractJson(text: string): unknown {
  const clean = text.replace(/```(?:json)?/gi, '').trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The offline model did not return a JSON object.');
  return JSON.parse(clean.slice(start, end + 1));
}

function normalizeQuestion(raw: unknown, index: number): QuizQuestion {
  if (!raw || typeof raw !== 'object') throw new Error(`Question ${index + 1} is not an object.`);
  const q = raw as Record<string, unknown>;
  const prompt = typeof q.prompt === 'string' ? q.prompt.trim() : '';
  if (!prompt) throw new Error(`Question ${index + 1} has no prompt.`);
  const kind: QuestionKind = q.kind === 'vsa' || q.kind === 'sa' || q.kind === 'la' ? q.kind : 'mcq';
  const options = Array.isArray(q.options) ? q.options.filter((v): v is string => typeof v === 'string').slice(0, 4) : [];
  const correctIndex = typeof q.correctIndex === 'number' && Number.isInteger(q.correctIndex) ? q.correctIndex : undefined;
  if (kind === 'mcq' && (options.length < 2 || correctIndex === undefined || correctIndex < 0 || correctIndex >= options.length)) {
    throw new Error(`Question ${index + 1} has invalid MCQ options or correct answer.`);
  }
  const modelAnswer = typeof q.modelAnswer === 'string' ? q.modelAnswer.trim() : '';
  if (kind !== 'mcq' && !modelAnswer) throw new Error(`Written question ${index + 1} has no model answer/rubric.`);
  const keyPoints = Array.isArray(q.keyPoints) ? q.keyPoints.filter((v): v is string => typeof v === 'string').slice(0, 12) : [];
  return {
    id: id(), kind, prompt, options, ...(correctIndex !== undefined ? { correctIndex } : {}),
    ...(modelAnswer ? { modelAnswer } : {}), keyPoints,
    marks: typeof q.marks === 'number' && Number.isFinite(q.marks) && q.marks > 0 ? Math.round(q.marks) : kind === 'mcq' || kind === 'vsa' ? 1 : kind === 'sa' ? 2 : 5,
    explanation: typeof q.explanation === 'string' ? q.explanation : '',
    ...(typeof q.topic === 'string' ? { topic: q.topic } : {}),
  };
}

function validateBatch(raw: unknown): { title?: string; questions: QuizQuestion[] } {
  if (!raw || typeof raw !== 'object') throw new Error('Question batch was not an object.');
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.questions)) throw new Error('Question batch is missing its questions array.');
  return { title: typeof data.title === 'string' ? data.title : undefined, questions: data.questions.map(normalizeQuestion) };
}

export interface GenerateQuestionsOptions {
  state: AppState;
  subjectId: string;
  chapterId?: string;
  questionCount: number;
  mode: 'practice' | 'mock';
  kinds?: QuestionKind[];
  sourceText?: string;
  durationMinutes?: number;
}

export async function generateQuestionSet(options: GenerateQuestionsOptions): Promise<QuizSet> {
  const count = Math.max(1, Math.min(SAFE_MAX_QUESTIONS, Math.floor(options.questionCount || 10)));
  const subject = options.state.subjects.find((item) => item.id === options.subjectId);
  if (!subject) throw new Error('Choose a subject first.');
  const chapter = subject.chapters.find((item) => item.id === options.chapterId);
  const language = options.state.profile.language;
  const kinds = options.kinds?.length ? options.kinds : ['mcq', 'vsa', 'sa', 'la'];
  const result: QuizQuestion[] = [];
  let title = `${subject.name} ${options.mode === 'mock' ? 'Mock Test' : 'Practice'}`;
  const source = options.sourceText?.trim().slice(0, 8000) ?? '';

  for (let offset = 0; offset < count; offset += BATCH_SIZE) {
    const batchCount = Math.min(BATCH_SIZE, count - offset);
    const prompt = `Create exactly ${batchCount} WBBSE Class 10 ${subject.name} questions${chapter ? ` from the chapter "${chapter.title}"` : ''}. Response language: ${language}. Allowed kinds: ${kinds.join(', ')}. Source policy: ${source ? 'Use ONLY the provided textbook/source text for factual claims.' : 'Do not pretend these are official or textbook-verified questions. Label them general practice.'}
${source ? `SOURCE TEXT:\n${source}` : 'No textbook passage was supplied. Use broad concept-check questions only and avoid obscure chapter-specific facts.'}
Return JSON only in this schema: {"title":"...","questions":[{"kind":"mcq|vsa|sa|la","prompt":"...","options":["A","B","C","D"],"correctIndex":0,"modelAnswer":"...","keyPoints":["..."],"marks":1,"explanation":"...","topic":"..."}]}. MCQ requires 2-4 options and correctIndex. Written questions require modelAnswer and 2-6 keyPoints. VSA marks=1, SA marks=2, LA marks=5 unless the board format demands otherwise. No repeated questions. Do not add markdown fences.`;
    let parsed: { title?: string; questions: QuizQuestion[] } | null = null;
    let lastError: unknown;
    for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
      try {
        const response = await askLocalGemma(prompt, tutorSystemInstruction, 2200);
        parsed = validateBatch(extractJson(response));
        if (parsed.questions.length !== batchCount) throw new Error(`Expected ${batchCount} questions but received ${parsed.questions.length}.`);
      } catch (error) {
        lastError = error;
        if (attempt === 0) continue;
      }
    }
    if (!parsed) throw new Error(`Question batch ${Math.floor(offset / BATCH_SIZE) + 1} failed validation: ${lastError instanceof Error ? lastError.message : 'Unknown model response error'}`);
    title = parsed.title || title;
    result.push(...parsed.questions);
  }
  return {
    id: `quiz-${Date.now().toString(36)}`, title, subjectId: subject.id,
    chapterTitle: chapter?.title ?? 'General practice — textbook context not supplied',
    questions: result, createdAt: new Date().toISOString(), source: 'local-ai',
    mode: options.mode, durationMinutes: options.durationMinutes ?? (options.mode === 'mock' ? Math.max(15, count * 2) : 0),
  };
}

export function gradeObjectiveAnswers(questions: QuizQuestion[], answers: Record<string, string>): { correct: number; answered: number; total: number; marks: number; maxMarks: number } {
  let correct = 0; let answered = 0; let marks = 0; let maxMarks = 0;
  for (const q of questions) {
    const answer = (answers[q.id] ?? '').trim();
    if (q.kind === 'mcq') {
      maxMarks += q.marks;
      if (answer) answered += 1;
      const idx = Number(answer);
      if (Number.isInteger(idx) && idx === q.correctIndex) { correct += 1; marks += q.marks; }
    } else {
      maxMarks += q.marks;
      if (answer) answered += 1;
    }
  }
  return { correct, answered, total: questions.filter((q) => q.kind === 'mcq').length, marks, maxMarks };
}

export async function evaluateWrittenAnswer(question: QuizQuestion, answer: string): Promise<{ awardedMarks: number; maxMarks: number; feedback: string; missingKeyPoints: string[] }> {
  if (question.kind === 'mcq') throw new Error('MCQ answers are graded locally.');
  if (!answer.trim()) return { awardedMarks: 0, maxMarks: question.marks, feedback: 'No answer submitted.', missingKeyPoints: question.keyPoints ?? [] };
  const prompt = `Evaluate this WBBSE Class 10 written answer using the provided marking points. Be fair, do not reward unsupported claims, and do not assume exact phrasing is required. Return JSON only: {"awardedMarks":number,"feedback":"...","missingKeyPoints":["..."]}. Maximum marks: ${question.marks}. Question: ${question.prompt}. Model answer: ${question.modelAnswer ?? ''}. Key points: ${(question.keyPoints ?? []).join('; ')}. Student answer: ${answer}`;
  const raw = extractJson(await askLocalGemma(prompt, tutorSystemInstruction, 900)) as Record<string, unknown>;
  const awardedMarks = Math.max(0, Math.min(question.marks, Math.round(Number(raw.awardedMarks) || 0)));
  return { awardedMarks, maxMarks: question.marks, feedback: typeof raw.feedback === 'string' ? raw.feedback : 'Review the model answer and key points.', missingKeyPoints: Array.isArray(raw.missingKeyPoints) ? raw.missingKeyPoints.filter((x): x is string => typeof x === 'string').slice(0, 10) : [] };
}