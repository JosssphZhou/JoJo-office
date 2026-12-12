/** The wire contract; visitor listeners use only the sleep answer, never the model module. */
export const BULI_CHAT_PATH = '/api/pets/buli/chat';
export const BULI_ASLEEP = { reply: '呼……呼……（不理翻了个身，没理你）', asleep: true } as const;
export interface BuliReply { reply: string; asleep: boolean }
