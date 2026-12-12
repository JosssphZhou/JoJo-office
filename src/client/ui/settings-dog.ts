import { tr } from '../i18n';
// ⚙️ Settings' Office dog, under Building: its name, and its breed and coat as buttons, for everyone
// on the floor (see server/dog.ts).
import type { Net } from '../net';
import { store } from '../state';
import { DOG_BREEDS, DOG_BREED_NAMES, DOG_COATS, DOG_COAT_NAMES, DOG_NAME_MAX, cleanDogName, dogBreed } from '../../shared/dog';
import { h } from './dom';

/** The setting, made by `frame` from what goes in it, and how to paint it afresh when the dog changes. */
export function dogSetting(net: Net, frame: (body: Node[]) => HTMLElement): { section: HTMLElement; paint: () => void } {
  const dogInput = h('input.ui-input', { type: 'text', maxlength: DOG_NAME_MAX, 'aria-label': tr("The dog’s name"), spellcheck: 'false', autocomplete: 'off' }) as HTMLInputElement;
  const dogSave = h('button.ui-btn.primary', { type: 'button' }, tr("Rename"));
  const breedRow = h('div.ui-seg', { role: 'radiogroup', 'aria-label': tr("Breed") });
  const coatRow = h('div.ui-swatches', { role: 'radiogroup', 'aria-label': tr("Coat") });
  const dogSection = frame([h('div.ui-field-row', {}, dogInput, dogSave), breedRow, coatRow]);
  const paintDog = () => {
    const dog = store.dog;
    dogSection.classList.toggle('hidden', !dog);
    if (!dog) return;
    dogInput.placeholder = dog.name;
    const breed = dogBreed(dog.breed);
    breedRow.replaceChildren(
      ...DOG_BREEDS.map((b) =>
        h(
          'button.ui-chip',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(b === breed),
            class: b === breed ? 'on' : '',
            onclick: () => b !== dogBreed(store.dog?.breed) && net.send({ t: 'dog.breed', breed: b }),
          },
          tr(DOG_BREED_NAMES[b]),
        ),
      ),
    );
    coatRow.replaceChildren(
      ...DOG_COATS.map(([body, light], i) =>
        h('button.ui-swatch', {
          type: 'button',
          role: 'radio',
          title: tr(DOG_COAT_NAMES[i]),
          'aria-label': tr(DOG_COAT_NAMES[i]),
          'aria-checked': String(i === dog.coat),
          class: i === dog.coat ? 'sel' : '',
          style: `background:linear-gradient(135deg, ${body} 55%, ${light} 55%)`,
          onclick: () => i !== store.dog?.coat && net.send({ t: 'dog.coat', coat: i }),
        }),
      ),
    );
  };
  paintDog();
  const renameDog = () => {
    const name = cleanDogName(dogInput.value);
    if (!name) return dogInput.focus();
    net.send({ t: 'dog.name', name });
    dogInput.value = '';
  };
  dogSave.addEventListener('click', renameDog);
  dogInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') renameDog();
  });

  return { section: dogSection, paint: paintDog };
}
