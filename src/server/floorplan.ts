import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { canLabel, cleanLabel, cleanPlan, rowDesks, signColor, type DeskLabel, type FloorPlan } from '../shared/floorplan.js';
import type { FloorShape, TableLayout } from '../shared/long-table.js';
import { DESK_BY_ID, WING } from '../shared/layout.js';

/**
 * A floor's own layout: the signs over its desks, and how far its back office is built out. Saved in
 * .agent-office/floorplan.json.
 */
export class FloorPlanStore {
  private plan: FloorPlan;
  private file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'floorplan.json');
    this.plan = this.load();
  }

  state(): FloorPlan {
    return { wing: this.plan.wing, labels: { ...this.plan.labels }, ...(this.plan.table ? { table: { ...this.plan.table } } : {}) };
  }

  get wing(): number {
    return this.plan.wing;
  }

  /** What the floor is built as, for the pets finding their way round it: its long table, or how far its back office goes. */
  get shape(): FloorShape {
    return this.plan.table ?? this.plan.wing;
  }

  /** The long table a project floor seats its team at, or none (the desks). Worked out from who's there each time, never saved. */
  get table(): TableLayout | undefined {
    return this.plan.table;
  }

  /** Sizes the table for the roster; whether that changed anything. Only its size counts: what else it says (the lobby's dice table, see herdr.ts) comes the same every time. */
  fitTable(layout: TableLayout | undefined): boolean {
    const old = this.plan.table;
    if (old?.sides === layout?.sides && old?.head === layout?.head) return false;
    this.plan.table = layout && { ...layout };
    return true;
  }

  /** Hangs a sign over a desk, or takes it down (no text). What it did, for the toast, or why it couldn't. */
  label(deskId: string, text: unknown, color: unknown, by: string): { label?: DeskLabel; old?: DeskLabel } | string {
    if (!canLabel(deskId)) return 'Only a desk can have a sign over it';
    const clean = cleanLabel(text);
    const old = this.plan.labels[deskId];
    if (!clean) {
      if (!old) return {};
      delete this.plan.labels[deskId];
      this.save();
      return { old };
    }
    const label: DeskLabel = { text: clean, color: signColor(color), by, at: Date.now() };
    this.plan.labels[deskId] = label;
    this.save();
    return { label, old };
  }

  /** Knocks the back office out another row: the ids of the desks that came with it, or why not. */
  expand(): string[] | string {
    if (this.plan.wing >= WING.rows) return "The back office can't go back any further";
    this.plan.wing++;
    this.save();
    return rowDesks(this.plan.wing).map((d) => d.id);
  }

  /** Walls up the back office's last row, unless someone's working there (`taken`). What went, or why not. */
  shrink(taken: (deskId: string) => boolean): string[] | string {
    if (this.plan.wing <= 0) return 'There is no back office to wall up';
    const desks = rowDesks(this.plan.wing);
    const busy = desks.find((d) => taken(d.id));
    if (busy) return `Someone's at ${DESK_BY_ID.get(busy.id)?.label ?? 'a desk'} back there: send them home first`;
    this.plan.wing--;
    this.save();
    return desks.map((d) => d.id);
  }

  private load(): FloorPlan {
    if (!existsSync(this.file)) return cleanPlan(undefined);
    try {
      return cleanPlan(JSON.parse(readFileSync(this.file, 'utf8')));
    } catch {
      // a broken file just means the office as it comes
      return cleanPlan(undefined);
    }
  }

  private save() {
    try {
      writeFileSync(this.file, JSON.stringify(this.plan, null, 2), { mode: 0o600 });
    } catch {
      // disk issues shouldn't take the office down
    }
  }
}
