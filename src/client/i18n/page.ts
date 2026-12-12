/** No observer or whole-DOM text replacement: only authored HTML explicitly marked for translation. */
export function translatePage(doc: Document, translate: (source: string) => string, locale: string): void {
  doc.documentElement.lang = locale;
  for (const el of doc.querySelectorAll<HTMLElement>('[data-i18n]')) {
    el.textContent = translate(el.dataset.i18n!);
  }
  for (const attr of ['title', 'aria-label', 'placeholder']) {
    for (const el of doc.querySelectorAll(`[data-i18n-${attr}]`)) {
      el.setAttribute(attr, translate(el.getAttribute(`data-i18n-${attr}`)!));
    }
  }
}
