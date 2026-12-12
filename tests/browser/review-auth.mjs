import { readFile } from 'node:fs/promises';

/** Session issued by fake-herdr-office through /api/link; never signs in a visitor/demo server. */
export async function signInFixture(context, base) {
  if (!process.env.REVIEW_SESSION_FILE || new URL(base).port !== process.env.REVIEW_SESSION_PORT) return;
  if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname) || new URL(base).port === '4610') throw Error('Disposable fixture required');
  const cookie = (await readFile(process.env.REVIEW_SESSION_FILE, 'utf8')).trim();
  const at = cookie.indexOf('=');
  await context.addCookies([{ name: cookie.slice(0, at), value: cookie.slice(at + 1), url: base, httpOnly: true, sameSite: 'Strict' }]);
}
