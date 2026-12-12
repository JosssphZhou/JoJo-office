// The avatars: the office's own figures drawn again as pixel sprites, 36 squares a side, square by square. The
// little employee is the one at every desk (world/character/worker.ts): a bean with big eyes, a headset whose band
// runs up into the antenna and its status bulb; with papers in its hand when it manages, reviews or copies. The
// patrol is the guard at the foot of the stairs, arms crossed. Each letter is a color from the avatar's palette;
// a dot is see-through.
import type { LevelCardAvatar } from '../../shared/level-cards';

export const SPRITE_SIZE = 36;

const EMPLOYEE_WITH_PAPERS = [
  '................kkkk................',
  '...............kyyyyk...............',
  '..............kyYYyyyk..............',
  '..............kyYyyybk..............',
  '..............kyyyybbk..............',
  '...............kyybbk...............',
  '................knnk................',
  '................knnk................',
  '...............kknnkk...............',
  '.............kkoonnookk.............',
  '............koooonnooook............',
  '...........kohhoonnoooook...........',
  '..........kohoooonnooooosk..........',
  '.........kkohoooooooooooskk.........',
  '........knoooowwoooowwoossnk........',
  '.......kNnnowwwwwoowwwwwsNnnk.......',
  '.......kNnnowwwwpoowwpwwsNnnk.......',
  '.......knnnowwwppoowppwwsnnnk.......',
  '.......knnnoWwwppooWppwWsnnnk.......',
  '........knoooWWWooooWWWossnkkkk.....',
  '........kooorroooooooorrccccccCk....',
  '.......koooooooomoomooooccccccCk....',
  '.......kooooooooommooooocclllcCk....',
  '.......kooooooooooooooooccccccCk....',
  '.......kooooooooooooooosoolllcCk....',
  '.......kooooooooooooooosooccccCk....',
  '........kooooooooooooosssslllcCk....',
  '.........kooooooooooosssccccccCk....',
  '..........koooooooossssSccccccCk....',
  '...........ksoooosssssSSCCCCCCCk....',
  '............kssssssssSSkkkkkkkk.....',
  '............kkSsssSSSSkk............',
  '...........kssssskksssssk...........',
  '...........kSSSSSkkSSSSSk...........',
  '............kkkkk..kkkkk............',
  '....................................',
];

const EMPLOYEE = [
  '................kkkk................',
  '...............kyyyyk...............',
  '..............kyYYyyyk..............',
  '..............kyYyyybk..............',
  '..............kyyyybbk..............',
  '...............kyybbk...............',
  '................knnk................',
  '................knnk................',
  '...............kknnkk...............',
  '.............kkoonnookk.............',
  '............koooonnooook............',
  '...........kohhoonnoooook...........',
  '..........kohoooonnooooosk..........',
  '.........kkohoooooooooooskk.........',
  '........knoooowwoooowwoossnk........',
  '.......kNnnowwwwwoowwwwwsNnnk.......',
  '.......kNnnowwwwpoowwpwwsNnnk.......',
  '.......knnnowwwppoowppwwsnnnk.......',
  '.......knnnoWwwppooWppwWsnnnk.......',
  '........knoooWWWooooWWWossnk........',
  '........kooorroooooooorrsssk........',
  '.......koooooooomoomoooossssk.......',
  '.......kooooooooommooooossssk.......',
  '.......koooooooooooooooossssk.......',
  '.......kooooooooooooooosssssk.......',
  '.......kooooooooooooooossSssk.......',
  '........kooooooooooooosssSsk........',
  '.........kooooooooooosssSSk.........',
  '..........koooooooossssSSk..........',
  '...........ksoooosssssSSk...........',
  '............kssssssssSSk............',
  '............kkSsssSSSSkk............',
  '...........kssssskksssssk...........',
  '...........kSSSSSkkSSSSSk...........',
  '............kkkkk..kkkkk............',
  '....................................',
];

