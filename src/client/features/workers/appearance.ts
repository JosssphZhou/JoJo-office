import type { WorkerAction, WorkerTask } from '../../../shared/protocol';
import type { ShownPr } from '../../../shared/status';
import type { Worker } from '../../world/character';
import type { Laptop } from './laptop';

/** Only changed pane fields reach the existing model; unrelated usage updates leave cards alone. */
export class WorkerAppearance {
  private readonly shown = new Map<string, string | undefined>();

  constructor(private readonly model: Worker) {}

  private update(key: string, value: unknown, apply: () => void) {
    const signature = JSON.stringify(value);
    if (this.shown.has(key) && this.shown.get(key) === signature) return;
    apply();
    this.shown.set(key, signature);
  }

  pr(pr: ShownPr | undefined) {
    this.update('pr', pr, () => this.model.setPr(pr));
  }

  sync(action: WorkerAction | undefined, pr: ShownPr | undefined, lost: boolean, task: WorkerTask | undefined) {
    this.update('action', action, () => this.model.setAction(action));
    this.pr(pr);
    this.update('lost', lost, () => this.model.setLost(lost));
    this.update('task', task, () => this.model.setTask(task));
  }

  placeholder(laptop: Laptop, text: Parameters<Laptop['setPlaceholder']>[0]) {
    // Reseating can replace the device while keeping this employee's model.
    this.update('device', laptop.root.uuid, () => { this.shown.delete('placeholder'); });
    this.update('placeholder', text, () => laptop.setPlaceholder(text));
  }
}
