import type { Ctx } from '../../core/context';
import { visiting } from '../../shared/visitor';
import { registerStaffCardExtension } from '../staffcard/extensions';
import { JudgementRow } from './ui';

export function installDispatchJudgement(_ctx: Ctx) {
  registerStaffCardExtension(worker => !visiting() && worker.createdBy === 'herdr' ? new JudgementRow(worker) : undefined);
}
