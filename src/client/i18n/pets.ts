import { tr } from './index';
export const petName = (name: string): string => name === '不理' ? tr('Buli') : name === '卡皮' ? tr('Kapi') : name;
