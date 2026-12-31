// All attendance timing rules live here, in one place.
const TZ = 19800;                                  // India, UTC+5:30
const pad = n => String(n).padStart(2, '0');
const sec = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 3600 + m * 60; };
const hm = s => pad(Math.floor(s / 3600) % 24) + ':' + pad(Math.floor(s / 60) % 60);
function clock(epoch) {
  const iso = new Date((epoch + TZ) * 1000).toISOString();
  return { date: iso.slice(0, 10), sec: sec(iso.slice(11, 16)) + Number(iso.slice(17, 19)) };
}
const sorted = cfg => [...cfg.classes].sort((a, b) => sec(a.start) - sec(b.start));
const staffDuty = cfg => ({ id: 0, name: 'Staff duty', start: cfg.staffStart || '08:30', end: cfg.staffEnd || '16:30' });
function snapshot(day, c) { if (!day.classes.some(x => x.id === c.id)) day.classes.push({ ...c }); }
const num = (v, d) => Number.isFinite(Number(v)) ? Number(v) : d;

// returns { name, text, ok, changed }
function tap(cfg, day, person, now) {
  const say = (text, ok, changed = false) => ({ name: person.name, text, ok, changed });
  const late = num(cfg.lateMin, 10) * 60, gap = num(cfg.gapSec, 60);
  const recs = day.records;
  if (person.role === 'staff') {                    // first tap IN, next tap OUT
    const duty = staffDuty(cfg);
    let r = recs.find(x => x.s === person.id && x.c === 0);
    if (!r) {
      recs.push({ s: person.id, c: 0, in: now }); snapshot(day, duty);
      return say((now > sec(duty.start) + late ? 'LATE ' : 'IN ') + hm(now), true, true);
    }
    if (r.in == null) return say('Set by admin', false);
    if (r.out != null || now - r.in < gap) return say('Already marked', false);
    r.out = now; return say('OUT ' + hm(now), true, true);
  }
  const early = num(cfg.earlyMin, 10) * 60, grace = num(cfg.graceMin, 15) * 60;
  const list = sorted(cfg);
  const cur = list.find(c => now >= sec(c.start) && now < sec(c.end)) ||
              list.find(c => now >= sec(c.start) - early && now < sec(c.start));
  let open = null, openClass = null;
  for (const r of recs) {
    if (r.s !== person.id || r.in == null || r.out != null) continue;
    const c = day.classes.find(x => x.id === r.c);
    if (c && now <= sec(c.end) + grace) { open = r; openClass = c; }
  }
  if (open && (!cur || cur.id === openClass.id || now < sec(openClass.end) || now < sec(cur.start))) {
    if (now - open.in < gap) return say('Already marked', false);
    open.out = now; return say('EXIT ' + hm(now) + ' ' + Math.floor((now - open.in) / 60) + 'm', true, true);
  }
  if (!cur) {
    const next = list.find(c => sec(c.start) > now);
    return say(next ? 'Next at ' + next.start : 'No class now', false);
  }
  const r = recs.find(x => x.s === person.id && x.c === cur.id);
  if (r && r.in != null) return say(r.out != null ? 'Done ' + cur.name : 'Already marked', false);
  if (r && r.st) return say('Set by admin', false);
  recs.push({ s: person.id, c: cur.id, in: now }); snapshot(day, cur);
  return say((now > sec(cur.start) + late ? 'LATE ' : 'PRESENT ') + hm(now), true, true);
}

// waiting screen text for the OLED (max 21 characters)
function idle(cfg, now) {
  const list = sorted(cfg);
  const run = list.find(c => now >= sec(c.start) && now < sec(c.end));
  if (run) return `${run.name} ${Math.ceil((sec(run.end) - now) / 60)}m left`.slice(0, 21);
  const next = list.find(c => sec(c.start) > now);
  if (!next) return 'Tap your card';
  const m = Math.ceil((sec(next.start) - now) / 60);
  return (next.name + (m <= 60 ? ` in ${m}m` : ` at ${next.start}`)).slice(0, 21);
}

function defaultConfig() {
  const students = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, role: 'student', name: 'Student ' + (i + 1),
    roll: 'R0' + (i + 1), adm: '', cls: '9', sec: 'A', house: '', gender: '', parent: '', phone: '', uid: '' }));
  for (const i of [1, 2]) students.push({ id: 100 + i, role: 'staff', name: 'Staff ' + i, roll: 'S0' + i, uid: '' });
  return { school: 'JNV Dharwad', lateMin: 10, earlyMin: 10, graceMin: 15, gapSec: 60, staffStart: '08:30', staffEnd: '16:30', students,
    classes: [{ id: 1, name: 'Period 1', start: '15:00', end: '16:30' }, { id: 2, name: 'Period 2', start: '18:00', end: '20:00' }] };
}
module.exports = { tap, idle, clock, defaultConfig, staffDuty, sec, hm };
