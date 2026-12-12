import assert from 'node:assert/strict';

/** Uses the office's real, one-use login entrance, never a fabricated session. */
export async function signedCookie(base: string, office: { signInLink(): string }): Promise<string> {
  const key = office.signInLink().split('key=')[1];
  const response = await fetch(base + '/api/link', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie')!.split(';')[0];
}
