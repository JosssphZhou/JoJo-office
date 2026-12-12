export type RoomRole = 'owner' | 'visitor' | 'friend' | 'cofounder';
export interface RoomMember { id: string; name: string; role: RoomRole; online?: boolean; canReadWork?: boolean; requested?: boolean }
export interface RoomSession { member: RoomMember | null; canReadWork: boolean; requested: boolean; publisherOnline: boolean; bridge?: boolean; publicOrigin?: string; sceneVersion?: string; bindingRequired?: boolean }
export const roomMode = () => (window as unknown as Record<string, unknown>).__OFFICE_ROOM__ === true;
export async function discoverRoom(): Promise<RoomSession | null> {
  try {
    const response = await fetch('/api/room/session', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(7000) });
    return response.ok ? await response.json() as RoomSession : null;
  } catch { return null; }
}
export function roomPublicOrigin(session: RoomSession, result?: { publicOrigin?: string }): string {
  if (session.bridge && !result?.publicOrigin && !session.publicOrigin) throw new Error('Room unavailable');
  const origin = result?.publicOrigin ?? session.publicOrigin ?? location.origin;
  const url = new URL(origin);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new Error('Room unavailable');
  return url.origin;
}
export async function roomApi<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(`/api/room/${path}`, {
    method: body === undefined ? 'GET' : method,
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(7000),
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => { throw new Error('Room unavailable'); });
  if (!response.ok) throw new Error(response.status === 401 ? 'Invitation required' : response.status === 409 ? 'Member offline' : response.status === 403 ? 'Access denied' : 'Room unavailable');
  return response.json() as Promise<T>;
}
export const roleName: Record<RoomRole, string> = { owner: 'Room owner', visitor: 'Visitor', friend: 'Friend', cofounder: 'Co-founder' };
