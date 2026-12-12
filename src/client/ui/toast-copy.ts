import type { ServerMsg } from '../../shared/protocol';
import { tr, trf } from '../i18n';

/** User names and paths stay literal; only authored parameters (such as built-in map names) translate. */
export function toastCopy(msg: Extract<ServerMsg, { t: 'toast' }>): string {
  return msg.args ? trf(msg.text, ...msg.args.map(a => typeof a === 'string' ? a : tr(a.key))) : tr(msg.text);
}
