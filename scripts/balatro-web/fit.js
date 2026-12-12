// The whole game in the office's frame (build.sh puts this in the browser build's page, ahead of the game).
//
// The canvas gets the biggest 16:9 box that fits the page, in the middle, with black round it, and gets it again
// whenever the page changes size. The game follows the box rather than the other way round: build.sh makes its
// window resizable and high-DPI, so on a resize love.js reads the canvas's CSS box, draws devicePixelRatio pixels
// for each of its CSS pixels, and tells the game, which lays itself out again. The game picks a size of its own
// when it starts (four fifths of the screen) and when its video settings change; whenever the canvas's pixels stop
// matching the box, this asks love.js to look again.
(function () {
  var RATIO = 16 / 9;
  var canvas = document.getElementById('canvas');

  function fit() {
    var W = window.innerWidth, H = window.innerHeight;
    var w = Math.floor(Math.min(W, H * RATIO)), h = Math.floor(Math.min(H, W / RATIO));
    var s = canvas.style;
    s.width = w + 'px';
    s.height = h + 'px';
    s.left = Math.floor((W - w) / 2) + 'px';
    s.top = Math.floor((H - h) / 2) + 'px';
  }
  fit();
  // Ahead of love.js's own listener, so it reads the new box.
  window.addEventListener('resize', fit);

  /** Whether the canvas has one pixel for each device pixel of its box, give or take the rounding. */
  function sharp() {
    var r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    return Math.abs(canvas.width - r.width * dpr) <= 2 && Math.abs(canvas.height - r.height * dpr) <= 2;
  }
  // While it loads, a bar on black instead of love.js's words ("Downloading...", "Powered By LÖVE." and the like): the
  // page shows the game and nothing else. love.js's page calls this by name with each status line.
  window.drawLoadingText = function (text) {
    var c = document.getElementById('loadingCanvas'), g = c.getContext('2d');
    var m = /\((\d+)\/(\d+)\)/.exec(text || ''), done = m ? m[1] / m[2] : 0;
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#333';
    g.fillRect(c.width * 0.2, c.height / 2 - 3, c.width * 0.6, 6);
    g.fillStyle = '#fe5f55';
    g.fillRect(c.width * 0.2, c.height / 2 - 3, c.width * 0.6 * done, 6);
  };
  window.drawLoadingText('');

  // A few tries for each mismatch, so a build without the high-DPI window can't keep the game resizing forever.
  var tries = 0;
  setInterval(function () {
    if (!canvas.width || sharp()) return void (tries = 0);
    if (tries++ < 3) window.dispatchEvent(new Event('resize'));
  }, 500);
})();
