import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

test('adding one dictionary makes a new language available with English fallback through Vite', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'office-language-'));
  let server: Awaited<ReturnType<typeof createServer>> | undefined;
  try {
    await cp(path.join(import.meta.dirname, '../src/client/i18n'), root, { recursive: true });
    // A deliberately partial test dictionary; no application registry or UI code is changed.
    await writeFile(path.join(root, 'locales/fr.json'), JSON.stringify({ locale: 'fr', name: 'Français', messages: { Settings: 'Paramètres' } }));
    server = await createServer({ configFile: false, root, logLevel: 'silent', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } });
    const ui = await server.ssrLoadModule('/index.ts');
    assert.ok(ui.languages.some((l: { locale: string; name: string }) => l.locale === 'fr' && l.name === 'Français'));
    assert.equal(ui.setLanguage('fr'), true);
    assert.equal(ui.tr('Settings'), 'Paramètres');
    assert.equal(ui.tr('Language'), 'Language');
    assert.equal(ui.trf('{0} needs you', '用户 {1}'), '用户 {1} needs you');
  } finally {
    await server?.close();
    await rm(root, { recursive: true, force: true });
  }
});
