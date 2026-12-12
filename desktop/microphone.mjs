import { OFFICE } from './security.mjs';

const officeOrigin = raw => {
  try { const url = new URL(raw); return !url.username && !url.password && url.origin === OFFICE; }
  catch { return false; }
};

/** Document-scoped consent. A permission check only reads an existing decision. */
export function microphonePermission({ dialog, BrowserWindow, systemPreferences, platform = process.platform }) {
  const states = new WeakMap();
  const valid = (contents, origin, details) => {
    try {
      return !!contents && !contents.isDestroyed() && details.isMainFrame === true
        && officeOrigin(origin) && officeOrigin(details.requestingUrl)
        && (details.securityOrigin === undefined || officeOrigin(details.securityOrigin))
        && officeOrigin(contents.getURL())
        && contents.mainFrame === contents.mainFrame.top && officeOrigin(contents.mainFrame.url);
    } catch { return false; }
  };
  const stateOf = contents => {
    let state = states.get(contents);
    if (!state) {
      state = { generation: 0, granted: false, pending: false };
      states.set(contents, state);
      const revoke = () => { state.generation++; state.granted = false; };
      contents.on('did-start-navigation', revoke);
      contents.once('destroyed', revoke);
    }
    return state;
  };
  const osGranted = () => platform !== 'darwin' || systemPreferences.getMediaAccessStatus('microphone') === 'granted';
  return {
    check(contents, origin, details) {
      if (details.mediaType !== 'audio' || (details.mediaTypes !== undefined && !(details.mediaTypes.length === 1 && details.mediaTypes[0] === 'audio'))
        || !valid(contents, origin, details) || !states.get(contents)?.granted) return false;
      try { return osGranted(); } catch { return false; }
    },
    async request(contents, details) {
      if (!Array.isArray(details.mediaTypes) || details.mediaTypes.length !== 1 || details.mediaTypes[0] !== 'audio'
        || (details.mediaType !== undefined && details.mediaType !== 'audio') || !valid(contents, details.requestingUrl, details)) return false;
      const state = stateOf(contents);
      // One answer per document: a page that stops and restarts its capture is not asked again.
      if (state.granted && !state.pending) { try { if (osGranted()) return true; } catch {} }
      if (state.pending) return false;
      state.pending = true;
      state.granted = false;
      const generation = state.generation, frame = contents.mainFrame;
      const current = () => state.generation === generation && contents.mainFrame === frame && valid(contents, details.requestingUrl, details);
      try {
        const owner = BrowserWindow.fromWebContents(contents);
        const options = { title: '麦克风', message: '允许办公室使用麦克风进行语音聊天？', buttons: ['允许', '取消'], defaultId: 1, cancelId: 1, noLink: true };
        const { response } = await (owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options));
        if (response !== 0 || !current()) return false;
        if (platform === 'darwin') {
          const status = systemPreferences.getMediaAccessStatus('microphone');
          if (status !== 'granted' && (status !== 'not-determined' || !await systemPreferences.askForMediaAccess('microphone'))) return false;
        }
        if (!current() || !osGranted()) return false;
        state.granted = true;
        return true;
      } catch { return false; }
      finally { state.pending = false; }
    },
  };
}
