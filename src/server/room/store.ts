import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import path from 'node:path';
export type RoomRole = 'owner' | 'visitor' | 'friend' | 'cofounder';
export interface Member {
  id: string;
  name: string;
  role: RoomRole;
  expiresAt?: number;
}
interface Saved {
  members: Member[];
  sessions: Record<string, { memberId: string; expiresAt: number }>;
  invites: Record<string, { role: RoomRole; expiresAt: number; memberId?: string }>;
}
const secret = () => randomBytes(32).toString('base64url');
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const DAY = 86400_000;
export class RoomStore {
  private data: Saved;
  private grants = new Set<string>();
  readonly requests = new Set<string>();
  readonly publisherToken: string;
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'members.json');
    this.data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { members: [], sessions: {}, invites: {} };
    if (!existsSync(file)) {
      const token = secret();
      this.data.invites[hash(token)] = {
        role: 'owner',
        expiresAt: Date.now() + 7 * DAY,
      };
      writeFileSync(path.join(dir, 'owner-token'), token + '\n', {
        mode: 0o600,
      });
      this.save();
    }
    const publisher = path.join(dir, 'publisher-token');
    if (!existsSync(publisher)) writeFileSync(publisher, secret() + '\n', { mode: 0o600 });
    this.publisherToken = readFileSync(publisher, 'utf8').trim();
  }
  private save() {
    const file = path.join(this.dir, 'members.json');
    writeFileSync(file + '.tmp', JSON.stringify(this.data), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  }
  localOwner() {
    let owner = this.members().find((m) => m.role === 'owner');
    if (!owner) {
      owner = { id: secret().slice(0, 20), name: 'Owner', role: 'owner' };
      this.data.members.push(owner);
      for (const invite of Object.values(this.data.invites)) if (invite.role === 'owner') invite.memberId = owner.id;
      this.save();
    }
    return owner;
  }
  members() {
    return this.data.members.filter((m) => !m.expiresAt || m.expiresAt > Date.now());
  }
  member(id: string) {
    return this.members().find((m) => m.id === id);
  }
  session(token: string | undefined) {
    const s = token && this.data.sessions[hash(token)];
    return s && s.expiresAt > Date.now() ? this.member(s.memberId) : undefined;
  }
  invite(role: Exclude<RoomRole, 'owner'>) {
    if (!['visitor', 'friend', 'cofounder'].includes(role)) throw Error('Invalid role');
    const token = secret(),
      expiresAt = Date.now() + DAY;
    for (const [key, value] of Object.entries(this.data.invites))
      if (value.expiresAt < Date.now()) delete this.data.invites[key];
    if (Object.keys(this.data.invites).length >= 100) throw Error('Too many invitations');
    this.data.invites[hash(token)] = { role, expiresAt };
    this.save();
    return { token, role, expiresAt };
  }
  loginInvite(memberId: string) {
    const member = this.member(memberId);
    if (!member) throw Error('No such member');
    const token = secret(),
      expiresAt = Date.now() + DAY;
    this.data.invites[hash(token)] = { role: member.role, memberId, expiresAt };
    this.save();
    return { token, expiresAt, role: member.role };
  }
  recoverOwner() {
    const owner = this.members().find((m) => m.role === 'owner');
    if (!owner) throw Error('Owner has not joined yet');
    const invite = this.loginInvite(owner.id);
    writeFileSync(path.join(this.dir, 'owner-token'), invite.token + '\n', {
      mode: 0o600,
    });
  }
  join(token: string, name: string) {
    const key = hash(token),
      invite = this.data.invites[key];
    if (!invite || invite.expiresAt <= Date.now()) throw Error('Invalid invitation');
    if (!invite.memberId && this.members().length >= 100) throw Error('Room full');
    const member: Member = invite.memberId
      ? this.member(invite.memberId)!
      : {
          id: secret().slice(0, 20),
          name: name.trim().slice(0, 24) || 'Guest',
          role: invite.role,
          ...(invite.role === 'visitor' ? { expiresAt: Date.now() + DAY } : {}),
        };
    if (!member) throw Error('Member removed');
    const session = secret();
    if (!invite.memberId) this.data.members.push(member);
    delete this.data.invites[key];
    this.data.sessions[hash(session)] = {
      memberId: member.id,
      expiresAt: Date.now() + (invite.role === 'visitor' ? DAY : 90 * DAY),
    };
    this.save();
    return { member, token: session };
  }
  logout(token: string) {
    delete this.data.sessions[hash(token)];
    this.save();
  }
  canRead(id: string) {
    const m = this.member(id);
    return !!m && (m.role === 'owner' || m.role === 'cofounder' || this.grants.has(id));
  }
  grant(id: string, allow: boolean) {
    if (!this.member(id)) throw Error('No such member');
    if (allow) this.grants.add(id);
    else this.grants.delete(id);
    this.requests.delete(id);
  }
  clearGrant(id: string) {
    this.grants.delete(id);
    this.requests.delete(id);
  }
  role(id: string, role: Exclude<RoomRole, 'owner'>) {
    const m = this.member(id);
    if (!m || m.role === 'owner' || !['visitor', 'friend', 'cofounder'].includes(role)) throw Error('Invalid member');
    m.role = role;
    m.expiresAt = role === 'visitor' ? Date.now() + DAY : undefined;
    this.clearGrant(id);
    this.save();
  }
  remove(id: string) {
    const m = this.member(id);
    if (!m || m.role === 'owner') throw Error('Invalid member');
    this.data.members = this.data.members.filter((m) => m.id !== id);
    for (const [k, s] of Object.entries(this.data.sessions)) if (s.memberId === id) delete this.data.sessions[k];
    this.clearGrant(id);
    this.save();
  }
}
