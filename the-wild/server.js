// THE WILD - authoritative game server. Run: npm install && npm start  (http://localhost:3000)
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0]; if (p === '/') p = '/index.html';
  const f = path.join(__dirname, 'public', path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end('Lost in the woods.'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'text/plain' }); res.end(d);
  });
});
const wss = new WebSocketServer({ server });

// ---------- CONFIG (your friend: tweak here) ----------
const W = 1000, H = 700, DT = 1 / 30, PSPEED = 135, PHP = 100;
const CB = { x: 350, y: 240, w: 300, h: 220, t: 14, gap: 70 };            // cabin
const GAPS = [{ id: 0, x: 500, y: 240, dx: 0, dy: -1 }, { id: 1, x: 500, y: 460, dx: 0, dy: 1 },
              { id: 2, x: 350, y: 350, dx: -1, dy: 0 }, { id: 3, x: 650, y: 350, dx: 1, dy: 0 }];
const MON = { crawler: { hp: 2, sp: 55, d: 10, b: 6, r: 11 }, brute: { hp: 8, sp: 34, d: 25, b: 18, r: 17 }, wisp: { hp: 1, sp: 120, d: 6, b: 3, r: 8 } };
const EVENTS = ['blood', 'fog', 'storm', 'brutes', 'swarm', 'star', null, null];   // null = ordinary night
const g2 = CB.gap / 2, t2 = CB.t / 2;
const WALLS = [[CB.x, CB.y - t2, CB.w / 2 - g2, CB.t], [CB.x + CB.w / 2 + g2, CB.y - t2, CB.w / 2 - g2, CB.t],
  [CB.x, CB.y + CB.h - t2, CB.w / 2 - g2, CB.t], [CB.x + CB.w / 2 + g2, CB.y + CB.h - t2, CB.w / 2 - g2, CB.t],
  [CB.x - t2, CB.y, CB.t, CB.h / 2 - g2], [CB.x - t2, CB.y + CB.h / 2 + g2, CB.t, CB.h / 2 - g2],
  [CB.x + CB.w - t2, CB.y, CB.t, CB.h / 2 - g2], [CB.x + CB.w - t2, CB.y + CB.h / 2 + g2, CB.t, CB.h / 2 - g2]];

const rooms = new Map();
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const inCabin = (x, y, m = 0) => x > CB.x + m && x < CB.x + CB.w - m && y > CB.y + m && y < CB.y + CB.h - m;
function bump(o, r) {
  const cx = clamp(o.x, r[0], r[0] + r[2]), cy = clamp(o.y, r[1], r[1] + r[3]);
  let dx = o.x - cx, dy = o.y - cy, d = Math.hypot(dx, dy);
  if (d < o.r) { if (!d) { dx = 1; d = 1; } o.x += dx / d * (o.r - d); o.y += dy / d * (o.r - d); }
}
const code4 = () => { let c; do { c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join(''); } while (rooms.has(c)); return c; };

function newTrees() {
  const t = [];
  while (t.length < 16) {
    const x = rnd(50, W - 50), y = rnd(50, H - 50);
    if (x > CB.x - 110 && x < CB.x + CB.w + 110 && y > CB.y - 110 && y < CB.y + CB.h + 110) continue;
    t.push({ x: Math.round(x), y: Math.round(y), hp: 4, rg: 0 });
  }
  return t;
}
function makeRoom(host) {
  return { code: code4(), players: new Map(), host, ph: 'lobby', night: 0, best: 0, tm: 0, ev: null, bar: [100, 100, 100, 100],
    trees: newTrees(), mons: [], q: 0, spT: 0, boltT: 0, overT: 0, fx: [], nid: 1 };
}
function spawnPlayer(p, i = 0) {
  const a = i * 1.7; p.x = CB.x + CB.w / 2 + Math.cos(a) * 40; p.y = CB.y + CB.h / 2 + Math.sin(a) * 30;
  p.hp = PHP; p.dead = false; p.wood = 5; p.cd = 0; p.ac = 0; p.fx = 0; p.fy = 1; p.in = { dx: 0, dy: 0, atk: 0, act: 0 }; p.r = 12;
}
function startGame(R) {
  R.ph = 'day'; R.night = 1; R.tm = 35; R.ev = null; R.bar = [100, 100, 100, 100]; R.trees = newTrees(); R.mons = []; R.q = 0;
  let i = 0; for (const p of R.players.values()) spawnPlayer(p, i++);
}
function startNight(R) {
  R.ph = 'night'; R.ev = EVENTS[Math.floor(Math.random() * EVENTS.length)];
  const n = R.players.size;
  R.q = Math.round((5 + R.night * 3 + n * 2) * (R.ev === 'swarm' ? 1.6 : 1)); R.spT = 1.5;
  if (R.ev === 'star') for (const p of R.players.values()) p.wood += 15;
}
function spawnMon(R) {
  const e = Math.floor(Math.random() * 4), x = e === 0 ? rnd(0, W) : e === 1 ? rnd(0, W) : e === 2 ? 0 : W, y = e === 0 ? 0 : e === 1 ? H : rnd(0, H);
  let k = 'crawler', r = Math.random();
  if (R.ev === 'swarm') k = 'wisp';
  else if (R.ev === 'brutes' ? r < 0.5 : (R.night >= 3 && r < 0.15)) k = 'brute';
  else if (R.night >= 2 && r > 0.8) k = 'wisp';
  R.mons.push({ id: R.nid++, k, x, y, hp: MON[k].hp, cd: 0, stage: 0, r: MON[k].r });
}
function killMon(R, m, by) {
  m.hp = 0; R.fx.push({ k: 'poof', x: Math.round(m.x), y: Math.round(m.y) });
  if (by) by.wood += R.ev === 'blood' ? 2 : 1;
}

