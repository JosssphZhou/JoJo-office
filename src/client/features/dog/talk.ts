// Talking to the floor's dog: features/buli-chat says here whether it can and opens its talk bar, and the dog's
// hint and keys (index.ts) ask here, so the dog's folder holds none of the talking.

export interface DogTalk {
  /** Whether talking is open to this page now: never to a visitor. */
  can(): boolean;
  open(): void;
}

let talk: DogTalk | null = null;

export function setDogTalk(t: DogTalk) {
  talk = t;
}

/** The way to talk to the dog, when there is one for this page right now. */
export const dogTalk = (): DogTalk | null => (talk?.can() ? talk : null);
