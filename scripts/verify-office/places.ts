// The places `--at` can name: where the king stands, what he looks at and how the camera sits, taken
// from the office's own layout so a moved wall moves the stand point with it. `floor` is which floor a
// place is on when --floor doesn't say: 'lobby' (大厅), 'busiest' (the floor with the most people), or
// undefined (wherever you are). A stand of { kind } is found in the page: the first usable thing of that
// kind on the floor, stood `back` meters in front of along the line from it to `look` (or facing it).
import { BOSS_DESK, BOSS_PERCH, LOFT } from '../../src/shared/boss-loft.js';
import { CABINET, GONG, MEETING_ROOM, MEETING_TABLE } from '../../src/shared/layout.js';
import { PROJECTOR, PROJECTOR_USE } from '../../src/shared/flow.js';
import { THANKS_WALL } from '../../src/shared/thanks.js';
import { HONOR_STAND, HONOR_WALL } from '../../src/shared/honor-wall.js';
import { COUNSELOR_PLACE } from '../../src/shared/counselor-place.js';
import { ROBOT } from '../../src/shared/robot.js';
import { WARDROBE_BOOTH, WARDROBE_MIRROR, WARDROBE_STAND } from '../../src/shared/wardrobe-room.js';
import { COIN_JAR, GACHA_MACHINE, GACHA_STAND } from '../../src/shared/gacha.js';

export interface Place {
  /** What it is, for the listing. */
  what: string;
  /** What a run there should show; docs/verify-office.md has the same list. */
  expect: string;
  floor?: 'lobby' | 'busiest';
  /** A fixed point, the long table (found in the page from its chairs), or the first thing of a kind. */
  stand: { x: number; y: number; z: number } | 'table' | { kind: string; back: number };
  /** The point to face. Left out: face the thing a `kind` stand was found by. */
  look?: { x: number; z: number };
  view: 'third' | 'first';
  camDist?: number;
  camPitch?: number;
  lookPitch?: number;
}

