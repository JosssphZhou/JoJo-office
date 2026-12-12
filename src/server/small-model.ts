// The office's own small-model calls (`claude -p` with Haiku): Buli's replies, the names over herdr
// employees and the labels on worker cards. Off unless AGENT_OFFICE_HAIKU=on; each falls back to what
// needs no model. Read on every call, so a test or a restarted office sees the current setting.

export const HAIKU_ENV = 'AGENT_OFFICE_HAIKU';

export function haikuOn(): boolean {
  return /^(on|1|true)$/i.test(process.env[HAIKU_ENV] ?? '');
}
