const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const L = require('./logic');

const PORT = process.env.PORT || 3000;
const ADMIN = process.env.ADMIN_PASSWORD || '';
const KEY = process.env.DEVICE_KEY || '';
if (ADMIN.length < 8 || KEY.length < 16) {
  console.error('Set ADMIN_PASSWORD (8+ characters) and DEVICE_KEY (16+ characters).'); process.exit(1);
}
const PAGE = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

const live = { seq: Date.now() % 1e6, uid: '', msg: '', feed: [], device: null, seenAt: 0, oledTest: false };
const clients = new Set();
const push = () => { for (const r of clients) r.write('data: changed\n\n'); };   // carries no student data
setInterval(() => { for (const r of clients) r.write(': keep\n\n'); }, 25000);

// one change at a time, so two taps can never overwrite each other
let chain = Promise.resolve();
const lock = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

async function config() {
  let c = await store.get('config');
  if (!c) { c = L.defaultConfig(); await store.set('config', c); }
  return c;
}
const getDay = async d => (await store.get('day:' + d)) || { classes: [], records: [], taps: {} };
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const now = () => L.clock(Math.floor(Date.now() / 1000));
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());

const fails = new Map();                               // slows down password guessing
function blocked(ip) { const f = fails.get(ip); return f && f.n >= 10 && Date.now() - f.t < 600000; }
function fail(ip) { const f = fails.get(ip); if (!f || Date.now() - f.t > 600000) fails.set(ip, { n: 1, t: Date.now() }); else f.n++; }

