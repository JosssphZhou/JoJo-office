/** One decoding pass, shared with the static fallback. Only HTTP origin-form targets are accepted. */
export function roomPath(target: string | undefined): string | undefined {
  try {
    if (!target?.startsWith('/') || target.startsWith('//') || target.includes('\\') || target.includes('#')) return;
    const pathname = decodeURIComponent(new URL(target, 'http://room').pathname);
    if (
      pathname.startsWith('//') ||
      /[\\\u0000-\u001f\u007f]/.test(pathname) ||
      pathname.split('/').some((part) => part === '.' || part === '..')
    )
      return;
    return pathname;
  } catch {
    return;
  }
}
