import { tr, trf } from '../i18n';
// The rows of the controls help (openHelp in hud.ts), in the order it shows them: a key or an icon, and
// what it does. A new control is a new row here.

import { BOARD_KIOSKS } from '../../shared/board-kiosks';
import { features } from '../core/features';
import { loadSettings, store } from '../state';
import { keyName } from './keyname';
import { IS_MAC } from './termkeys';
import type { IconName } from './kit/icons';

/** What's on the left of a row: the keys as text, or an icon for a thing in the office. */
export type HelpKey = string | { icon: IconName };

/** Pings (features/ping): ⌥ on a Mac, Alt elsewhere. */
const PING_KEY = IS_MAC ? tr("Hold ⌥ and drag") : tr("Hold Alt and drag");

export const HELP_ROWS: readonly (readonly [HelpKey, string])[] = [
  ['W A S D', tr("Walk (hold Shift to run)")],
  ['Space', tr("Jump")],
  [{ icon: 'coffee' }, tr("Press E at the coffee machine in the kitchen for a minute of quicker walking and higher jumps. Three cups in a row gives you the jitters")],
  [tr("Mouse"), tr("Look around in first person (click to capture the mouse, Esc to free it)")],
  [tr("Click / E"), tr("Use what you look at: hire a worker, open its terminal, read a board, call a meeting in the meeting room, watch the TV, put a song on the jukebox, sit on a couch, a beanbag, a chair or the balcony bench (walk off to get up)")],
  [{ icon: 'users' }, tr("Click someone under \"In the office\" to walk over to them (on another floor, you ride the elevator first). The line under their name says what they have open or where they are")],
  [{ icon: 'arrow-up-down' }, tr("Every project is a floor: step into the elevator on the north wall and press E (or click the project name, top left) to go to another one or add a project. It goes down to the garage too, and back up from there")],
  ...(BOARD_KIOSKS ? [[{ icon: 'bot' }, tr("An agent stands by the issues board, the PR board and the task queue. Press E at one and type what you want: it runs as an agent that knows that board. O there opens its terminal, X sends it home")] as const] : []),
  [{ icon: 'square-pen' }, tr("The whiteboard on wheels in front of the Issues board, north of the long table: press E to draw on it with everyone on your floor, live. What you draw stays up on the board")],
  ...(features.owl ? [[{ icon: 'clipboard-list' }, tr("The owl in the loft is the main conversation, the herdr pane you talk to. It flies a letter to whoever a task goes to, looks over a returned task at its employee's desk, circles the PR board when a pull request merges, and waits on the boss's desk with a letter while the main conversation needs your answer. Click it or walk up and press E to open the main conversation’s card and terminal")] as const, [keyName(loadSettings().owlKey), trf("Call {0} over: it flies along by you, and E there opens the main conversation’s card. The key again sends it home, or it flies home after a while. Settings picks another key", features.owlName || tr('Owl'))] as const, [{ icon: 'layers' }, tr("Drag a skill card from the bottom of the screen onto the main conversation’s card to type its command into the pane, without Enter. Not while it waits on a choice")] as const] : []),
  ...(features.bossOffice ? [[{ icon: 'gamepad-2' }, tr("The boss's office is up the stairs, in the glass corner above the meeting room. At the computer on the desk, or sitting in the boss's chair, J plays the web version of Balatro in the office. ⌘Esc, Esc or the close button puts it away")] as const] : []),
  ...(features.counselor ? [[{ icon: 'armchair' }, tr("Walk up to the counselor in the lobby and press E to talk with her")] as const] : []),
  ...(features.mailbox ? [[{ icon: 'send' }, tr("Walk to the letter box left of the dispatcher machine and press E to write a letter to the main conversation")] as const] : []),
  ...(features.doraemon ? [[{ icon: 'sparkles' }, tr("Press E beside the amber courier to change floors, fly, or watch a replay or briefing")] as const] : []),
  [{ icon: 'party-popper' }, tr("Whenever a pull request merges, the gong next to the PR board rings, confetti rains down all over the floor and every worker gets up on its desk for a quick dance. Walk up to the gong and press E to bang it yourself")],
  [{ icon: 'dices' }, tr("The round table in the middle of the lobby: E there, or sitting at it, throws the dice, and everyone on the floor, visitors too, sees them tumble and land on the same faces")],
  [{ icon: 'trophy' }, tr("The honor wall on the lobby's east wall, where the services board hangs on other floors: each week's trophy goes to whoever merged the most pull requests, under the task name over their head, and plaques light up at 100, 200 and 500 merges in the whole building. Press E there for this week's ranking")],
  ['N', tr("Next worker that needs you: go to whoever needs input (they have a red beacon over their desk, and a banner up top says what each is asking), then whoever is done and nobody's looked at, longest-waiting first, and again for the next one. Arrows at the edge of the screen point to the ones out of sight")],
  [{ icon: 'circle' }, tr("The hoop on the west wall, by the exit door: E at the ball picks it up. Hold E (or the mouse, in first person) and let go when the meter is in the green to sink it. In first person it goes where you look. Q drops it. Everyone on your floor sees your shot")],
  [{ icon: 'car' }, tr("The Lambos and Ferraris in the garage: E at one gets you behind the wheel, or beside whoever's driving it. W is the gas, S brakes and reverses, A and D steer, Space brakes, H honks and E gets you out. Everyone on your floor sees you drive by")],
  [{ icon: 'martini' }, tr("The elevator goes up to the rooftop bar: a DJ playing drum and bass under the lights, and the city all around. Press E at the bar for a drink (it goes to your head for a bit) and at the DJ booth for the air horn")],
  [{ icon: 'target' }, tr("Up on the roof, in the corner past the DJ: a dart board and an axe-throwing lane. E at either steps up to the line. The mouse (or the arrow keys) aims, and your hand wanders more after a few drinks. Hold Space (or the mouse button) and let go in the green: three darts a visit, five axes a round, chalked up for everyone up there. E steps back")],
  [tr("Drag / wheel"), tr("Orbit and zoom the camera in third person")],
  ['P', tr("Prompt: give a task to a new or existing worker at the desk you face")],
  ['C', tr("Changes: what the worker at the desk you face changed — files and diff, commit, discard, open a PR")],
  ['B', tr("Open a shared shell (dev servers, git, tests) at an empty desk")],
  ['R', tr("Resume a sleeping worker")],
  ['X', tr("Send a worker home (frees the desk)")],
  ['L', tr("Hang a big sign over the desk you face (\"Operations\", \"Code cleanup\"), or change or take down the one there")],
  [{ icon: 'construction' }, tr("Back office: approach the north wall past the gong for a preview; E adds 2 desks, Shift+E opens the expansion controls")],
  ['F', tr("Hang a picture from the web on a wall. Look at a picture and press E to move, edit or take it down")],
  ['Q', tr("Put back the issue card in your hands (E at a note on the issues board, or ✋ Pick it up in an issue; then E at an empty desk, a worker or the queue board), or drop the basketball")],
  [{ icon: 'dog' }, tr("Walk up to the office dog and press E to pet it. When a worker needs input, it runs to that desk and barks. Name it in ⚙️ Settings")],
  ['P', tr("Next to the office dog, P talks with it: type a line and press Enter, and it answers in a bubble over its head")],
  [{ icon: 'cat' }, tr("The office cat sleeps up on desks beside the keyboards of workers at work, on the windowsills, the couch and the coffee table. Walk up and press E to pet it and it purrs")],
  ['O', tr("Open a pull request for a worker on its own branch, or see the one it has")],
  ['T', tr("Chat")],
  ['G / 1–6', tr("Emote: hold G, point at one and let go (or tap G and click one), or press 1–6: wave, thumbs up, clap, dance, point, facepalm. Everyone on your floor sees it")],
  ['/', tr("Search the chat and every terminal on your floor, back to before the office last restarted")],
  [IS_MAC ? '⌘K' : 'Ctrl+K', tr("Command palette: type a few letters to find a worker, issue, PR, service, board, teammate or action. Enter opens it, Shift+Enter walks you over to it first")],
  ['V', tr("Talk: the first press joins voice, which is when the browser asks for the microphone. With push to talk you are heard while the key is held. Settings picks another key, an open mic or another microphone. Leave voice from the ☰ menu")],
  ['M', tr("Switch your microphone off, or back on, while you’re in voice")],
  ['Ctrl+Space', tr("Dictate: in a worker’s terminal or a prompt box, hold Ctrl+Space (or the 🎤) and talk, and what you said is typed in when you let go, for you to read over and send. A quick tap leaves it listening until you tap again. The browser does the listening (Chrome, Edge and Safari can), so there’s nothing to install")],
  ['Tab', tr("The ☰ menu, top right: every window, and what shows on screen. Pin what you use most to the top bar")],
  ['Esc', tr("Close any window and get back to looking around")],
  ['Ctrl + [', tr("Send Esc to a terminal instead, to close a menu like Claude’s /skills or interrupt Claude. ⎋ Esc in the terminal’s header does the same")],
  [{ icon: 'settings' }, tr("Settings (in the ☰ menu): switch between first and third person")],
  [PING_KEY, tr("Send a ping")],
  [{ icon: 'heart-handshake' }, tr("The thanks wall in the lobby's lounge lists the projects this office is built on. Press E there to open their pages")],
  [{ icon: 'person-spark' }, tr("The dressing room in the lobby, by the west wall: walk in, face the mirror and press E to change your look. Pick a whole outfit, a hat, glasses, a cape or something to hold, and it goes on behind the curtain. Back to default puts you back as you were")],
];

