#!/bin/zsh
# Makes the browser build of the Balatro installed on this Mac, for the boss's monitor to play in the office.
#
# Everything it makes goes under ~/.local/state/agent-office-balatro-web (a copy of the game's Lua files with
# a few patches, the zipped game, and the love.js bundle in web/). Nothing of the game is written anywhere in
# the repository, and the office serves the bundle to this machine only. Run it again after the game updates.
#
#   scripts/balatro-web/build.sh
#
# Needs the game at /Applications/Balatro.app (BALATRO_APP changes that), node, npm, python3, rsync and zip.
# KEEP_TUTORIAL=1 leaves the first-run tutorial in (it's skipped by default).
set -e
HERE=${0:A:h}
APP=${BALATRO_APP:-/Applications/Balatro.app}
GAME="$APP/Contents/Resources/game"
OUT=${AGENT_OFFICE_BALATRO_WEB_HOME:-$HOME/.local/state/agent-office-balatro-web}
MEMORY=${MEMORY:-1073741824}

[ -f "$GAME/main.lua" ] || { echo "No game found at $GAME (set BALATRO_APP to where Balatro.app is)." >&2; exit 1; }
mkdir -p "$OUT" && cd "$OUT"
[ -d node_modules/love.js ] || { [ -f package.json ] || npm init -y >/dev/null; npm i love.js@11.4.1 >/dev/null; }

# A copy of the game's files, without the intro videos (the browser build has no video).
rm -rf src && mkdir src
rsync -a --exclude '.DS_Store' --exclude 'resources/videos' "$GAME/" src/
cp "$HERE/shim.lua" src/shim.lua

# What the browser build lacks, and what it can't do:
#  - the shim (jit, bit, love.platform, a whole-number-safe math.randomseed, the save thread's work) loads first;
#  - WebGL 1 takes no mipmaps on textures that aren't a power of two, and wants constant loop bounds in shaders;
#  - saves load straight from the local files, since the load thread has no cloud to ask;
#  - there are no threads at all, so the save thread's loop becomes one pass, which the shim runs every frame.
python3 - <<'PY'
import re, os
def edit(path, fn):
    s = open(path).read()
    t = fn(s)
    open(path, 'w').write(t)
for f in ['main.lua', 'engine/load_manager.lua', 'engine/save_manager.lua', 'engine/sound_manager.lua']:
    edit('src/' + f, lambda s: 'require "shim"\n' + s)
edit('src/resources/shaders/hologram.fs', lambda s: s.replace('-glow_samples', '-4').replace('<= glow_samples', '<= 4'))
def game(s):
    s = s.replace('mipmaps = true', 'mipmaps = false')
    s = s.replace('if G.LOAD_HANDLER.LOCAL_FILES and G.LOAD_HANDLER.LOCAL_FILES[_file] then', 'if true then', 1)
    s = s.replace("G.LOAD_HANDLER.FILE_STATUS[_file]._status = G.FILES[_file] and 'OK' or 'NOT FOUND'", "G.LOAD_HANDLER.FILE_STATUS[_file]._status = G.FILES[_file] and 'OK' or 'NOT FOUND'\n        G.LOAD_HANDLER.loading = true", 1)
    if not os.environ.get('KEEP_TUTORIAL'):
        s = s.replace("G.SETTINGS.tutorial_complete = get_cloud_flag('tutorial_complete')", 'G.SETTINGS.tutorial_complete = true', 1)
    return s
edit('src/game.lua', game)
def saver(s):
    head = 'local status, message = pcall(function()\n    while true do'
    tail = '        love.timer.sleep(0.01)  -- Small sleep to avoid CPU hogging\n    end\nend)'
    assert head in s and tail in s, "the save thread's loop has changed; the shim can't run it"
    return s.replace(head, 'function SAVE_PASS()\n    do', 1).replace(tail, '    end\nend\nlocal status, message = true, nil', 1)
edit('src/engine/save_manager.lua', saver)
# The browser has no borderless window: a window in the frame, not the browser's full screen.
edit('src/globals.lua', lambda s: s.replace("screenmode = 'Borderless'", "screenmode = 'Windowed'", 1))
# The run is saved 5 seconds after it changes rather than 30, so a reload of the office loses little of it.
edit('src/globals.lua', lambda s: s.replace('self.F_SAVE_TIMER = 30', 'self.F_SAVE_TIMER = 5', 1))
# The window follows the page's canvas (fit.js) and draws a pixel for every pixel of the screen, as the Mac
# build does: resizable from the start, and high-DPI on the web too, not only on macOS and iOS.
edit('src/conf.lua', lambda s: s.replace('function love.conf(t)', 'function love.conf(t)\n\tt.window.highdpi = true\n\tt.window.resizable = true', 1))
edit('src/functions/button_callbacks.lua', lambda s: s.replace("highdpi = (love.system.getOS() == 'OS X') or (love.system.getOS() == 'iOS')", 'highdpi = true', 1))
PY

rm -f balatro.love && (cd src && zip -qr -0 ../balatro.love .)
rm -rf web
# -c: the compatibility build (no threads, no SharedArrayBuffer), which the office page can frame as it is.
npx love.js -c -m "$MEMORY" -t "Balatro" balatro.love web
# love.js keeps the save folder in IndexedDB, but only writes it back when the page unloads, which a framed page
# that's taken down or reloaded often doesn't live to finish. keep.js writes it back every few seconds instead,
# through Module.syncSaves.
python3 - <<'PY'
p = 'web/love.js'
s = open(p).read()
hook = 'window.addEventListener("beforeunload",function(event){FS.syncfs(false,'
assert hook in s, 'love.js no longer writes the save folder back on unload; keep.js needs another way in'
s = s.replace(hook, 'Module["syncSaves"]=function(done){FS.syncfs(false,function(err){if(err){Module["printErr"](err)}if(done){done(err)}})};Module["FS"]=FS;' + hook, 1)
# The game's own Quit stops its loop for good, and the frame would keep its last picture: keep.js hears of it.
stop = 'function _emscripten_cancel_main_loop(){'
assert stop in s, "love.js stops its loop another way; keep.js won't hear the game's own Quit"
s = s.replace(stop, stop + 'if(Module["onQuit"]){Module["onQuit"]()}', 1)
open(p, 'w').write(s)
PY
# The page is framed by the office: no title, no footer, and the whole game in the frame (fit.js), on black;
# keep.js lets the office put it to sleep while its window is closed.
cp "$HERE/fit.js" "$HERE/keep.js" web/
python3 - <<'PY'
p = 'web/index.html'
s = open(p).read()
css = '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}h1,footer{display:none}#canvas{position:fixed;display:block}#loadingCanvas{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);max-width:100%;max-height:100%}</style>'
s = s.replace('</head>', css + '</head>', 1)
# Ahead of the game's scripts, so the canvas has its size before the game makes its window.
script = '<script type="text/javascript" src="game.js"></script>'
assert script in s
s = s.replace(script, '<script type="text/javascript" src="fit.js"></script>\n    <script type="text/javascript" src="keep.js"></script>\n    ' + script, 1)
open(p, 'w').write(s)
PY
echo "Done: $OUT/web. Restart nothing: the office finds it by itself. Press J at the boss's computer."
