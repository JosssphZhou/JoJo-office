# Mac client

Agent 办公室 is an Electron wrapper around a local office, by default the one the herdr plugin starts at `http://127.0.0.1:4650/`. [Settings](#settings) picks another port.
It uses Chromium's default hardware acceleration and WebGL, with normal background throttling
and no added foreground frame limit. Actual frame rate depends on the scene and hardware;
Safari parity requires a measurement on the same machine and scene.
Background throttling stays on (`desktop/security.mjs`): with it off, Electron reports the page as
`visible` even while the window is minimized or fully covered, so the office could not drop to one
update a second there. A window in view without the focus is not throttled. The office itself draws it
at 60 frames a second, 30 on battery, which it reads from the page's `navigator.getBattery()`
(see [performance](performance.md)).
The client adds `tb=0` to office URLs so the web app does not mistake Electron for the
terminal browser and enable its lower resolution and 30 fps rendering policy.
The graphics quality setting (Settings → Personal → Graphics quality: low, medium, high; default high) works here as in a browser, and is remembered by the app's own profile.

Office audio disconnects inaudible branches: muted or zero-volume sounds, hidden-page ambience,
and the indoor or rooftop ambience outside your current location. Worker alerts still sound in
the background when office sounds are enabled. Jukebox and DJ music keep their separate volume
and continue in the background when audible. Muting disconnects the output immediately; unmuting
restores it without restarting the audio clock or the track. Scene quality and frame limits are unchanged.

This audio policy is served by the office web app. Update the office server and refresh the client
(⌘R) to load it. Repackaging the desktop app is not required for this change. A client restart also
loads it and preserves the saved window geometry in `window.json`.

## Build and install

On macOS, with the repository's Node.js version installed:

```sh
npm run desktop:build
ditto "desktop/out/Agent 办公室-darwin-arm64/Agent 办公室.app" "/Applications/Agent 办公室.app"
open -a "Agent 办公室"
```

The build prints the exact path (Intel Macs use `darwin-x64`). Electron and the packaging
dependencies are pinned in `desktop/package-lock.json`, independent of the web app dependencies.
The bundle is for local use and is not notarized. By default it is not signed either, and macOS then treats every
rebuild as a new app: it asks for the microphone again. To keep that answer across rebuilds, sign the build with
a code signing identity from your keychain, for example
`AGENT_OFFICE_DESKTOP_SIGN="Developer ID Application: <name> (<team>)" npm run desktop:build`.
The first signed build is still a new app to macOS and asks once. Back up an existing
installed bundle before replacing it, and quit that client before installing an update.
To run the source after building, use `npm run desktop:start`.

A Mac window never receives the Escape of ⌘Esc (the system hands it only ⌘ going down and up), and ⌘Esc is how a terminal window closes. So while its window has the focus, the client registers ⌘Esc as a system hot key and hands it to the page as ⌘Esc, only while a window is open in the page; it releases the hot key when its window loses the focus (`desktop/cmd-escape.mjs`). A client built before this change does not close terminal windows with ⌘Esc: rebuild and reinstall it.

The client does not bundle or replace the office server. Start an office first: open the herdr plugin
(`herdr plugin action invoke herdr-lobby.open`) or run `npm start -- --port 4650`. The client checks
`/api/health` every three seconds and loads the office once it answers. While the office is down it shows
a waiting page, and on recovery it restores the current page, including overview.

By default the client only waits. To have it start the office itself, give it the label of a launchd job
that runs the office (a property list in `~/Library/LaunchAgents/` with that `Label`). When the office is
down the client then runs `launchctl kickstart gui/$(id -u)/<label>`, without `-k`, at most every thirty
seconds. It never force-restarts a running service. If the job is missing, install it and the client
recovers.

## Settings

The client reads two values: the office's port (default `4650`) and the launchd job label (default none).
It takes each from the first of these that has it:

1. The environment: `AGENT_OFFICE_DESKTOP_PORT` and `AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL`. Only a client
   started from a terminal sees these, because an app opened from Finder gets no shell environment.
2. `config.json` in the client's data folder, `~/Library/Application Support/Agent 办公室/`, or the file
   `AGENT_OFFICE_DESKTOP_CONFIG` names:

   ```json
   { "port": 4650, "launchdLabel": "com.example.agent-office" }
   ```

3. `office.json` inside the app, which `npm run desktop:build` writes when it runs with
   `AGENT_OFFICE_DESKTOP_PORT` or `AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL` set.

A port outside 1–65535 or a label with anything but letters, digits, `.`, `_` and `-` is ignored.
Quit and reopen the client after changing a setting.

## Automatic local sign-in

When a herdr office listens on `127.0.0.1` without TLS or proxy mode and has
`AGENT_OFFICE_KING` set, the desktop client signs in as that name before loading the page.
A browser opened directly on the same port remains the existing local observer.
Native offices and offices without a king do not enable this entrance.
Set `AGENT_OFFICE_DESKTOP_LOGIN=0` on the server to disable it.

The server writes `~/.local/state/agent-office-desktop/<port>.json` with mode `0600`
in a directory owned by its OS user with mode `0700`. The desktop main process checks
ownership, permissions, file size and symlinks before reading it. Only the server's OS
user (or root) can read the token; another process with that same user's file access can
also redeem it. This trusts the local OS user and does not authenticate the application binary.
The password stays on the server.

The client exchanges the token in a POST body at `/desktop-login`, using Electron's
[session fetch API](https://www.electronjs.org/docs/latest/api/session#sesfetchinput-init).
It never puts credentials in the renderer, a URL or a log. Each token works once;
success consumes it and atomically writes the next token for another launch.
The session cookie is HttpOnly and SameSite=Lax, lives for at most fourteen days,
and is accepted only by that running server on loopback, with the exact office Host,
no `Forwarded` or `X-Forwarded-For` header and no cross-site Origin. Server shutdown removes the token file
and forgets the desktop sessions. Restart creates new credentials.
The server binds the session's name; a saved nickname or profile update cannot change it.
These sessions do not create an account, grant native-office administration or authorize
service-relay cookies. The LAN visitor listener has no exchange route and still returns
403 for private terminals, even with a copied desktop cookie.

Missing, unsafe or rejected credentials preserve the existing observer/sign-in behavior.
A local observer who chooses the king's name still cannot record manual out, ride or back
actions: the away handler requires a valid signed-in session. The separate fifteen-minute
OS idle check can record idle even without a signed-in page when away tracking is configured.

Update the server and rebuild the desktop client with `npm run desktop:build`.
A refresh of the old app cannot install this host change. Quit, back up and replace the
app using [Build and install](#build-and-install), then reopen it. Installation and service
restart must be scheduled by the person managing the running office.

For isolated unattended evidence, after installing desktop dependencies and building the
web assets, run `node --import tsx tests/browser/desktop-auto-login.mjs <evidence-directory>`
through the local test queue. It starts and closes its own office and invisible desktop
profiles, checks initial signed-in identity, a saved nickname, the real front-door E dialog
and away record, unsafe-file fallback, same-name anonymous refusal and visitor terminal 403.
Employee panes are simulated; the front-door camera is positioned through the debug entry.
It records 2x screenshots and JSON results. This does not replace Air keyboard/mouse acceptance.

## Use

### Screen sharing

Choose ☰ → Share screen, then select a window or screen in the macOS picker. The office TV on
the same floor shows the stream to other members, without joining microphone voice. Stop sharing
ends the stream. On older systems without a native picker, the client asks which capture source
to use. No screen is selected automatically, and system audio is not captured.

If macOS has denied screen recording, the client shows a permission message and an Open System
Settings button for Privacy & Security → Screen Recording. Enable the client there and reopen it.
The button opens settings; it does not grant access. Cancelling the picker leaves sharing off, and
the office TV says the screen wasn't shared.

A client built before screen sharing (it has no `preload.cjs` or `display-media.mjs`) refuses every
request at once. The office page tells you so on the TV and in a notice ("this desktop client can't
share screens: update it"); rebuild and reinstall it with the commands under
[Build and install](#build-and-install). Refreshing the page (⌘R) is not enough, since the fix is in
the client's own main process.

This fix changes the Electron host and its sandbox preload, so refreshing the old desktop binary
is insufficient. Update the office web assets, rebuild with `npm run desktop:build`, then quit,
back up and replace the old app using the installation commands above. Do not replace a running app.

For unattended verification, `tests/browser/screen-share.mjs` exercises the real menu and WebRTC
with two isolated members and Chromium fake display media. `tests/browser/desktop-screen-share.mjs`
starts the actual desktop entry in an invisible isolated profile, replacing the OS chooser with
the office's own frame and simulating denied OS permission. The real native picker and macOS
permission dialog still require verification on an authorized Mac. Both scripts take an isolated
loopback office URL and an evidence directory; they must never target an office in active use.

After building the web assets and installing `desktop/` dependencies, run the desktop regression
with `SCREEN_SHARE_EVIDENCE=<evidence-dir> node --import tsx --test desktop/test/screen-share-e2e.test.mjs`
(use the local test queue when required). It starts and closes its own office and clients, checks
decoded video on the same floor, stopping the stream, and the denied-permission settings action.
The test skips when Electron is absent. OS capture and permission responses are test substitutes;
this check does not verify the real system picker or grant screen-recording permission.

Opening the app starts in first person. Click the scene to engage mouse-look; the existing
office controls, projection video and the card-table room's J shortcut (when the office has those on) are unchanged.
The View menu provides refresh (⌘R), first person (⌘1), overview (⌘2), fullscreen (⌃⌘F) and developer tools.
Local HTTP(S) popups on `127.0.0.1`, `localhost` or `::1`, such as Balatro, stay in a separate
client window; non-local HTTP(S) links open in the system browser. Other URL schemes are blocked.
Audio/video playback does not require microphone permission. Microphone capture is available only to
the configured office origin in the top frame, for audio-only requests. The app asks for explicit
confirmation, then asks macOS for microphone access if its decision is still pending. Canceling,
OS denial or navigation during confirmation leaves access denied; camera capture stays disabled.
Permission checks never open dialogs, and page navigation clears the app-level consent.
The packaged app includes `NSMicrophoneUsageDescription`; an older installed client must be rebuilt
and installed separately before this fix takes effect. This change does not alter system privacy settings. The renderer has no Node.js access and runs sandboxed.

### Fullscreen

Fullscreen is immersive: the window covers the screen it is on, without a Space of its own, and the menu bar and the Dock are hidden, so nothing slides down when the mouse reaches the top of the screen. ⌃⌘F, View → 开关全屏 and the green button all enter it. The green button first plays macOS's own fullscreen animation, then the client switches to immersive fullscreen; the two never stand together. To leave, press ⌃⌘F again or choose ☰ → Exit full screen, which the menu shows only in this client while it is fullscreen. Esc does not leave fullscreen. A page that asks for fullscreen, such as the projector's film, also gets immersive fullscreen, and closing it returns the window to how it was before.

⌘Tab to another app shows that app's menu bar and Dock as usual. Switching back hides them again. With two displays, the window fills the display it is on, and both displays' menu bars stay hidden while the office is the app in front. Closing the app in fullscreen reopens it in fullscreen on the same display.

Electron's simple fullscreen only sets the menu bar to hide automatically, so the client hides it with a small native module, `desktop/presentation.m`. `npm run desktop:build` compiles it with Xcode's `clang` against the building Node.js's Node-API headers. A source run (`npm run desktop:start`) needs `node desktop/native.mjs` first; without it, fullscreen still works, but the menu bar slides down at the top of the screen. A client built before 0.1.1 uses macOS's own fullscreen: rebuild and reinstall it.

The window's own fullscreen isn't visible to the page, so the client marks it on the page (`desktop/fullscreen.mjs`) for the hidden pointer in fullscreen ([camera controls](camera-controls.md)). A client built before that still hides it on a screen without a notch, where the fullscreen page is exactly the screen's size; rebuild and reinstall the client for notched MacBook screens.

Window size, position and fullscreen state are stored in `window.json` under Electron's
`app.getPath('userData')` directory (normally `~/Library/Application Support/Agent 办公室/`).
Opening the app again brings the single main window forward. Closing all windows exits the app;
you can also quit from the app menu. If a monitor has been disconnected, an off-screen saved
position falls back to a centered window.

## Layout and verification

`desktop/main.mjs` composes the window and menus. A main-process failure nothing else catches is appended to
`~/Library/Logs/Agent 办公室/main.log` and the client keeps running, instead of Electron's "Uncaught Exception" dialog.
`service.mjs` monitors the server with one `node:http` request per check, not `fetch`: Electron 44's `fetch` throws
`setTypeOfService EINVAL` outside the request when the office resets the connection while restarting.
`node --import tsx --test desktop/test/connection.test.mjs` reproduces that reset under Electron's own Node.
`config.mjs` reads the port and label, `auto-login.mjs` exchanges the private local token, `security.mjs` handles navigation and permissions,
`microphone.mjs` handles document-scoped native microphone consent. `display-media.mjs` handles capture and the restricted screen-settings IPC, `preload.cjs` exposes
only screen permission status, the fixed settings action and leaving fullscreen, and `window-state.mjs` persists geometry.
`fullscreen.mjs` runs immersive fullscreen and tells the page when the window is fullscreen. `presentation.m` hides the menu bar for it; `native.mjs` compiles it.
`build.mjs` builds the icon from the editable SVG and packages only these runtime files.
The automatic sign-in server module lives in `src/server/desktop-login/`; its HTTP route joins the route registry.

`npm test` includes desktop outage/recovery and security checks. Run `npm run typecheck`,
`npm run build`, and the relevant behavior tests for the web app: existing HTTP integration tests need the
built `dist/public` assets. Run `npm run desktop:build` to package the client.
For desktop acceptance, launch the installed bundle on the authorized Mac, verify pointer lock,
WASD, fullscreen, external links and repeat activation, plus projection audio/video and Balatro if the office has them on. Capture
first-person, overview and employee-card screenshots from the client window. Do not type into
agent terminals or use their jump-to-pane control during testing. Do not stop a running office for outage testing; use an isolated test server or the automated outage test.

竖屏录制时可将窗口拖成竖长条，最小宽度为 360 像素，最小高度仍为 480 像素。窗口宽高比小于 1 后自动切换镜头与界面布局，恢复横屏后使用原布局；退出再打开会保留竖屏窗口尺寸。详见[镜头操作](camera-controls.md#竖屏录制)。

Microphone regression checks: `node --test desktop/test/microphone.test.mjs desktop/test/security.test.mjs desktop/test/screen-share.test.mjs`. These verify consent and refusal logic with injected Electron dependencies; they do not claim real microphone input or a system permission dialog was exercised.