function tick(R) {
  const alive = [...R.players.values()].filter(p => !p.dead);
  if (R.ph === 'over') { if ((R.overT -= DT) <= 0) R.ph = 'lobby'; return; }
  if (R.ph === 'lobby') return;

  for (const p of alive) {
    let { dx, dy } = p.in, l = Math.hypot(dx, dy);
    if (l > 0) { dx /= l; dy /= l; p.fx = dx; p.fy = dy; }
    p.x = clamp(p.x + dx * PSPEED * DT, 10, W - 10); p.y = clamp(p.y + dy * PSPEED * DT, 10, H - 10);
    for (const w of WALLS) bump(p, w);
    p.cd = Math.max(0, p.cd - DT); p.ac = Math.max(0, p.ac - DT);
    if (p.in.atk && p.cd <= 0) {
      p.cd = 0.45; R.fx.push({ k: 'swing', x: Math.round(p.x), y: Math.round(p.y), fx: p.fx, fy: p.fy });
      for (const m of R.mons) {
        const mx = m.x - p.x, my = m.y - p.y, d = Math.hypot(mx, my);
        if (m.hp > 0 && d < 62 + m.r && (mx * p.fx + my * p.fy) / (d || 1) > -0.2) {
          m.hp--; m.x += mx / (d || 1) * 24; m.y += my / (d || 1) * 24; R.fx.push({ k: 'hit', x: Math.round(m.x), y: Math.round(m.y) });
          if (m.hp <= 0) killMon(R, m, p);
        }
      }
    }
    if (p.in.act && p.ac <= 0) {
      const g = GAPS.find(g => Math.hypot(g.x - p.x, g.y - p.y) < 58 && R.bar[g.id] < 100);
      if (g && p.wood >= 1) { p.wood--; R.bar[g.id] = Math.min(100, R.bar[g.id] + 20); p.ac = 0.3; R.fx.push({ k: 'build', x: g.x, y: g.y }); }
      else if (!g) {
        const t = R.trees.find(t => t.hp > 0 && Math.hypot(t.x - p.x, t.y - p.y) < 48);
        if (t) { t.hp--; p.wood++; p.ac = 0.45; if (t.hp <= 0) t.rg = 25; R.fx.push({ k: 'chop', x: t.x, y: t.y }); }
      }
    }
  }
  for (const t of R.trees) if (t.hp <= 0 && (t.rg -= DT) <= 0) t.hp = 4;

  if (R.ph === 'day') {
    if ((R.tm -= DT) <= 0) startNight(R);
  } else {
    if (R.q > 0 && (R.spT -= DT) <= 0) { spawnMon(R); R.q--; R.spT = R.ev === 'swarm' ? 0.6 : 1.1; }
    if (R.ev === 'storm' && (R.boltT -= DT) <= 0) {
      R.boltT = rnd(2.5, 4.5); const m = R.mons.filter(m => m.hp > 0)[Math.floor(Math.random() * R.mons.length)];
      if (m) { R.fx.push({ k: 'bolt', x: Math.round(m.x), y: Math.round(m.y) }); killMon(R, m, null); }
    }
    const sp = R.ev === 'blood' ? 1.5 : 1;
    for (const m of R.mons) {
      if (m.hp <= 0) continue;
      const T = MON[m.k]; m.cd -= DT; m.in = inCabin(m.x, m.y, 6);
      let tx = null, ty = null, hit = null;
      const outsiders = alive.filter(p => !inCabin(p.x, p.y)), insiders = alive.filter(p => inCabin(p.x, p.y));
      const near = a => a.reduce((b, p) => (!b || Math.hypot(p.x - m.x, p.y - m.y) < Math.hypot(b.x - m.x, b.y - m.y)) ? p : b, null);
      if (m.in) {
        const p = near(insiders);
        if (p) { tx = p.x; ty = p.y; hit = p; }
        else { const g = GAPS.reduce((b, g) => Math.hypot(g.x - m.x, g.y - m.y) < Math.hypot(b.x - m.x, b.y - m.y) ? g : b); tx = g.x + g.dx * 40; ty = g.y + g.dy * 40; }
        m.stage = 1;
      } else {
        const p = near(outsiders.filter(p => Math.hypot(p.x - m.x, p.y - m.y) < 150));
        if (p) { tx = p.x; ty = p.y; hit = p; m.stage = 0; }
        else {
          const g = GAPS.reduce((b, g) => Math.hypot(g.x - m.x, g.y - m.y) < Math.hypot(b.x - m.x, b.y - m.y) ? g : b);
          const ax = g.x + g.dx * 34, ay = g.y + g.dy * 34;
          if (m.stage === 1) { tx = g.x - g.dx * 50; ty = g.y - g.dy * 50; }
          else if (Math.hypot(ax - m.x, ay - m.y) > 16) { tx = ax; ty = ay; }
          else if (R.bar[g.id] > 0) { if (m.cd <= 0) { R.bar[g.id] = Math.max(0, R.bar[g.id] - T.b); m.cd = 0.8; R.fx.push({ k: 'smash', x: g.x, y: g.y }); } }
          else { m.stage = 1; }
        }
      }
      if (tx !== null) {
        const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy) || 1;
        if (!hit || d > m.r + 10) { m.x += dx / d * T.sp * sp * DT; m.y += dy / d * T.sp * sp * DT; }
      }
      if (m.stage !== 1 || m.in) for (const w of WALLS) bump(m, w);
      if (hit && m.cd <= 0 && Math.hypot(hit.x - m.x, hit.y - m.y) < m.r + hit.r + 6) {
        hit.hp -= T.d; m.cd = 0.8; R.fx.push({ k: 'hurt', x: Math.round(hit.x), y: Math.round(hit.y) });
        if (hit.hp <= 0) { hit.dead = true; hit.hp = 0; }
      }
    }
    R.mons = R.mons.filter(m => m.hp > 0);
    if (R.q === 0 && R.mons.length === 0) {         // dawn
      R.night++; R.best = Math.max(R.best, R.night - 1); R.ph = 'day'; R.tm = 35; R.ev = null;
      for (const p of R.players.values()) { if (p.dead) { p.dead = false; p.hp = 50; p.x = 500; p.y = 350; } else p.hp = Math.min(PHP, p.hp + 30); p.wood += 3; }
    }
  }
  if (R.players.size && [...R.players.values()].every(p => p.dead)) { R.ph = 'over'; R.overT = 10; R.fx.push({ k: 'over' }); }
}

