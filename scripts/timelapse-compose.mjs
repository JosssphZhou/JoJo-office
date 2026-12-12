// One picture of the time-lapse as a 1080×1920 screen: the office square in the middle over a blurred, darkened
// copy of itself, the date over it, and under it the time of day, how far through the day it is, and who is at work.
// The recorder draws it in a plain browser page (no 3D) and takes a picture of that.

export const COMPOSE_HTML = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 1080px; height: 1920px; overflow: hidden; background: #1d2030; font-family: Nunito, ui-rounded, system-ui, "PingFang SC", sans-serif; color: #fff; }
  #bg { position: absolute; inset: -80px; width: calc(100% + 160px); height: calc(100% + 160px); object-fit: cover; filter: blur(46px) brightness(0.62) saturate(1.25); }
  #shade { position: absolute; inset: 0; background: linear-gradient(#1d203099, #1d203000 26%, #1d203000 70%, #1d2030cc); }
  #fg { position: absolute; left: 0; top: 420px; width: 1080px; height: 1080px; border-radius: 0; box-shadow: 0 0 80px #0008; }
  #head { position: absolute; top: 100px; left: 0; right: 0; text-align: center; }
  #head b { display: block; font-size: 100px; font-weight: 900; letter-spacing: 6px; text-shadow: 0 6px 0 #2b2d42; }
  #head span { display: block; margin-top: 14px; font-size: 44px; font-weight: 800; opacity: 0.9; }
  #foot { position: absolute; top: 1520px; left: 0; right: 0; text-align: center; }
  #clock { font-size: 160px; font-weight: 900; line-height: 1; font-variant-numeric: tabular-nums; text-shadow: 0 8px 0 #2b2d42; }
  #bar { position: relative; margin: 30px 120px 0; height: 14px; border-radius: 7px; background: #ffffff33; }
  #bar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 7px; background: #ffd166; }
  #bar em { position: absolute; top: -9px; width: 32px; height: 32px; margin-left: -16px; border-radius: 50%; background: #fff; border: 5px solid #ffd166; }
  #ends { display: flex; justify-content: space-between; margin: 14px 120px 0; font-size: 30px; font-weight: 800; opacity: 0.75; }
  #who { margin-top: 24px; font-size: 44px; font-weight: 800; }
  #who u { text-decoration: none; color: #ffd166; }
</style>
<img id="bg"><div id="shade"></div><img id="fg">
<div id="head"><b>办公室的一天</b><span id="date"></span></div>
<div id="foot"><div id="clock"></div><div id="bar"><i></i><em></em></div><div id="ends"><span id="t0"></span><span id="t1"></span></div><div id="who"></div></div>`;

/** Shows one picture (`src` is a file:// address) with its stamps, and resolves once the pictures have loaded. */
export function composeScript() {
  return async ({ src, date, clock, progress, from, to, working, waiting }) => {
    const set = (id, text) => (document.getElementById(id).textContent = text);
    set('date', date);
    set('clock', clock);
    set('t0', from);
    set('t1', to);
    const pct = Math.round(progress * 1000) / 10;
    document.querySelector('#bar i').style.width = pct + '%';
    document.querySelector('#bar em').style.left = pct + '%';
    document.getElementById('who').innerHTML = working === null ? '人数未记录' : `${working} 人在干活` + (waiting ? ` · <u>${waiting} 人等你</u>` : '');
    await Promise.all(
      ['bg', 'fg'].map(
        (id) =>
          new Promise((resolve) => {
            const img = document.getElementById(id);
            img.onload = img.onerror = resolve;
            img.src = src;
          }),
      ),
    );
  };
}
