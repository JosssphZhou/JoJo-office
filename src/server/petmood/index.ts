import { bossPresence } from './presence.js';
import { httpJev, keyFromEnv, type AskJev } from './jev.js';
import { PetMoods, type PetMoodEnv, type PetMoodOptions } from './director.js';

export { PetMoodCache } from './cache.js';
export { PetMoods } from './director.js';

/**
 * The pets' moods, if the office is set to have JEV decide them: `AGENT_OFFICE_PET_JEV=1`. Off by default,
 * because the plugin version has no JEV. `AGENT_OFFICE_PET_JEV_URL` and `AGENT_OFFICE_PET_JEV_MODEL` say
 * where and what to ask (the decisions API of OpenRouter and its JEV model otherwise), and the key is
 * `OPENROUTER_API_KEY` or what the shell command `AGENT_OFFICE_PET_JEV_KEY_COMMAND` prints.
 */
export function createPetMoods(env: PetMoodEnv, config: NodeJS.ProcessEnv = process.env, ask?: AskJev, options: Omit<PetMoodOptions, 'ask'> = {}): PetMoods | undefined {
  if (config.AGENT_OFFICE_PET_JEV !== '1') return undefined;
  const moods = new PetMoods(env, { bossHere: bossPresence(config.AGENT_OFFICE_PRESENCE_FILE), ...options, ask: ask ?? httpJev({ url: config.AGENT_OFFICE_PET_JEV_URL || undefined, model: config.AGENT_OFFICE_PET_JEV_MODEL || undefined, key: keyFromEnv(config) }) });
  moods.start();
  return moods;
}