const GUARD = [
  '....................................',
  '...............kkkkkk...............',
  '.............kkbbbbbbkk.............',
  '............kbbbbbbbbBBk............',
  '...........kbbhhbbbbbBBBk...........',
  '..........kbbhhbbbbbbBBBBk..........',
  '..........kbbbbbbbbbbBBBBk..........',
  '..........kbbbbbbbbbbBBBBk..........',
  '..........kbcbcbcbcbcBcBcBk.........',
  '..........kBBBBBBBBBBBBBBBk.........',
  '..........kffggggfffffFFFk..........',
  '..........kffdddfffffdddFkk.........',
  '.........kFfffffdfffdfFFFkFk........',
  '.........kffffwpfffffwpFFkFk........',
  '.........kFfffffffFfffFFFkFk........',
  '..........kkfffffFFfffFFk.k.........',
  '...........kffffffffffFFk...........',
  '............kfffmmmmffFk............',
  '.............kFfffffffFk............',
  '...........kkkkFffffeFkkk...........',
  '...kkkk..kkttttEEEEEEEtttkk..kkkk...',
  '..kaaaakkuuttttTEEEETTtttTTkkaaaak..',
  '.kaaaaaauuutttttTttTtttttTTTaaaaaak.',
  '.kaaaaaaauuYyttttTTttttttTTTaaaaaak.',
  '.kaaaaaagggyyaattttttttttTTTaaaaaak.',
  'kaaaaaaaaaaaaggggggaatttAAAADDaaaaak',
  'kaaaaaaFaaaaaaaaaaagggggaaaAAAaaaaak',
  'kaaaaaaFaaaaaaaaaaaaaaaagggggFaaaaak',
  'kaaaaaAADDDaaaaaaaaaaaaaaaaaaFaaaaak',
  'ktaaaaAAAAADDDDDaaaaaaaaaaaaaaaaaaTk',
  'ktaaaaAAAAAAAAAADDDDttaaaaaaaaaaaaTk',
  'ktaaaaAAAAAAtttttttttttttTTTaaaaaaTk',
  'kttaaaattttttttttttttttttTTTTaaaaTTk',
  'kttttttttttttttttttttttttTTTTTTTTTTk',
  'kttttttttttttttttttttttttTTTTTTTTTTk',
  'kttttttttttttttttttttttttTTTTTTTTTTk',
];

/** The employee's colors common to every agent: outline, eyes, headset, bulb, mouth, cheeks, papers. */
const EMPLOYEE_INK: Record<string, string> = {
  k: '#1b1224',
  w: '#ffffff',
  W: '#d8dcee',
  p: '#17121c',
  n: '#2b2d42',
  N: '#5c6189',
  y: '#ffd166',
  Y: '#fff4c6',
  b: '#e3a63c',
  m: '#4a1f1a',
  r: '#ff9a8a',
  c: '#f7f1e3',
  C: '#d8cdb4',
  l: '#b9ad94',
};
/** Its body, light to dark, in the colors the office paints each agent (server/herdr.ts); copy is agy's gray. */
const CLAUDE = { h: '#ffc7a6', o: '#ee8c62', s: '#c9653f', S: '#9a4a2c' };
const CODEX = { h: '#a6f2cf', o: '#3fc28f', s: '#2a976b', S: '#1c6f4e' };
const UNKNOWN = { h: '#eef1f3', o: '#adb5bd', s: '#878f98', S: '#6a7179' };

const GUARD_INK: Record<string, string> = {
  k: '#1b1224',
  t: '#2e3956',
  T: '#1f273d',
  u: '#45537a',
  e: '#a8643c',
  E: '#8a4e2e',
  f: '#c47c4a',
  F: '#9c5a34',
  g: '#dc9866',
  b: '#5e5c36',
  B: '#45432a',
  c: '#6f6c42',
  h: '#86834f',
  d: '#2c1a12',
  p: '#16110c',
  w: '#f4efe6',
  m: '#5a2c1c',
  a: '#c07848',
  A: '#a05f38',
  D: '#6a3a20',
  y: '#f2c14e',
  Y: '#fff0b0',
};

const SPRITES: Record<LevelCardAvatar, { rows: string[]; ink: Record<string, string> }> = {
  manager: { rows: EMPLOYEE_WITH_PAPERS, ink: { ...EMPLOYEE_INK, ...CLAUDE } },
  reviewer: { rows: EMPLOYEE_WITH_PAPERS, ink: { ...EMPLOYEE_INK, ...CODEX } },
  copy: { rows: EMPLOYEE_WITH_PAPERS, ink: { ...EMPLOYEE_INK, ...UNKNOWN } },
  'dev-claude': { rows: EMPLOYEE, ink: { ...EMPLOYEE_INK, ...CLAUDE } },
  'dev-codex': { rows: EMPLOYEE, ink: { ...EMPLOYEE_INK, ...CODEX } },
  patrol: { rows: GUARD, ink: GUARD_INK },
};

/** Draws the avatar's sprite with its top left corner at (x, y), each square `cell` a side. */
export function drawAvatar(ctx: CanvasRenderingContext2D, avatar: LevelCardAvatar, x: number, y: number, cell: number) {
  const { rows, ink } = SPRITES[avatar];
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const color = ink[row[i]];
      if (!color) continue;
      ctx.fillStyle = color;
      // A hair of overlap so neighboring squares never show a seam between them.
      ctx.fillRect(x + i * cell - 0.05, y + j * cell - 0.05, cell + 0.1, cell + 0.1);
    }
  });
}
