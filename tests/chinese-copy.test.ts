import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { CARS } from '../src/shared/garage.js';

// Only authored copy is scanned. Placeholder values (employee, project and repository names, paths,
// terminal output and user questions) remain data. The exact identifiers below are usable commands.
const root = process.env.CHINESE_COPY_ROOT ?? path.join(import.meta.dirname, '..');
const dict = JSON.parse(readFileSync(path.join(root, 'src/client/i18n/locales/zh-CN.json'), 'utf8')).messages as Record<string, string>;
const names = new Set('PR herdr Claude Codex GitHub Linear Kenney Blender Agent Office Claude Code OpenCode Cursor Grok Muse DeepSeek Harness Pi ChatGPT Pro Anthropic Tailscale Slack Discord Chrome Edge Safari Windows Mac Markdown Git Fredoka Lucide'.split(' '));
const technical = new Set('Ctrl Alt Shift Enter Esc Tab Space WASD DJ ID API ACP CLI DSH HTTPS SSH TLS IP TURN JSON PNG JPEG GIF WebP KB MB README'.split(' '));
const literals = ['Grok Bot', 'AGENT_OFFICE_TASK_ROOTS', 'AGENT_OFFICE_DISPATCH_BOOK', 'AGENT_OFFICE_ROOTS', 'AGENT_OFFICE_TASK_BOOK', 'AGENT_OFFICE_DISPATCH', 'agent-office accounts password on', 'agent-office prune', 'cursor-agent models', 'model[effort=high]', 'muse-spark-1.3-contributor', 'gh pr merge --auto', 'git remote add origin <url>', '--agent-args', '--agent', '--city', 'ghp_…', 'github_pat_…', '.agent-office/maps/', 'docs/maps.md', '<owner>/<repo>', 'repo、read:org 和 workflow', '/hooks', '/models', '/skills', 'origin', 'localhost', 'http://', 'https://', 'esc', 'gh'];
function unexpected(text: string): string[] {
  let copy = text.replace(/\{\d+\}/g, '').replace(/https?:\/\/[^\s，。；）]+/g, '').replace(/\.mp3/g, '');
  for (const code of literals) copy = copy.replaceAll(code, '');
  return (copy.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []).filter(w => w.length > 1 && !names.has(w) && !technical.has(w));
}
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []);

test('Chinese authored interface and scene copy contains no untranslated Latin words', () => {
  const fails: string[] = [];
  for (const [key, value] of Object.entries(dict)) {
    const bad = unexpected(value);
    if (bad.length) fails.push(`${key}: ${bad.join(', ')}`);
  }
  // Static translation calls include the main UI, feature windows and scene builders. A missing
  // dictionary entry fails too; variables supplied to trf are deliberately never translated.
  for (const file of files(path.join(root, 'src/client')).filter(f => !f.includes('/lab/'))) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\btrf?\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)) {
      const literal = match[1];
      const key = literal[0] === '"' ? JSON.parse(literal) : literal.slice(1, -1).replace(/\\'/g, "'").replace(/\\n/g, '\n');
      const bad = unexpected(dict[key] ?? key);
      if (bad.length) fails.push(`${path.relative(root, file)}: ${key}: ${bad.join(', ')}`);
    }
    // Scene canvases also contain direct lettering; a raw English fillText bypasses tr entirely.
    for (const match of source.matchAll(/(?:\.fillText|\bhintTitle)\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)) {
      const bad = unexpected(match[1].slice(1, -1));
      if (bad.length) fails.push(`${path.relative(root, file)}: canvas: ${bad.join(', ')}`);
    }
  }
  for (const key of ['{0} docs', '{0} of {1} docs', '{0} min read', 'captain’s chair', "captain's chair", 'Exit']) assert.ok(Object.hasOwn(dict, key), key);
  for (const car of CARS) assert.deepEqual(unexpected(dict[car.name] ?? car.name), [], car.name);
  assert.deepEqual(fails, []);
});

test('Chinese controls use separate short lines without sentence stops', () => {
  const help = readFileSync(path.join(root, 'src/client/ui/help.ts'), 'utf8');
  for (const [key, value] of Object.entries(dict)) if (help.includes(JSON.stringify(key))) assert.ok(!value.includes('。'), key);
});
