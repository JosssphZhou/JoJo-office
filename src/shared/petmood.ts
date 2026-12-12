// What the office's pets feel, as the office's JEV decides it (server/petmood/, client/features/petmood/).
// JEV answers multiple-choice questions, so everything it can say is on a list here: the server sends one
// PetFeeling with a pet's state, and each browser words it in its own language.

export const PET_MOODS = ['calm', 'happy', 'worried', 'bored', 'sleepy', 'excited'] as const;
export type PetMood = (typeof PET_MOODS)[number];

/** Where a pet is sent. 'stay' is where it already is. */
export const PET_PLACES = ['stay', 'waiting_desk', 'busy_desk', 'door', 'boss_office', 'sofa', 'server_room'] as const;
export type PetPlace = (typeof PET_PLACES)[number];

/** What in the office prompted the feeling, for the reason line. */
export const PET_TRIGGERS = ['waiting', 'returned', 'merged', 'tests_failed', 'idle', 'boss_away', 'night', 'routine'] as const;
export type PetTrigger = (typeof PET_TRIGGERS)[number];

/** What a pet does where it ends up: its own acts (see DogAct, CatAct), and a few laps round the spot. */
export const DOG_ORDER_ACTS = ['stand', 'sit', 'lie', 'nap', 'sniff', 'wag', 'bark', 'zoom'] as const;
export const CAT_ORDER_ACTS = ['sleep', 'sit', 'groom', 'stretch', 'purr', 'sniff', 'zoom'] as const;
export type DogOrderAct = (typeof DOG_ORDER_ACTS)[number];
export type CatOrderAct = (typeof CAT_ORDER_ACTS)[number];

export interface PetFeeling {
  mood: PetMood;
  trigger: PetTrigger;
  /** Minutes (waiting, idle, boss_away) or how many (returned, merged, tests_failed), for the reason line. */
  detail?: number;
  /** Where JEV sent it, and the worker whose desk that is. */
  place: PetPlace;
  workerId?: string;
  /** How sure JEV was of the mood, 0 to 1. */
  confidence: number;
  /** The mood JEV weighed next, when it was close. */
  runnerUp?: PetMood;
}

/** How long a feeling stays on a pet's name tag without JEV saying anything new. */
export const FEELING_TTL_MS = 20 * 60_000;