function body(req, max = 200000) {
  return new Promise((ok, no) => {
    let size = 0; const parts = [];
    req.on('data', d => { size += d.length; if (size > max) { no(Object.assign(new Error('Too big'), { status: 413 })); req.destroy(); } else parts.push(d); });
    req.on('end', () => ok(Buffer.concat(parts).toString())); req.on('error', no);
  });
}
const bad = (m = 'Bad data', status = 400) => { throw Object.assign(new Error(m), { status }); };
function send(res, status, data, type) {
  const json = typeof data !== 'string' && !Buffer.isBuffer(data);
  res.writeHead(status, { 'Content-Type': type || (json ? 'application/json' : 'text/plain; charset=utf-8'), 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
  res.end(json ? JSON.stringify(data) : data);
}

// ---------- ESP32 ----------
async function deviceTap(input) {
  const uid = String(input.uid || '').toUpperCase(), id = String(input.id || ''), at = Number(input.at);
  if (!/^[0-9A-F]{8,20}$/.test(uid) || !/^[\w-]{4,60}$/.test(id) || !(at > 1700000000 && at < Date.now() / 1000 + 600)) bad('Bad tap');
  return lock(async () => {
    const cfg = await config(), t = L.clock(at), day = await getDay(t.date);
    day.taps = day.taps || {};
    if (day.taps[id]) return day.taps[id];                 // sent twice: count once
    const person = cfg.students.find(s => s.uid === uid);
    let out;
    if (!person) out = { line1: 'Unknown card', line2: uid, ok: false };
    else {
      const r = L.tap(cfg, day, person, t.sec);
      out = { line1: r.name, line2: r.text, ok: r.ok };
      if (r.changed) { day.taps[id] = out; await store.set('day:' + t.date, day); }
    }
    const fresh = Date.now() / 1000 - at < 120;
    if (fresh) { live.seq++; live.uid = uid; live.msg = out.line1 + ' - ' + out.line2; }
    live.feed.unshift({ at: L.hm(t.sec), date: t.date, name: person ? person.name : 'Unknown card', text: person ? out.line2 : 'not registered', ok: out.ok, late: !fresh });
    live.feed.length = Math.min(live.feed.length, 15);
    push();
    return out;
  });
}
async function devicePing(input) {
  const was = Date.now() - live.seenAt < 60000;
  live.seenAt = Date.now();
  live.device = { ip: String(input.ip || '').slice(0, 40), rssi: Number(input.rssi) || 0, up: Number(input.up) || 0,
    heap: Number(input.heap) || 0, queued: Number(input.queued) || 0 };
  const cfg = await config();
  const people = cfg.students.filter(s => s.uid).map(s => [s.uid, s.name]);
  const ver = crypto.createHash('sha1').update(JSON.stringify(people)).digest('hex').slice(0, 10);
  const out = { idle: L.idle(cfg, now().sec), ver, test: live.oledTest };
  live.oledTest = false;
  if (input.ver !== ver) out.people = people;
  if (!was) push();
  return out;
}

// ---------- dashboard ----------
async function api(req, res, url) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
  if (blocked(ip)) return send(res, 429, 'Too many wrong passwords. Wait 10 minutes.');
  if (!same(req.headers['x-pin'] || '', ADMIN)) { if (req.headers['x-pin']) fail(ip); return send(res, 401, 'Wrong password'); }
  const name = url.pathname.slice(5), post = req.method === 'POST', date = url.searchParams.get('d');

  if (name === 'state') {
    const cfg = await config(), t = now(), online = Date.now() - live.seenAt < 60000;
    return send(res, 200, { config: cfg, timeOk: true, date: t.date, sec: t.sec, uid: live.uid, msg: live.msg, seq: live.seq, feed: live.feed,
      device: { ...(live.device || {}), online, seen: live.seenAt ? Math.round((Date.now() - live.seenAt) / 1000) : null } });
  }
  if (name === 'days') return send(res, 200, (await store.keys('day:')).map(k => k.slice(4)));
  if (name === 'day') { if (!validDate(date)) bad('Bad date'); const d = await getDay(date); delete d.taps; return send(res, 200, d); }
  if (name === 'photo') {
    const id = Number(url.searchParams.get('id')); if (!(id > 0)) bad('Bad id');
    if (!post) return send(res, 200, (await store.get('photo:' + id)) || '');
    const data = await body(req, 30000);
    if (!data) await store.del('photo:' + id);
    else if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)) await store.set('photo:' + id, data);
    else bad('Bad picture');
    push(); return send(res, 200, 'OK');
  }
  if (!post) return send(res, 404, 'Not found');
  if (name === 'login') return send(res, 200, 'OK');
  if (name === 'oledtest') { live.oledTest = true; return send(res, 200, 'OK'); }
  const raw = await body(req);
  await lock(async () => {
    if (name === 'delete') { if (!validDate(date)) bad('Bad date'); await store.del('day:' + date); return; }
    let input; try { input = JSON.parse(raw); } catch { bad(); }
    if (name === 'config') {
      if (!Array.isArray(input.students) || !Array.isArray(input.classes) || input.students.length > 40 || input.classes.length > 8) bad('Limit: 40 people, 8 periods');
      delete input.newPin; delete input.pin;
      await store.set('config', input);
      const today = now().date, day = await store.get('day:' + today);
      if (day) {                                            // today follows the new timings
        day.classes = day.classes.map(o => o.id === 0 ? L.staffDuty(input) : input.classes.find(n => n.id === o.id) || o);
        await store.set('day:' + today, day);
      }
    } else if (name === 'record') {
      const { d, s, c } = input;
      if (!validDate(d) || !Number.isFinite(s) || !Number.isFinite(c)) bad();
      const cfg = await config(), day = await getDay(d);
      day.records = day.records.filter(r => !(r.s === s && r.c === c));
      if (input.in != null || input.st) {
        const r = { s, c, manual: true };
        if (input.in != null) r.in = Number(input.in);
        if (input.out != null) r.out = Number(input.out);
        if (['present', 'absent', 'leave'].includes(input.st)) r.st = input.st;
        day.records.push(r);
        const cls = c === 0 ? L.staffDuty(cfg) : cfg.classes.find(x => x.id === c);
        if (cls && !day.classes.some(x => x.id === c)) day.classes.push({ ...cls });
      }
      await store.set('day:' + d, day);
    } else bad('Not found', 404);
  });
  push(); send(res, 200, 'OK');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/' && req.method === 'GET') return send(res, 200, PAGE, 'text/html; charset=utf-8');
    if (url.pathname === '/healthz') return send(res, 200, 'ok');
    if (url.pathname === '/api/events') {
      if (clients.size >= 50) return send(res, 503, 'Busy');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
      res.write(': hello\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (url.pathname.startsWith('/device/') && req.method === 'POST') {
      if (!same(req.headers['x-device-key'] || '', KEY)) return send(res, 401, 'Wrong device key');
      let input; try { input = JSON.parse(await body(req, 5000)); } catch { bad(); }
      if (url.pathname === '/device/tap') return send(res, 200, await deviceTap(input));
      if (url.pathname === '/device/ping') return send(res, 200, await devicePing(input));
    }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    send(res, 404, 'Not found');
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, e.status ? e.message : 'Server error');
  }
});
store.init().then(() => server.listen(PORT, () => console.log('Attendance server on port ' + PORT)))
  .catch(e => { console.error(e.message); process.exit(1); });
