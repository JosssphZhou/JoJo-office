// The wardrobe's pieces made as models (see wear-catalog.ts and blender/scripts/build_wear.py): each file
// the catalog names is there, named as the LAN visitor door hands model files out, painted all over by the
// catalog (a material it has no colour for comes out magenta), and with no textures of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { lanAsset } from '../src/server/lan-visitor/http.ts';
import { WEAR_CATALOG } from '../src/client/world/character/wear-catalog.ts';
import { openModel } from './glb.ts';

const MODELS = new URL('../src/client/models/', import.meta.url);

/** The folder (under models/) holding the model registered as `name` in wear-models.ts. */
function folderOf(name: string): string {
  const folders = readdirSync(MODELS).filter((f) => f.startsWith('wear-') && existsSync(new URL(`${f}/${name}.glb`, MODELS)));
  assert.equal(folders.length, 1, `${name}.glb is in one wear-* folder`);
  return folders[0];
}

test('every wardrobe model is there, downloadable by a LAN visitor and painted all over by the catalog', () => {
  const pieces = WEAR_CATALOG.filter((e) => e.model);
  assert.ok(pieces.length >= 21, 'the first batch of pieces is in the catalog');
  for (const e of pieces) {
    const model = e.model!;
    // Vite names the built file after it (wear-sword-<hash>.glb), and the LAN door lets that name through.
    assert.ok(lanAsset(`/assets/${model}-Ab12_cd-3.glb`), `${model}: a LAN visitor can download it`);
    const { gltf } = openModel(`${folderOf(model)}/${model}`);
    assert.equal((gltf as { images?: unknown[] }).images?.length ?? 0, 0, `${e.id}: no textures`);
    const names = (gltf.materials ?? []).map((m) => m.name ?? '');
    assert.ok(names.length > 0, `${e.id}: has materials`);
    for (const name of names) assert.ok(e.paint && Object.hasOwn(e.paint, name), `${e.id}: the catalog has a colour for its material ${name}`);
  }
});
