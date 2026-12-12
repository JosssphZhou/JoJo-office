import { desktopConfig } from './config.mjs';

/** The office this client opens (see config.mjs). */
export const OFFICE = desktopConfig.url;

// Local pages stay in the app; only the office itself receives game permissions.
export function destination(raw) {
  try {
    const url = new URL(raw);
    if (url.username || url.password) return 'blocked';
    if (['http:', 'https:'].includes(url.protocol)
      && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return 'local';
    return ['http:', 'https:'].includes(url.protocol) ? 'external' : 'blocked';
  } catch { return 'blocked'; }
}

export const webPreferences = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  webgl: true,
  backgroundThrottling: true,
  autoplayPolicy: 'no-user-gesture-required',
};

export function protectContents(contents, openExternal) {
  const external = (url) => { void openExternal(url).catch(() => {}); };
  const navigate = (event, url) => {
    if (event.isMainFrame === false) return;
    url = event.url ?? url;
    const target = destination(url);
    if (target === 'local') return;
    event.preventDefault();
    if (target === 'external') external(url);
  };
  contents.on('will-navigate', navigate);
  contents.on('will-redirect', navigate);
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    const target = destination(url);
    if (target === 'local') {
      return { action: 'allow', overrideBrowserWindowOptions: {
        title: 'Agent 办公室', width: 1200, height: 800, webPreferences,
      } };
    }
    if (target === 'external') external(url);
    return { action: 'deny' };
  });
}

export function configurePermissions(session, microphone) {
  // Pointer lock/fullscreen are the office controls. OS media access is not granted silently.
  const allowed = (permission, origin, details = {}) => {
    try {
      if (new URL(origin).origin !== OFFICE || destination(origin) !== 'local') return false;
      // Electron 44.5.1 reports display capture as media with no device mediaTypes.
      // Device requests use the separate, explicit microphone consent path. Newer
      // hosts use the separate display-capture permission instead.
      if (permission === 'media') return Array.isArray(details.mediaTypes) && details.mediaTypes.length === 0
        && new URL(details.securityOrigin).origin === OFFICE;
      return ['pointerLock', 'fullscreen', 'clipboard-sanitized-write', 'display-capture'].includes(permission);
    } catch { return false; }
  };
  session.setPermissionCheckHandler((contents, permission, origin, details = {}) => {
    if (permission === 'media' && details.mediaType === 'video') return false;
    if (permission === 'media' && details.mediaType === 'audio') return microphone?.check(contents, origin, details) ?? false;
    return allowed(permission, origin, details);
  });
  session.setPermissionRequestHandler((contents, permission, callback, details = {}) => {
    if (permission === 'media' && Array.isArray(details.mediaTypes) && details.mediaTypes.includes('audio')) {
      if (!microphone) { callback(false); return; }
      void microphone.request(contents, details).then(callback, () => callback(false));
      return;
    }
    callback(allowed(permission, details.requestingUrl || contents?.getURL() || '', details));
  });
}
