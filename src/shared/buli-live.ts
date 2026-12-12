/** Talking with Buli through Gemini Live, once its name has been heard on this computer (see buli-voice). The page
 * talks to Google itself, with a one-use token from the office; the key stays on the server. */
export const BULI_LIVE_PATH = '/api/pets/buli/live';
/** The endpoint a token opens: the session's settings are the ones locked in the token, whatever the page asks for. */
export const BULI_LIVE_SOCKET = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';
/** What the model calls to have Buli run over to the boss and sit. */
export const BULI_RUN_TO_BOSS = 'run_to_boss';
/** Microphone audio sent: 16-bit mono PCM at 16 kHz. */
export const BULI_LIVE_IN_RATE = 16_000;
export type BuliLiveAnswer = { ready: true; token: string } | { ready: false; configured?: false };