function snapshot(R) {
  return JSON.stringify({ t: 's', code: R.code, host: R.host, ph: R.ph, tm: Math.ceil(R.tm), n: R.night, best: R.best, ev: R.ph === 'night' ? R.ev : null,
    bar: R.bar.map(Math.round), tr: R.trees.map(t => [t.x, t.y, t.hp > 0 ? 1 : 0]),
    p: [...R.players.values()].map(p => ({ id: p.id, n: p.name, x: Math.round(p.x || 0), y: Math.round(p.y || 0), hp: Math.round(p.hp || 0), w: p.wood || 0, d: p.dead ? 1 : 0, c: p.color })),
    m: R.mons.map(m => [m.id, Math.round(m.x), Math.round(m.y), m.k[0], m.hp]), fx: R.fx });
}
setInterval(() => {
  for (const R of rooms.values()) {
    tick(R); const s = snapshot(R); R.fx = [];
    for (const p of R.players.values()) if (p.ws.readyState === 1) p.ws.send(s);
  }
}, 1000 / 30);

let uid = 1;
const COLORS = ['#f4a259', '#5bc0be', '#e76f51', '#a8dadc', '#c77dff', '#90be6d', '#f9c74f', '#ff8fab'];
wss.on('connection', ws => {
  let R = null, me = null;
  const join = (room, name) => {
    if (room.players.size >= 8) return ws.send(JSON.stringify({ t: 'err', m: 'Cabin is full (8 max).' }));
    R = room; me = { id: uid++, ws, name: String(name || 'Survivor').slice(0, 12), color: COLORS[R.players.size % 8] };
    spawnPlayer(me, R.players.size); if (R.ph === 'lobby') me.hp = PHP;
    R.players.set(me.id, me); if (!R.host || !R.players.has(R.host)) R.host = me.id;
    ws.send(JSON.stringify({ t: 'joined', id: me.id, code: R.code }));
  };
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'create' && !R) { const room = makeRoom(0); rooms.set(room.code, room); join(room, m.name); }
    else if (m.t === 'join' && !R) {
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return ws.send(JSON.stringify({ t: 'err', m: 'No cabin with that code.' }));
      join(room, m.name);
    } else if (m.t === 'in' && me) { me.in = { dx: clamp(+m.dx || 0, -1, 1), dy: clamp(+m.dy || 0, -1, 1), atk: m.atk ? 1 : 0, act: m.act ? 1 : 0 }; }
    else if (m.t === 'start' && me && R.host === me.id && R.ph === 'lobby') startGame(R);
  });
  ws.on('close', () => {
    if (!R) return; R.players.delete(me.id);
    if (!R.players.size) rooms.delete(R.code); else if (R.host === me.id) R.host = R.players.keys().next().value;
  });
});
server.listen(PORT, () => console.log(`THE WILD is live on http://localhost:${PORT}`));
