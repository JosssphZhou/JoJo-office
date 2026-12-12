import { packager } from '@electron/packager';
import sharp from 'sharp';
import { mkdir, mkdtemp, copyFile, readFile, writeFile } from 'node:fs/promises';
import { readDesktopConfig } from './config.mjs';
import { compilePresentation } from './native.mjs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

if (process.platform !== 'darwin') throw new Error('Build the Mac client on macOS.');
const root = import.meta.dirname;
const output = path.join(root, 'out');
await mkdir(output, { recursive: true });
const stage = await mkdtemp(path.join(output, 'stage-'));
await mkdir(path.join(stage, 'assets'));
for (const file of ['auto-login.mjs', 'main.mjs', 'config.mjs', 'security.mjs', 'microphone.mjs', 'display-media.mjs', 'preload.cjs', 'service.mjs', 'window-state.mjs', 'fullscreen.mjs', 'cmd-escape.mjs', 'waiting.html', 'package.json']) {
  await copyFile(path.join(root, file), path.join(stage, file));
}
await copyFile(path.join(root, 'assets/icon.svg'), path.join(stage, 'assets/icon.svg'));
// What hides the menu bar in fullscreen (presentation.m); a native module, so it stays outside the asar archive.
compilePresentation(path.join(stage, 'presentation.node'));
// A client for an office on another port, or one with a launchd job to start, can have that built in: set
// AGENT_OFFICE_DESKTOP_PORT and AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL while building (see config.mjs).
const { AGENT_OFFICE_DESKTOP_PORT: port, AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL: label } = process.env;
if (port || label) {
  const built = readDesktopConfig({ env: process.env, files: [] });
  await writeFile(path.join(stage, 'office.json'), JSON.stringify({ port: port ? built.port : undefined, launchdLabel: built.launchdLabel }, null, 2) + '\n');
  console.log(`Built in: port ${port ? built.port : '(default)'}, launchd job ${built.launchdLabel ?? '(none)'}`);
}
const iconset = path.join(stage, 'office.iconset');
await mkdir(iconset);
const svg = await readFile(path.join(root, 'assets/icon.svg'));
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    await sharp(svg).resize(size * scale).png().toFile(path.join(iconset, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`));
  }
}
const icon = path.join(stage, 'office.icns');
execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', icon]);
const results = await packager({
  dir: stage, out: output, name: 'Agent 办公室', executableName: 'AgentOffice',
  appBundleId: 'local.agent-office.desktop', appCategoryType: 'public.app-category.productivity',
  platform: 'darwin', arch: process.arch, electronVersion: '44.5.1',
  icon, asar: { unpack: '*.node' }, overwrite: true, prune: false,
  ignore: [/office\.iconset/, /office\.icns/],
  extendInfo: { CFBundleDisplayName: 'Agent 办公室', NSMicrophoneUsageDescription: '办公室使用麦克风进行会议、语音聊天和本地识别「不理」。' },
  // AGENT_OFFICE_DESKTOP_SIGN names a signing identity (for the team, "Developer ID Application: YIQI XIE (ANVS3UQK9W)").
  // macOS keys the microphone permission to the signature: an unsigned build is a new app to it after every rebuild,
  // a signed one keeps the answer across rebuilds.
  osxSign: process.env.AGENT_OFFICE_DESKTOP_SIGN ? { identity: process.env.AGENT_OFFICE_DESKTOP_SIGN } : false, osxNotarize: false,
});
console.log(`Built: ${path.join(results[0], 'Agent 办公室.app')}`);
console.log('Install with: ditto "' + path.join(results[0], 'Agent 办公室.app') + '" "/Applications/Agent 办公室.app"');
