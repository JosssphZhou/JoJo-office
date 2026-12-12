// The loader hook css.mjs registers: any .css import is an empty module, and any .glb import (Vite gives the
// browser its URL, `import url from './x.glb?url'`) is an empty URL, and so is any other `?url` import (an audio worklet).
export async function load(url, context, next) {
  const { pathname, search } = new URL(url);
  if (pathname.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
  if (pathname.endsWith('.glb') || search === '?url') return { format: 'module', source: "export default '';", shortCircuit: true };
  return next(url, context);
}
