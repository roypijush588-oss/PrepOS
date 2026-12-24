import { Capacitor, registerPlugin } from '@capacitor/core';

export interface GemmaStatus {
  available: boolean;
  loaded: boolean;
  modelName?: string;
  message?: string;
  modelPath?: string;
  modelSizeBytes?: number;
}
export interface GenerateResult { text: string }
export interface ImportedModel { modelPath: string; modelName: string; sizeBytes: number }
interface GemmaRuntimePlugin {
  getStatus(): Promise<GemmaStatus>;
  pickModel(): Promise<ImportedModel>;
  loadModel(options: { modelPath?: string }): Promise<GemmaStatus>;
  unloadModel(): Promise<GemmaStatus>;
  generate(options: { prompt: string; systemInstruction?: string; maxTokens?: number; imageBase64?: string }): Promise<GenerateResult>;
}

const GemmaRuntime = registerPlugin<GemmaRuntimePlugin>('GemmaRuntime');

export async function getGemmaStatus(): Promise<GemmaStatus> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return { available: false, loaded: false, message: 'Gemma is available only in the Android PrepOS build. The web preview uses no cloud AI fallback.' };
  }
  try { return await GemmaRuntime.getStatus(); }
  catch { return { available: false, loaded: false, message: 'Android Gemma bridge is not installed in this build.' }; }
}

export async function importLocalGemmaModel(): Promise<ImportedModel> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') throw new Error('Importing an on-device model requires the Android PrepOS app.');
  return GemmaRuntime.pickModel();
}

export async function loadLocalGemmaModel(modelPath?: string): Promise<GemmaStatus> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') throw new Error('The native Android model runtime is not available in this preview.');
  return GemmaRuntime.loadModel({ ...(modelPath ? { modelPath } : {}) });
}

export async function unloadLocalGemmaModel(): Promise<GemmaStatus> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') throw new Error('The native Android model runtime is not available in this preview.');
  return GemmaRuntime.unloadModel();
}

export async function askLocalGemma(prompt: string, systemInstruction: string, maxTokens = 700, imageBase64?: string): Promise<string> {
  const status = await getGemmaStatus();
  if (!status.available || !status.loaded) throw new Error(status.message || 'Offline AI is not connected. Import a compatible .litertlm model and load it first.');
  if (!prompt.trim()) throw new Error('Enter a question or source text first.');
  const safeTokens = Math.max(64, Math.min(2400, Math.floor(maxTokens)));
  const result = await GemmaRuntime.generate({ prompt: prompt.trim(), systemInstruction, maxTokens: safeTokens, ...(imageBase64 ? { imageBase64 } : {}) });
  if (!result.text?.trim()) throw new Error('The local model returned an empty response. Please try again.');
  return result.text.trim();
}

export const plannerSystemInstruction = `You are PrepOS Planner, the offline scheduling assistant of a WBBSE Class 10 study app. The student writes freely about their day or exams. Reply with ONE JSON object only, no markdown, in this exact shape:
{"busy":[{"title":"short label","date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM"}],"exams":[{"subject":"subject name or empty","title":"short label","date":"YYYY-MM-DD"}],"planDays":["YYYY-MM-DD"],"reply":"one short friendly sentence"}
Rules: use 24-hour HH:MM times; dates are ISO YYYY-MM-DD; planDays lists the days that need a new study plan (usually today or tomorrow); subject must be one of the student's subjects when it clearly matches, otherwise empty; never invent events the student did not mention; keep reply under 30 words.`;

export const imageTutorNote = 'The student attached an image (a photo of a textbook page, question paper or diagram). Read the image carefully together with the question and use it as the primary source.';

export const tutorSystemInstruction = `You are PrepOS, a careful offline study tutor for a WBBSE Class 10 student. Explain in simple Bengali, English, or mixed language according to the student's request. Teach step by step; define unfamiliar terms before using them; include examples, formulas and short checks for understanding when useful. Prefer user-provided textbook passages over general knowledge and clearly label answers as textbook-grounded or general. Never invent a WBBSE syllabus detail, past-paper citation, board rule or guaranteed exam question. If the source is missing, say so and invite the learner to share the relevant chapter or page. Keep explanations age-appropriate and supportive.`;