/** A row's key in a word: the keys themselves, or its icon's name. */
export const helpRowId = (key: HelpKey): string => (typeof key === 'string' ? key : `icon:${key.icon}`);

/** What a visitor is told instead, where the office's own row offers something a visitor doesn't have (see shared/visitor.ts). */
const VISITOR_ROWS: Readonly<Record<string, string>> = {
  [tr("Click / E")]: tr("Use what you look at: an employee’s desk opens their card and their screen, a board its list, and the jukebox, the couches and the pets are there to try"),
  'icon:arrow-up-down': tr("Every project is a floor: step into the elevator on the north wall and press E, or click the floor’s name at the top left, to ride to another one, down to the garage or up to the roof"),
  'icon:dog': tr("Walk up to the office dog and press E to pet it. When an employee raises a hand, it runs to that desk and barks"),
};
/** The rows that are the same for a visitor: walking, the games and the pets, talking. */
const VISITOR_KEEPS = new Set(['W A S D', 'Space', 'icon:coffee', tr("Mouse"), 'icon:users', 'icon:circle', 'icon:car', 'icon:martini', 'icon:target', tr("Drag / wheel"), 'icon:cat', 'T', 'G / 1–6', 'V', 'M', 'Tab', 'Esc', 'icon:settings', PING_KEY, 'icon:heart-handshake', 'icon:person-spark']);

/** The controls help of the visitor office: nothing that starts, changes or types into anything is listed, since none of it is there. */
export const VISITOR_HELP_ROWS: readonly (readonly [HelpKey, string])[] = HELP_ROWS.flatMap(([key, text]) => {
  const id = helpRowId(key);
  return Object.hasOwn(VISITOR_ROWS, id) ? [[key, VISITOR_ROWS[id]] as const] : VISITOR_KEEPS.has(id) ? [[key, text] as const] : [];
});

/** The away API supplies this optional state with each floor view; missing means the feature is off. */
export function helpRows(): readonly (readonly [HelpKey, string])[] {
  const away = (store as unknown as { away?: unknown }).away;
  return away ? [...HELP_ROWS,
    [{ icon: 'door-open' }, tr("At the first-floor front door, press E to go out for an hour, half a day or a bike ride")],
    [{ icon: 'car' }, tr("In the garage, press E at the bicycle to go out for a ride")],
  ] : HELP_ROWS;
}
