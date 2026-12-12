import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;

/** Compiles presentation.m into the Node-API module at `out`, against this Node's headers, with Xcode's clang. */
export function compilePresentation(out, arch = process.arch) {
  const headers = path.join(path.dirname(process.execPath), '../include/node');
  if (!existsSync(path.join(headers, 'node_api.h'))) throw new Error(`No Node-API headers in ${headers}: build with a Node.js that ships them.`);
  execFileSync('/usr/bin/xcrun', ['clang', '-bundle', '-undefined', 'dynamic_lookup', '-fobjc-arc', '-O2',
    '-arch', arch === 'x64' ? 'x86_64' : arch, '-mmacosx-version-min=12.0', '-I', headers,
    '-framework', 'AppKit', '-o', out, path.join(root, 'presentation.m')], { stdio: 'inherit' });
}

// `node desktop/native.mjs` puts it next to main.mjs for `npm run desktop:start`.
if (process.argv[1] === import.meta.filename) {
  compilePresentation(path.join(root, 'presentation.node'));
  console.log(`Built: ${path.join(root, 'presentation.node')}`);
}
