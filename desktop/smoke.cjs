// Hidden, muted self-test of the packaged game, started by main.cjs when CF_SMOKE is set. From a terminal:
//   CF_SMOKE=play CF_SMOKE_PNG=/some/dir/cf "Claw Friends.app/Contents/MacOS/Claw Friends"
// CF_SMOKE=1:    the game boots from disk (no page errors, no request leaves the computer), the font loads, Rapier
//                steps, the 3D view renders. It prints the save it found, so a second run shows the first one's was kept.
// CF_SMOKE=play: then also clicks Play, walks Kyoko by key presses to the carts and a duck machine, plays one round.
// CF_SMOKE_PNG (optional): file prefix for screenshots (<prefix>-title.png, <prefix>-claw.png).
// Prints one line "SMOKE {json}", then quits like a player closing the window (exit 0), or exits 1 on a failure.
const { app, session } = require('electron');
const fs = require('node:fs');

// (runs in the page) key presses as the game's own keyboard handler sees them, and walking to points on the floor
function pageHelpers() {
  const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__smoke = {
    async tap(code) { key(code, true); await sleep(80); key(code, false); },
    async hold(code, ms) { key(code, true); await sleep(ms); key(code, false); },
    closeCard() { const ok = !document.getElementById('modal').classList.contains('hide') && document.querySelector('#card .ok'); if (ok) ok.click(); },
    // steer with W A S D relative to the camera until within r of each point
    async walk(points, r = 0.8) {
      let held = new Set();
      const press = (next) => { for (const c of held) if (!next.has(c)) key(c, false); for (const c of next) if (!held.has(c)) key(c, true); held = next; };
      for (const [x, z] of points) {
        for (const t0 = performance.now(); ; await sleep(40)) {
          const p = CF.kidBody.translation(), dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
          if (d < r) break;
          if (performance.now() - t0 > 25000) { press(new Set()); throw new Error(`stuck at ${p.x.toFixed(1)},${p.z.toFixed(1)} on the way to ${x},${z}`); }
          const c = CF.camera.position, t = CF.controls.target, fl = Math.hypot(t.x - c.x, t.z - c.z);
          const fx = (t.x - c.x) / fl, fz = (t.z - c.z) / fl;           // camera forward on the floor; right = (-fz, fx)
          const side = (dx * -fz + dz * fx) / d, ahead = (dx * fx + dz * fz) / d, k = new Set();
          if (side > 0.38) k.add('KeyD'); if (side < -0.38) k.add('KeyA');
          if (ahead > 0.38) k.add('KeyW'); if (ahead < -0.38) k.add('KeyS');
          press(k);
        }
      }
      press(new Set());
    },
  };
}

module.exports = function smoke(win, mode) {
  const errors = [], remote = [], out = { mode };
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => { if (!/^(file|data|blob):/.test(d.url)) remote.push(d.url); cb({}); });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  win.webContents.on('render-process-gone', (e, d) => errors.push('renderer gone: ' + d.reason));
  win.webContents.on('did-fail-load', (e, code, desc, url) => errors.push(`load failed: ${desc} ${url}`));

  const js = (code) => win.webContents.executeJavaScript(code);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(expr, ms, what) {
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) { try { if (await js(expr)) return; } catch {} }
    throw new Error('timed out: ' + what);
  }
  async function shot(name) {
    const img = await win.webContents.capturePage(), px = img.toBitmap(), colors = new Set();
    for (let i = 0; i < px.length; i += 4 * 97) colors.add(px.readUInt32LE(i));
    if (process.env.CF_SMOKE_PNG) fs.writeFileSync(`${process.env.CF_SMOKE_PNG}-${name}.png`, img.toPNG());
    return { ...img.getSize(), colors: colors.size };
  }

  async function play() {
    await js('document.querySelector("#tmenu button.main").click()');
    await until('CF.mode === "walk"', 5000, 'walk mode');
    await js(`(${pageHelpers})()`);
    const before = await js('({ coins: CF.save.coins, wins: CF.save.wins })');
    if (!await js('CF.save.hasCart')) {
      await js('__smoke.walk([[0, 15], [-6.6, 14.1]])');                 // through the door to the cart corral
      await js('__smoke.closeCard(); __smoke.tap("KeyE")');
      await until('CF.save.hasCart', 3000, 'taking a cart');
    }
    const i = await js('CF.spots.findIndex(s => s.kind === "machine" && s.g.species === "duck" && s.z > 0)');
    await js(`__smoke.walk([[-11, 9]]).then(() => __smoke.walk([[CF.spots[${i}].x, CF.spots[${i}].z]], 2.4))`);   // a duck machine
    out.prompt = await js('document.getElementById("action").textContent');
    await js(`window.__g = CF.spots[${i}].g; __smoke.closeCard(); __smoke.tap("KeyE")`);
    await until('CF.mode === "machine" && __g.state === "aim"', 5000, 'entering the machine');
    await sleep(1500);                                                       // (the camera moves to the machine)
    const p0 = await js('__g.head.translation()');
    await js('__smoke.hold("KeyD", 700).then(() => __smoke.hold("KeyW", 500))');
    await sleep(300);
    const p1 = await js('__g.head.translation()');
    out.clawMoved = +Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2);
    await js('__smoke.tap("Space")');
    const states = [];
    for (const t0 = Date.now(); Date.now() - t0 < 30000; await sleep(40)) {
      const s = await js('({ state: __g.state, held: !!__g.held, y: __g.head.translation().y })');
      if (states[states.length - 1] !== s.state) {
        states.push(s.state);
        if (s.state === 'close') { await sleep(400); out.claw = await shot('claw'); }
      }
      if (s.state === 'top') out.held = s.held;
      if (s.state === 'idle' && states.length > 1) break;
    }
    out.states = states;
    const after = await js('({ coins: CF.save.coins, wins: CF.save.wins })');
    Object.assign(out, { coins: [before.coins, after.coins], won: after.wins > before.wins });
    return out.clawMoved > 0.3 && ['drop', 'close', 'lift'].every((s) => states.includes(s)) && after.coins === before.coins - 1;
  }

  async function run() {
    await until('!!(window.CF && CF.mode)', 60000, 'the game to start');
    await until('document.getElementById("loading").classList.contains("hide")', 5000, 'the loading screen to close');
    out.font = await js('document.fonts.check("700 40px Fredoka")');
    out.physicsStepsPerSec = await js(`new Promise((r) => { const w = CF.world, step = w.step; let n = 0;
      w.step = function (...a) { n++; return step.apply(this, a); }; setTimeout(() => { delete w.step; r(n); }, 1000); })`);
    out.save = await js('({ coins: CF.save.coins, hasCart: !!CF.save.hasCart, wins: CF.save.wins, menu: [...document.querySelectorAll("#tmenu button")].map((b) => b.textContent) })');
    await sleep(1500);
    out.title = await shot('title');
    let ok = out.font && out.physicsStepsPerSec > 20 && out.title.colors > 50;
    if (mode === 'play') ok = (await play()) && ok;
    return ok;
  }

  const fail = (msg) => { console.log('SMOKE ' + JSON.stringify({ ...out, ok: false, fail: msg, errors, remote })); app.exit(1); };
  const timer = setTimeout(() => fail('took over 150 s'), 150000);
  win.webContents.once('did-finish-load', () => run().then((ok) => {
    clearTimeout(timer);
    ok = ok && !errors.length && !remote.length;
    console.log('SMOKE ' + JSON.stringify({ ...out, ok, errors, remote }));
    if (ok) win.close(); else app.exit(1);
  }, (e) => fail(e.message)));
};
