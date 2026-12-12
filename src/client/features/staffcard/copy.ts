import { tr } from '../../i18n';
const errors: Record<string, string> = {
  "没能切到这个窗格，它可能已经关了。": "Could not open this pane",
  "没有内容可发。": "There is nothing to send.",
  "没能把话发进这个窗格，它可能已经关了。": "Could not send to this pane",
  "话已发进窗格，但回车没按成。": "The reply was typed, but Enter could not be pressed.",
  "这个员工已经不在了。": "This employee is no longer here.",
  "他现在没有在等你回复。": "This employee is not waiting for a reply.",
  "话已发出，但他还没有反应。": "Reply sent; the employee has not responded yet."
};
/** Translate known service errors only; unknown messages stay verbatim. */
export const deskError = (text: string): string => Object.hasOwn(errors, text) ? tr(errors[text]) : text;
