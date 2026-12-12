/**
 * The visitor office (`agent-office visitor`, see shared/visitor.ts): a tag in the corner that says
 * what you're looking at is a demo. What a visitor can't do is taken out where it lives, each by a
 * check of `visiting()`; nothing is switched off from here.
 */
import { tr } from '../../i18n';
import type { Ctx } from '../../core/context';
import { visiting } from '../../shared/visitor';
import { h } from '../../ui/dom';
import { icon } from '../../ui/kit';
import './ui.css';

export function installVisitor(_ctx: Ctx) {
  if (!visiting()) return;
  const hud = document.getElementById('hud');
  if (!hud) return;
  hud.append(h('div.ui-tag.visitor-tag', {}, icon('eye', { size: 12 }), tr("Visitor mode · demo data")));
}
