// Whether this page is the visitor office (`agent-office visitor`, see shared/visitor.ts): what the
// visitor server's page says, read once before the office is built. Both the 3D office and the 2D view
// ask here, so there is no three.js in it. Without the page's word (the office's own pages, Node tests)
// nobody is visiting.
import { VISITOR_GLOBAL, VISITOR_LANG_COOKIE } from '../../shared/visitor';
import { getLanguage } from '../i18n';

const flag = typeof window !== 'undefined' && (window as unknown as Record<string, unknown>)[VISITOR_GLOBAL] === true;

/** Whether this is the visitor office: no way to type to an employee, start one, or change the building. */
export const visiting = (): boolean => flag;

if (flag) {
  // A phone can't walk around the office: it gets the view from above, where a tap on an employee opens their card.
  if (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches && !new URLSearchParams(location.search).has('overview')) location.replace('/?overview');
  // The demo's words come from the server in this page's language (server/visitor/lang.ts).
  document.cookie = `${VISITOR_LANG_COOKIE}=${getLanguage()}; path=/; max-age=31536000; samesite=lax`;
  try {
    // A visitor's first settings: no alarm when a demo employee raises its hand. Once saved, their own choice stays.
    if (!localStorage.getItem('agent-office.settings')) localStorage.setItem('agent-office.settings', JSON.stringify({ needsYouSound: 'off' }));
  } catch {
    // storage blocked: the office's own defaults
  }
}
