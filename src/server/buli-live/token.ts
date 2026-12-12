// One-use Gemini Live tokens for the boss's page. Everything a session may be is fixed here and locked into the
// token: the model, what Buli is told it is, and its one action. The page only opens it.
import { BULI_RUN_TO_BOSS } from '../../shared/buli-live.js';

export const BULI_LIVE_MODEL = 'gemini-3.8-live';
const PERSONA = '你是办公室里一只叫「不理」的小狗，老板在跟你说话。你像小狗一样可爱、活泼，回话很短，只说一两句中文。'
  + `老板叫你过来、到他身边来时，调用 ${BULI_RUN_TO_BOSS}，跑到之后再开心地说一句。`;

export function buliLiveSetup() {
  return {
    model: `models/${BULI_LIVE_MODEL}`,
    generationConfig: { // The model refuses a text-only answer (close code 1007, checked 2026-10-09), so it answers in sound; the page shows the words and plays nothing.
    responseModalities: ['AUDIO'], speechConfig: { languageCode: 'cmn-CN' } },
    systemInstruction: { parts: [{ text: PERSONA }] },
    tools: [{ functionDeclarations: [{ name: BULI_RUN_TO_BOSS, description: '跑到老板面前坐下。老板叫你过来时用。', parameters: { type: 'OBJECT', properties: {} } }] }],
    // Without a language the boss's short calls come back as Japanese or Spanish-looking sounds in the talk bar.
    inputAudioTranscription: { languageCodes: ['zh-CN'] },
    outputAudioTranscription: {},
  };
}

/** The key, or undefined when this office has none: then Buli answers through the old way (dictation and Haiku). */
export const geminiKey = (env = process.env) => env.GEMINI_API_KEY || undefined;

/** A token for one session, which must start within a minute and lasts at most the 15 minutes an audio session can. */
export async function mintBuliLiveToken(key: string): Promise<string> {
  const now = Date.now();
  const res = await fetch('https://generativelanguage.googleapis.com/v1alpha/auth_tokens', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ uses: 1, expireTime: new Date(now + 16 * 60_000).toISOString(), newSessionExpireTime: new Date(now + 60_000).toISOString(), bidiGenerateContentSetup: buliLiveSetup() }),
    signal: AbortSignal.timeout(8000),
  });
  // Google's error text is not passed on or logged: it can quote the request.
  const body = await res.json().catch(() => null) as { name?: unknown } | null;
  if (!res.ok || typeof body?.name !== 'string' || !body.name) throw new Error('no token');
  return body.name;
}
