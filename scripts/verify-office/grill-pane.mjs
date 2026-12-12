// Grilling panes in a verify office (instance.ts reads these files on every poll): `npm run verify -- grill
// open <name> <label> [main|<floor number>] [nofile]` opens one beside the main conversation, in the
// repository of questions not yet on a project (main, the default) or a project floor's; `grill focus
// <name|none>` puts the boss's keyboard in it; `grill spec <name>` writes its 规格.md; `close-pane <name>`
// closes it. Its task folder is in the office's own home, with the pane's id in 窗格ID unless `nofile`
// (then the office finds it by its label). Only an office this script started; nothing real is touched.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The grilling panes opened so far, and which one has the keyboard. */
export const GRILL_PANES = 'grill-panes.json';
export const GRILL_FOCUS = 'grill-focus';
/** The task root the office is given (AGENT_OFFICE_TASK_ROOTS), in its home. */
export const GRILL_ROOT = 'handoffs';

/** The grilling panes in the office at `home`: [{ name, label, where, file }]. */
export function grillPanes(home) {
  try {
    return JSON.parse(readFileSync(path.join(home, GRILL_PANES), 'utf8'));
  } catch {
    return [];
  }
}

/** The task folder a grilling pane's brief and spec go in: named for its label without spaces, as the main conversation names them. */
export const grillFolder = (home, label) => path.join(home, GRILL_ROOT, label.replace(/\s+/g, ''));

export function grillCommand(entry, sub, args) {
  if (entry.mode !== 'herdr') throw new Error('访客模式没有 herdr 窗格');
  const home = entry.home;
  const [name, label, where = 'main', file] = args;
  if (!name) throw new Error('grill 后面跟 open、focus 或 spec，再跟窗格名，例如 grill open demo-grill-opus 会议室给追问 2');
  if (sub === 'open') {
    if (!label) throw new Error('grill open 要窗格名和中文标签');
    if (!name.includes('-grill-')) throw new Error('追问窗格名里要有 -grill-，例如 demo-grill-opus');
    const list = grillPanes(home).filter((p) => p.name !== name);
    list.push({ name, label, where, file: file !== 'nofile' });
    writeFileSync(path.join(home, GRILL_PANES), JSON.stringify(list));
    const dir = grillFolder(home, label);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '任务书.md'), `# 任务书：${label}\n\n验证用的追问任务书。\n`);
    return `开了追问窗格 ${name}（${label}），在${where === 'main' ? '主控仓库，开会在大厅' : `第 ${where} 个项目楼层`}`;
  }
  if (sub === 'focus') {
    writeFileSync(path.join(home, GRILL_FOCUS), name === 'none' ? '' : name);
    return name === 'none' ? '老板的键盘不在任何追问窗格里' : `老板的键盘在 ${name} 里`;
  }
  if (sub === 'spec') {
    const pane = grillPanes(home).find((p) => p.name === name);
    if (!pane) throw new Error(`没有叫 ${name} 的追问窗格`);
    writeFileSync(path.join(grillFolder(home, pane.label), '规格.md'), `# 规格：${pane.label}\n\n验证用的规格。\n`);
    return `${name} 写出了规格.md`;
  }
  throw new Error('grill 只认 open、focus、spec');
}
