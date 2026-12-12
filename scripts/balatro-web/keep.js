// Keeps the game going between visits (build.sh puts this in the browser build's page, ahead of the game).
//
// The office doesn't take the page down when its window closes: it hides it and calls officeSleep(), and calls
// officeWake() when J opens it again (src/client/features/bossoffice/web.ts). Asleep, the game draws nothing and makes
// no sound, but everything it holds stays where it was. The save folder (the run, the profile, the settings) lives in
// IndexedDB: love.js reads it back when the page loads, and this writes it back every few seconds, on sleep, and
// before the office quits the game (officeSave), so a reload or a restart of the office can carry on the run. The
// game's own Quit (on its title screen) ends its loop for good: this tells the office (officeQuit, which the office
// sets), which takes the page down as its own Quit does.
(function () {
  /** How often the save folder is written back; the game saves its run every 10 seconds at most. */
  var SAVE_MS = 5000;
  var asleep = false, running = false, paused = false, frames = 0;

  // Every sound the game makes goes through an AudioContext it makes itself: keep them, to quiet them.
  var sounds = [];
  ['AudioContext', 'webkitAudioContext'].forEach(function (name) {
    var Real = window[name];
    if (!Real) return;
    window[name] = function (options) {
      var c = new Real(options);
      sounds.push(c);
      if (asleep) c.suspend();
      return c;
    };
    window[name].prototype = Real.prototype;
  });

  // The game's page declares Module before this runs; love.js calls this before each frame and skips the frame on
  // false, so the game stands still from the first frame even if it falls asleep while it's still loading.
  Module.preMainLoop = function () {
    running = true;
    if (!asleep) frames++;
    return !asleep;
  };

  var saving = false, again = [];
  /** Writes the save folder back to IndexedDB, then calls `done` (when love.js hasn't loaded yet, straight away). */
  function save(done) {
    if (done) again.push(done);
    if (saving) return;
    if (!Module.syncSaves) return flush();
    saving = true;
    Module.syncSaves(function () {
      saving = false;
      flush();
    });
  }
  function flush() {
    var list = again;
    again = [];
    list.forEach(function (fn) { fn(); });
  }
  setInterval(function () { if (!asleep) save(); }, SAVE_MS);

  // build.sh has love.js call this when the game's loop ends for good.
  Module.onQuit = function () {
    if (window.officeQuit) window.officeQuit();
  };

  window.officeSleep = function () {
    if (asleep) return;
    asleep = true;
    // No frames at all, rather than frames that do nothing; only once the game's loop is there to stop.
    if (running && Module.pauseMainLoop) {
      Module.pauseMainLoop();
      paused = true;
    }
    sounds.forEach(function (c) { c.suspend(); });
    save();
  };
  window.officeWake = function () {
    if (!asleep) return;
    asleep = false;
    sounds.forEach(function (c) { c.resume(); });
    if (paused) {
      paused = false;
      Module.resumeMainLoop();
    }
  };
  window.officeSave = save;
  /** Whether it's asleep, how many frames it has drawn, and what its sounds are doing: for the office's checks. */
  window.officeState = function () {
    return { asleep: asleep, paused: paused, frames: frames, sounds: sounds.map(function (c) { return c.state; }) };
  };
})();
