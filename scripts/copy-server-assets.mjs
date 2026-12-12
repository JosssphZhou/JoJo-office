// tsc emits JavaScript; keep the startup persona beside its compiled module too.
import { copyFileSync, mkdirSync } from 'node:fs';
const target = new URL('../dist/server/server/buli-chat/', import.meta.url);
mkdirSync(target, { recursive: true });
copyFileSync(new URL('../src/server/buli-chat/persona.md', import.meta.url), new URL('persona.md', target));
const voice = new URL('../dist/server/server/buli-voice/', import.meta.url);
mkdirSync(voice, { recursive: true });
copyFileSync(new URL('../src/server/buli-voice/recognizer.py', import.meta.url), new URL('recognizer.py', voice));
