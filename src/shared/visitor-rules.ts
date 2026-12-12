// Server-owned identity; a display name or a browser flag is never proof of sign-in.
export interface VisitorIdentity {
  visitorMode?: boolean;
  signedIn?: boolean;
  localObserver?: boolean;
  role?: string;
}

export function isVisitor(identity: VisitorIdentity): boolean {
  return identity.visitorMode === true || identity.role === 'visitor' || (identity.signedIn !== true && identity.localObserver !== true);
}

export const ESCORT_MS = 6_000;
export const ESCORT_COOLDOWN_MS = 10_000;
export const SECURITY_NOTICE = 'Security asked you to go to the lobby';

export type VisitorRulesClientMsg = { t: 'visitor.grant'; visitor: string; terminals: boolean };
export type VisitorRulesServerMsg =
  | import('./guard-greeting.js').GuardGreetingMsg
  | { t: 'visitor.blocked'; where: 'loft'; at: [number, number, number] }
  | { t: 'guard.escort'; visitor: string; phase: 'start' | 'done' };

// Server-stamped identity for the member list, including signed-in shared-password users.
declare module './protocol/presence.js' {
  interface PeerInfo { visitor?: { terminals: boolean } }
}
declare module './protocol/accounts.js' {
  interface Me { visitor?: boolean; canGrantTerminals?: boolean }
}
