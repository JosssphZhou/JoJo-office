/** Until Buli hears its name, audio is only heard on this computer; after a call, the conversation goes to Google's
 * Gemini Live when the office has a key (see buli-live). Only a complete, pause-delimited utterance is considered. */
export const BULI_VOICE_PATH = '/api/pets/buli/voice';
export const BULI_VOICE_IDLE_MS = 15_000;
export interface Recognition { keyword: boolean; text: string; seconds: number }
export function isBuliCall(r: Recognition): boolean {
  if (!r.keyword || r.seconds < .15 || r.seconds > 2) return false;
  const text = r.text.replace(/[\s\p{P}]/gu, '');
  // Qwen sometimes repeats its vocabulary prompt (「宠物狗的名字是不理」) for a lone 「不理」, but also for a short
  // noise the keyword model took for it: only a sound as long as two spoken syllables counts.
  return text === '不理' || (text === '宠物狗的名字是不理' && r.seconds >= .35);
}
