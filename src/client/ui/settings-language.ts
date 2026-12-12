import { getLanguage, languages, setLanguage, tr } from '../i18n';
import { h, toast } from './dom';

export function languageSetting(): HTMLElement {
  const select = h('select.ui-input.auto', { 'aria-label': tr('Language') }, ...languages.map(({ locale, name }) =>
    h('option', { value: locale, selected: locale === getLanguage() }, name),
  )) as HTMLSelectElement;
  select.addEventListener('change', () => {
    if (setLanguage(select.value)) location.reload();
    else { select.value = getLanguage(); toast(tr('Could not save the language. Allow local storage and try again.')); }
  });
  return h('div', {}, select);
}
