// The skill cards in the main conversation's hand (hand.ts), in the order they are dealt. Change the hand here:
// a card is its name, the slash command it types into the main conversation's pane, the line shown while it is
// held up, the kit icon drawn on its face and the toy color behind the icon (ui.css). Names and lines are the
// dictionary's English keys (i18n/locales).
import type { IconName } from '../../ui/kit';

export type CardTone = 'sky' | 'berry' | 'leaf' | 'grape' | 'sun' | 'wood' | 'sea' | 'stone';

export interface SkillCard {
  name: string;
  command: string;
  blurb: string;
  icon: IconName;
  tone: CardTone;
}

export const SKILL_CARDS: readonly SkillCard[] = [
  { name: 'Hand off', command: '/handoff', blurb: 'Write this conversation up as a handoff for someone else to carry on', icon: 'handshake', tone: 'sky' },
  { name: 'Grill', command: '/grilling', blurb: 'Ask question after question until the idea is clear', icon: 'help', tone: 'berry' },
  { name: 'Write spec', command: '/to-spec', blurb: 'Write what was agreed up as a spec', icon: 'file-text', tone: 'leaf' },
  { name: 'Review', command: '/code-review', blurb: 'Check a change for problems', icon: 'scan-eye', tone: 'grape' },
  { name: 'Find the way', command: '/wayfinder', blurb: 'Map a big job first, then break it down one piece at a time', icon: 'map', tone: 'sun' },
  { name: 'Grill and note', command: '/grill-with-docs', blurb: 'Ask questions and write the answers into the docs', icon: 'notebook-pen', tone: 'wood' },
  { name: 'Second opinion', command: '/chatgpt-pro', blurb: 'Ask ChatGPT Pro for a written opinion', icon: 'message-square', tone: 'sea' },
  { name: 'Debug', command: '/diagnosing-bugs', blurb: 'Reproduce it reliably first, then find the cause', icon: 'wrench', tone: 'stone' },
];
