/**
 * The page never turns on xterm's own mouse reports: the wheel goes to herdr (live.scroll), which
 * hands it to a program that asked for the mouse. So should a frame carry a request for them
 * (DECSET 9, 1000-1006, 1015 and 1016), it is left out of what is written.
 */
export const stripMouse = (data: string): string => data.replace(/\x1b\[\?(?:9|100[0-6]|101[56])[hl]/g, '');