export const PLACES: Record<string, Place> = {
  铜锣: {
    what: '北墙电梯右侧铜锣前，第一人称',
    expect: '合并铜锣牌子和按 E 敲锣提示；敲锣后员工庆祝',
    stand: { x: GONG.x, y: 0, z: GONG.z + 3.3 },
    look: { x: GONG.x, z: GONG.z },
    view: 'first',
    lookPitch: 0.03,
  },
  咨询师: {
    what: '大厅咨询师座位前，第一人称朝向她',
    expect: 'Teacher Lu 和按 E 聊天的提示；只在 herdr 模式开了 counselor 功能时有',
    floor: 'lobby',
    stand: { x: COUNSELOR_PLACE.stand[0], y: 0, z: COUNSELOR_PLACE.stand[1] },
    look: { x: COUNSELOR_PLACE.x, z: COUNSELOR_PLACE.z },
    view: 'first',
    lookPitch: -0.2,
  },
  机器人: {
    what: '大厅机器人桌正面三米，第一人称看机器人',
    expect: '机器人头顶一块小牌子：在线时写在听、在说或待机，离线时写机器人睡着了，机器人趴着、眼睛灰；只在开了 robot 功能时有',
    floor: 'lobby',
    stand: { x: ROBOT.x + Math.sin(ROBOT.rotY) * 3, y: 0, z: ROBOT.z + Math.cos(ROBOT.rotY) * 3 },
    look: { x: ROBOT.x, z: ROBOT.z },
    view: 'first',
    lookPitch: -0.15,
  },
  机器人远处: {
    what: '大厅机器人桌正面十一米，第一人称看机器人',
    expect: '机器人头顶只剩一个图标，不写字',
    floor: 'lobby',
    stand: { x: ROBOT.x + Math.sin(ROBOT.rotY) * 11, y: 0, z: ROBOT.z + Math.cos(ROBOT.rotY) * 11 },
    look: { x: ROBOT.x, z: ROBOT.z },
    view: 'first',
    lookPitch: -0.05,
  },
  大厅: {
    what: '大厅中间，出电梯往南几步，朝西北看北墙看板',
    expect: '左上角楼层牌写「大厅」，北墙四块看板；大厅不坐员工，中间没有长桌',
    floor: 'lobby',
    stand: { x: 7.5, y: 0, z: 2.5 },
    look: { x: -4, z: -7 },
    view: 'third',
    camDist: 7,
    camPitch: 0.45,
  },
  长桌: {
    what: '长桌东头外面三米半，朝西看整张桌子',
    expect: '一张长桌，工程经理坐东头主位，面朝两排员工，配高背转椅和显示器，员工按人数坐满两边，没有空椅子',
    floor: 'busiest',
    stand: 'table',
    view: 'third',
    camDist: 7,
    camPitch: 0.7,
  },
  阁楼: {
    what: '阁楼老板办公室西北角，第一人称，朝东南看老板桌',
    expect: '老板桌、老板椅、桌上的显示器，东面落地窗；开了 owl 时东窗边有信鸮栖架',
    stand: { x: LOFT.minX + 0.9, y: LOFT.y, z: LOFT.minZ + 2.5 },
    look: { x: BOSS_DESK.x + 1, z: BOSS_DESK.z },
    view: 'first',
    lookPitch: -0.3,
  },
  会议室: {
    what: '会议室门里，第一人称，朝会议桌看',
    expect: '玻璃房里的会议桌和椅子，南墙的板子；herdr 模式默认没有审查（要 meetingRoom 功能）',
    stand: { x: (MEETING_ROOM.door.x0 + MEETING_ROOM.door.x1) / 2, y: 0, z: MEETING_ROOM.minZ + 1.2 },
    look: { x: MEETING_TABLE.x, z: MEETING_TABLE.z },
    view: 'first',
    lookPitch: -0.15,
  },
  投影幕: {
    what: '会议室长桌西头外面，第一人称，隔着长桌朝东墙的投影幕看',
    expect: '幕布上静音循环播放影片，竖屏影片居中、两侧深色留边。只在给了 --briefings 时有',
    stand: { x: MEETING_TABLE.x - MEETING_TABLE.width / 2 - 1.2, y: 0, z: PROJECTOR.z },
    look: { x: PROJECTOR.x, z: PROJECTOR.z },
    view: 'first',
    lookPitch: 0.02,
  },
  投影幕前: {
    what: '会议室长桌东头和投影幕之间，第一人称朝幕布，按 E 的地方',
    expect: '幕布占满视野，提示栏写「投影幕 E 全屏观看，带声音」；按 E 全屏带声音播放，Esc 或 ✕ 退出',
    stand: { x: PROJECTOR.x - PROJECTOR_USE, y: 0, z: PROJECTOR.z },
    look: { x: PROJECTOR.x, z: PROJECTOR.z },
    view: 'first',
    lookPitch: 0.12,
  },
  派活机: {
    what: '派活机（老虎机）的位置正前方两米半',
    expect: '派活机默认不摆，这里是空地；打开 DISPATCHER_MACHINE 后是老虎机的转轮和屏幕，开了信箱功能时左侧有信箱',
    stand: { x: CABINET.x + Math.sin(CABINET.rotY) * 2.6, y: 0, z: CABINET.z + Math.cos(CABINET.rotY) * 2.6 },
    look: { x: CABINET.x, z: CABINET.z },
    view: 'third',
    camDist: 3.5,
    camPitch: 0.3,
  },
  信鸮: {
    what: '阁楼东窗边的信鸮栖架前两米，第一人称',
    expect: '栖架上的猫头鹰，提示栏写按 E 打开主对话；栖架空着说明没认出主对话窗格。只在开了 owl 功能的 herdr 模式里有',
    stand: { x: BOSS_PERCH.x - 2.2, y: LOFT.y, z: BOSS_PERCH.z },
    look: { x: BOSS_PERCH.x, z: BOSS_PERCH.z },
    view: 'first',
    lookPitch: -0.05,
  },
  更衣室: {
    what: '大厅西墙换造型角的试衣间前两米，正对开口，第三人称朝镜子看进去（按 E 自己走进试衣间）',
    expect: '试衣间横梁上「更衣室」木牌，红帘子拉开在两边，里面的落地镜；北边的衣柜和圆毯，开口南边的衣帽架；只在大厅不摆长桌时有',
    floor: 'lobby',
    stand: { x: WARDROBE_BOOTH.frontX + 2, y: 0, z: WARDROBE_STAND[1] },
    look: { x: WARDROBE_MIRROR.x, z: WARDROBE_MIRROR.z },
    view: 'third',
    camDist: 5,
    camPitch: 0.3,
  },
  更衣室镜子: {
    what: '换造型角的试衣间里，第一人称对着落地镜',
    expect: '镜子里是自己，提示栏写「更衣室 E 换造型」；按 E 打开换造型窗口',
    floor: 'lobby',
    stand: { x: WARDROBE_STAND[0], y: 0, z: WARDROBE_STAND[1] },
    look: { x: WARDROBE_MIRROR.x, z: WARDROBE_MIRROR.z },
    view: 'first',
    lookPitch: -0.06,
  },
  扭蛋机: {
    what: '大厅西墙的扭蛋机前，第一人称朝西对着它',
    expect: '玫红色扭蛋机，旁边是金币罐；提示栏写「扭蛋机」和按 E 抽一次，金币不够时写还差几枚，按 E 翻盖抖一下',
    floor: 'lobby',
    stand: { x: GACHA_STAND[0], y: 0, z: GACHA_STAND[1] },
    look: { x: GACHA_MACHINE.x, z: GACHA_MACHINE.z },
    view: 'first',
    lookPitch: -0.3,
  },
  扭蛋角: {
    what: '大厅西墙扭蛋机东边三米，第三人称朝西看扭蛋机和金币罐',
    expect: '扭蛋机、金币罐背靠西墙中间那扇窗并排朝东，扭蛋机在北；只在真实办公室的大厅有',
    floor: 'lobby',
    // Straight east of the machine's spot (a camera off to the south grazes the dressing room's north wall and hides the
    // king), and high enough to look over the king's crown.
    stand: { x: GACHA_STAND[0] + 1.2, y: 0, z: GACHA_STAND[1] },
    look: { x: GACHA_MACHINE.x, z: (GACHA_MACHINE.z + COIN_JAR.z) / 2 },
    view: 'third',
    camDist: 4.5,
    camPitch: 0.7,
  },
  致谢墙: {
    what: '大厅东墙的致谢墙前，第一人称',
    expect: '东墙上一块竖板，列着办公室用到的上游项目；提示栏写按 E 查看',
    floor: 'lobby',
    stand: { x: THANKS_WALL.x - THANKS_WALL.stand - 2.4, y: 0, z: THANKS_WALL.z },
    look: { x: THANKS_WALL.x, z: THANKS_WALL.z },
    view: 'first',
    lookPitch: 0.2,
  },
  荣誉墙: {
    what: '大厅东墙北段的荣誉墙前四米，第一人称朝东看整面墙',
    expect: '标题带写全楼已合并多少个，三块里程碑牌（够数的金框亮着写达成日期，不够的暗着写还差多少），搁板上每周第一名的奖杯和下面的铜牌（任务名和个数），本周那块带红带子；只在大厅有，服务看板不在',
    floor: 'lobby',
    stand: { x: HONOR_WALL.x - 4.2, y: 0, z: HONOR_WALL.z },
    look: { x: HONOR_WALL.x, z: HONOR_WALL.z },
    view: 'first',
    lookPitch: 0.12,
  },
  荣誉墙前: {
    what: '荣誉墙的按 E 站位，第一人称朝东',
    expect: '提示栏写「荣誉墙 E 本周排行」；按 E 打开本周排行、全楼里程碑和往周奖杯的窗口',
    floor: 'lobby',
    stand: { x: HONOR_STAND[0], y: 0, z: HONOR_STAND[1] },
    look: { x: HONOR_WALL.x, z: HONOR_WALL.z },
    view: 'first',
    lookPitch: 0.05,
  },
  电梯: {
    what: '电梯门口',
    expect: '电梯门，提示栏写「电梯 E 选择楼层」',
    stand: { kind: 'elevator', back: 2.5 },
    look: { x: 8, z: 0 },
    view: 'third',
    camDist: 4,
    camPitch: 0.35,
  },
};

/** `--at`: a place's name, or `x,z` / `x,z,y` (meters; y 3 is the loft). */
export function placeOf(at: string): Place {
  if (PLACES[at]) return PLACES[at];
  const n = at.split(',').map(Number);
  if ((n.length === 2 || n.length === 3) && n.every(Number.isFinite)) return { what: `坐标 ${at}`, expect: '', stand: { x: n[0], y: n[2] ?? 0, z: n[1] }, view: 'third', camDist: 5, camPitch: 0.4 };
  throw new Error(`不认识的位置「${at}」。可用：${Object.keys(PLACES).join('、')}，或坐标 x,z[,y]`);
}

/** `--face`: 北 南 东 西 or degrees clockwise from north. North is -z, east is +x. Returns a point 10 m that way. */
export function faceOf(face: string, from: { x: number; z: number }): { x: number; z: number } {
  const deg = { 北: 0, 东: 90, 南: 180, 西: 270 }[face as '北'] ?? Number(face);
  if (!Number.isFinite(deg)) throw new Error(`--face 只认 北 南 东 西 或角度，收到「${face}」`);
  const r = (deg * Math.PI) / 180;
  return { x: from.x + Math.sin(r) * 10, z: from.z - Math.cos(r) * 10 };
}
