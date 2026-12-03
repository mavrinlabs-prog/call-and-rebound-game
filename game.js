'use strict';
// Call & Rebound: full AI-built mock (practice build; NOT a Harvest submission, see README).
// All gameplay timing runs on the Web Audio clock; frame time is used only for particles.

const cvs = document.getElementById('game');
const g = cvs.getContext('2d');
const W = cvs.width, H = cvs.height;
const FONT = '"Marker Felt", "Chalkboard SE", "Patrick Hand", "Segoe Print", cursive';
if (document.fonts) document.fonts.load('32px "Patrick Hand"').catch(() => {});
const font = (px, weight = '') => `${weight} ${px}px ${FONT}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PERFECT = 0.05, GOOD = 0.11, LOOKAHEAD = 0.12;
const GROUND = 470, LIFT = 230;
const CONF = ['#ffd23f', '#ee4266', '#3bceac', '#540d6e', '#f7f7f2', '#0ead69'];

const OBJ = {
  ping:  { r: 24, colour: '#fbfaf4' },
  bball: { r: 40, colour: '#e2762f' },
  super: { r: 30, colour: '#7b55d8' },
};

// A pattern entry is a beat number (0..3.5) or [beat, lane].
const pat = list => list.map(p => p.map(n => Array.isArray(n) ? { b: n[0], lane: n[1] } : { b: n, lane: 0 }));

const LEVELS = [
  { name: 'Ping-Pong', twist: 'Hear it, bounce it back', mode: 'echo', bpm: 96, objs: ['ping'], paper: '#2f8f8a',
    hint: 'Listen to the call, then press SPACE on the same beats',
    phrases: pat([[0], [0], [0, 2], [0, 2], [0, 1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2, 3]]) },
  { name: 'Basketball', twist: 'Heavy bounces between the beats', mode: 'echo', bpm: 100, objs: ['bball'], paper: '#c8553d',
    hint: 'Some bounces land between the beats',
    phrases: pat([[0, 2], [0, 1.5, 2], [0, 0.5, 1], [0, 1.5, 3], [0, 1, 1.5, 3], [0, 0.5, 2, 2.5], [0, 1.5, 2.5, 3], [0, 0.5, 1, 1.5, 3]]) },
  { name: 'Superball', twist: 'Bounce it back BACKWARDS', mode: 'mirror', bpm: 92, objs: ['super'], paper: '#3a6ea5',
    hint: 'Play the rhythm in reverse: the last gap comes first',
    phrases: pat([[0, 1, 3], [0, 2, 3], [0, 1, 3], [0, 0.5, 2], [0, 1.5, 2], [0, 1, 1.5, 3], [0, 2, 2.5, 3], [0, 0.5, 1, 3]]) },
  { name: 'Two Balls', twist: 'F = basketball, J = ping-pong', mode: 'twokey', bpm: 92, objs: ['bball', 'ping'], paper: '#d9a521',
    hint: 'Low thump = F (left)      high click = J (right)',
    phrases: pat([[[0, 0], [2, 1]], [[0, 1], [2, 0]], [[0, 0], [1, 0], [2, 1]], [[0, 1], [1, 1], [2, 0], [3, 0]],
      [[0, 0], [1.5, 1], [2, 0]], [[0, 1], [1, 0], [2, 1], [3, 0]], [[0, 0], [0.5, 0], [2, 1], [3, 1]], [[0, 0], [1, 1], [2, 0], [2.5, 0], [3, 1]]]) },
  { name: 'Lights Out', twist: 'No pictures. Only your ears.', mode: 'dark', bpm: 100, objs: ['super'], paper: '#16203a',
    hint: 'Every clean answer brings back part of the song',
    phrases: pat([[0, 2], [0, 1, 2, 3], [0, 1.5, 2], [0, 2, 3], [0, 0.5, 1], [0, 1, 3], [0, 1.5, 3], [0, 2, 2.5, 3], [0, 1, 1.5, 2, 3], [0, 0.5, 1, 2, 3]]) },
];
const ENDLESS = { name: 'Endless', twist: 'Random calls that keep speeding up', mode: 'endless', bpm: 96, objs: ['ping'], paper: '#4f7f34',
  hint: 'How long can you keep it bouncing?' };
const POOL = pat([[0], [0, 2], [0, 1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1.5, 2], [0, 0.5, 1], [0, 1.5, 3], [0, 1, 1.5, 3], [0, 0.5, 2, 2.5], [0, 1.5, 2.5, 3], [0, 0.5, 1, 1.5, 3]]);

// ---------- save ----------
function loadSave() {
  const blank = { offset: 0, stars: {}, endlessBest: 0 };
  try { return Object.assign(blank, JSON.parse(localStorage.getItem('callrebound') || '{}')); } catch { return blank; }
}
function persist() { try { localStorage.setItem('callrebound', JSON.stringify(save)); } catch { /* storage blocked in some iframes */ } }

// ---------- state ----------
let save = loadSave();
let offset = save.offset;
let ac = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null, muted = false;
let scene = 'title', menuIndex = 0, paused = false;
let L = null, levelIndex = 0, bpmNow = 96, beat = 0.625, bar = 2.5;
let phrases = [], phraseNo = 0, nextPhraseAt = 0, countInAt = 0, levelDone = false;
let meter = 0.7, score = 0, combo = 0, maxCombo = 0, comebacks = 0, stats = null, result = null;
let comebackPending = false, layers = 3, musicOn = false, musicNext = 0, musicBeat = 0;
let callers = [], players = [];
let particles = [], floaters = [], bannerText = '', bannerAt = -9, shake = 0;
let calib = null;

// ---------- audio ----------
function initAudio() {
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.connect(ac.destination);
  sfxBus = ac.createGain(); sfxBus.connect(master);
  noiseBuf = ac.createBuffer(1, ac.sampleRate / 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  newMusicBus();
}

// Each level gets a fresh music bus, so notes already scheduled for an old level can be silenced at once.
function newMusicBus() {
  if (musicBus) {
    const old = musicBus;
    old.gain.setTargetAtTime(0, ac.currentTime, 0.03);
    setTimeout(() => old.disconnect(), 8000);
  }
  musicBus = ac.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
}

function out(node, bus, pan) {
  if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; node.connect(p); p.connect(bus); }
  else node.connect(bus);
}
function env(gain, t, attack, peak, decay) {
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}
function tone(t, type, f0, f1, dur, vol, bus = sfxBus, pan = 0, attack = 0.003) {
  const o = ac.createOscillator(), a = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(a, t, attack, vol, dur); o.connect(a); out(a, bus, pan);
  o.start(t); o.stop(t + attack + dur + 0.05);
}
function noise(t, dur, vol, hp, bus = sfxBus, pan = 0) {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), a = ac.createGain();
  s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = hp;
  env(a, t, 0.002, vol, dur); s.connect(f); f.connect(a); out(a, bus, pan);
  s.start(t); s.stop(t + dur + 0.05);
}
function playObj(obj, t, pan, v = 1) {
  if (obj === 'ping') { tone(t, 'sine', 2300 * v, 1500 * v, 0.06, 0.45, sfxBus, pan); noise(t, 0.015, 0.35, 3500, sfxBus, pan); }
  else if (obj === 'bball') { tone(t, 'sine', 150 * v, 52 * v, 0.2, 0.95, sfxBus, pan); noise(t, 0.05, 0.3, 300, sfxBus, pan); }
  else { tone(t, 'triangle', 520 * v, 1300 * v, 0.13, 0.32, sfxBus, pan); tone(t, 'sine', 260 * v, 650 * v, 0.11, 0.25, sfxBus, pan); }
}
function blip(f) { if (ac) tone(ac.currentTime, 'triangle', f, f, 0.05, 0.08); }
function thud(t, vol = 0.6) { tone(t, 'sine', 90, 38, 0.22, vol); noise(t, 0.07, vol * 0.3, 120); }
function tick(t, accent) { const f = accent ? 1500 : 1000; tone(t, 'square', f, f, 0.03, 0.07); noise(t, 0.02, 0.12, 6000); }
function fanfare(t) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(t + i * 0.07, 'triangle', f, f, 0.25, 0.16)); }

function musicBeatAt(t, i) {
  const pos = i % 4, barNo = Math.floor(i / 4) % 4;
  const root = [130.81, 110, 87.31, 98][barNo];
  if (layers >= 1) {
    if (pos === 0 || pos === 2) tone(t, 'sine', 120, 45, 0.14, 0.5, musicBus);
    if (pos === 1 || pos === 3) noise(t, 0.09, 0.14, 1800, musicBus);
    noise(t, 0.025, 0.05, 7000, musicBus); noise(t + beat / 2, 0.025, 0.03, 7000, musicBus);
  }
  if (layers >= 2) {
    if (pos === 0) tone(t, 'triangle', root, root, beat * 0.9, 0.22, musicBus);
    if (pos === 2) tone(t + beat / 2, 'triangle', root * 1.5, root * 1.5, beat * 0.4, 0.15, musicBus);
  }
  if (layers >= 3 && pos === 0) {
    for (const m of [2, barNo === 1 ? 2.378 : 2.52, 2.997]) tone(t, 'triangle', root * m, root * m, bar * 0.9, 0.03, musicBus, 0, 0.06);
  }
  if (layers >= 4) {
    const mel = [[0, 4, 7, 4], [9, 7, 4, 2], [5, 9, 12, 9], [7, 11, 14, 12]][barNo];
    const f = 523.25 * Math.pow(2, mel[pos] / 12);
    tone(t, 'triangle', f, f, beat * 0.45, 0.06, musicBus);
  }
}

// ---------- drawing helpers ----------
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  const m = c.map(v => Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt));
  return `rgb(${m[0]},${m[1]},${m[2]})`;
}
const paperCache = {};
function paper(colour) {
  if (paperCache[colour]) return paperCache[colour];
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const p = c.getContext('2d'), r = rng(7);
  p.fillStyle = colour; p.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) {
    p.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    p.fillRect(r() * W, r() * H, 1 + r() * 2, 1);
  }
  p.strokeStyle = 'rgba(255,255,255,0.07)';
  for (let i = 0; i < 70; i++) {
    const x = r() * W, y = r() * H;
    p.beginPath(); p.moveTo(x, y); p.lineTo(x + r() * 30 - 15, y + r() * 8 - 4); p.stroke();
  }
  return (paperCache[colour] = c);
}
function tornPath(x, y, w, h, seed) {
  const r = rng(seed), pts = [];
  for (let px = 0; px <= w; px += 12) pts.push([x + px, y + r() * 6 - 3]);
  for (let py = 0; py <= h; py += 12) pts.push([x + w + r() * 4 - 2, y + py]);
  for (let px = w; px >= 0; px -= 12) pts.push([x + px, y + h + r() * 6 - 3]);
  for (let py = h; py >= 0; py -= 12) pts.push([x + r() * 4 - 2, y + py]);
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) g.lineTo(p[0], p[1]);
  g.closePath();
}
function card(x, y, w, h, colour, seed, rot = 0, lift = 1) {
  g.save();
  g.translate(x + w / 2, y + h / 2); g.rotate(rot); g.translate(-w / 2, -h / 2);
  g.save(); g.translate(3 * lift, 5 * lift); g.fillStyle = 'rgba(0,0,0,0.25)'; tornPath(0, 0, w, h, seed); g.fill(); g.restore();
  g.fillStyle = colour; tornPath(0, 0, w, h, seed); g.fill();
  g.restore();
}
function text(s, x, y, size, colour = '#fbf7ee', align = 'center', weight = '') {
  g.font = font(size, weight); g.textAlign = align; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillText(s, x + 2, y + 3);
  g.fillStyle = colour; g.fillText(s, x, y);
}
function star(x, y, r, filled) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = filled ? '#ffd23f' : 'rgba(0,0,0,0.25)'; g.fill();
  g.lineWidth = 2; g.strokeStyle = filled ? '#8a6a00' : 'rgba(255,255,255,0.3)'; g.stroke();
}
function ball(obj, x, y, squash = 1, alpha = 1, look = null) {
  const o = OBJ[obj], r = o.r;
  g.save(); g.globalAlpha = alpha; g.translate(x, y); g.scale(squash, 1 / squash);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.arc(3, 4, r, 0, 7); g.fill();
  g.fillStyle = o.colour; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.save(); g.clip();
  if (obj === 'bball') {
    g.strokeStyle = '#3a1d0c'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.moveTo(0, -r); g.lineTo(0, r); g.stroke();
    g.beginPath(); g.arc(-r * 1.15, 0, r * 0.8, -1, 1); g.stroke();
    g.beginPath(); g.arc(r * 1.15, 0, r * 0.8, Math.PI - 1, Math.PI + 1); g.stroke();
  } else if (obj === 'super') {
    g.lineWidth = 6;
    g.strokeStyle = '#ffd23f'; g.beginPath(); g.arc(0, 0, r * 0.6, 0.4, 2.6); g.stroke();
    g.strokeStyle = '#3bceac'; g.beginPath(); g.arc(0, 0, r * 0.6, 3.5, 5.7); g.stroke();
  } else {
    g.fillStyle = '#e8642c'; g.fillRect(-r, r * 0.25, r * 2, 4);
  }
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-r * 0.35, -r * 0.42, r * 0.3, r * 0.17, -0.6, 0, 7); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.beginPath(); g.arc(r * 0.25, r * 0.25, r, 0, 7); g.arc(0, 0, r, 0, 7, true); g.fill();
  g.restore();
  g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
  if (look) {
    const er = Math.max(4.5, r * 0.2), ex = r * 0.32, ey = -r * 0.12;
    const blink = (performance.now() / 1000 + x * 0.013) % 3.2 < 0.12;
    for (const side of [-1, 1]) {
      const cx = side * ex;
      if (blink) { g.strokeStyle = '#1b1b1b'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx - er, ey); g.lineTo(cx + er, ey); g.stroke(); continue; }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, ey, er, 0, 7); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#1b1b1b'; g.beginPath(); g.arc(cx + look[0] * er * 0.45, ey + look[1] * er * 0.45, er * 0.5, 0, 7); g.fill();
    }
  }
  g.restore();
}

// ---------- effects ----------
function confetti(x, y, n, big = false) {
  for (let i = 0; i < n; i++) {
    particles.push({ x, y, vx: (Math.random() - 0.5) * (big ? 760 : 380), vy: -180 - Math.random() * (big ? 560 : 320),
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, w: 6 + Math.random() * 7, h: 4 + Math.random() * 4,
      c: CONF[(Math.random() * CONF.length) | 0], life: 1.8 });
  }
}
function floater(s, x, y, c, size) { floaters.push({ s, x, y, c, size, t: 0 }); }
function banner(s) { bannerText = s; bannerAt = performance.now() / 1000; }

// ---------- levels ----------
function setTempo(bpm) { bpmNow = bpm; beat = 60 / bpm; bar = beat * 4; }

function startLevel(i) {
  levelIndex = i; L = i < LEVELS.length ? LEVELS[i] : ENDLESS;
  setTempo(L.bpm);
  meter = 0.7; score = combo = maxCombo = comebacks = 0;
  stats = { perfect: 0, good: 0, miss: 0, extra: 0 };
  comebackPending = false; levelDone = false; paused = false;
  particles = []; floaters = []; shake = 0; bannerAt = -9; phrases = []; phraseNo = 0;
  layers = L.mode === 'dark' ? 1 : 3;
  const xs = L.objs.length === 2 ? [[215, 345], [615, 745]] : [[290], [670]];
  callers = L.objs.map((o, k) => ({ obj: o, x: xs[0][k], hitAt: -9, h: 0 }));
  players = L.objs.map((o, k) => ({ obj: o, x: xs[1][k], hitAt: -9, h: 0 }));
  newMusicBus();
  countInAt = ac.currentTime + 0.3;
  for (let k = 0; k < 4; k++) tick(countInAt + k * beat, k === 0);
  musicOn = true; musicNext = countInAt; musicBeat = 0;
  nextPhraseAt = countInAt + bar;
  scene = 'play';
}

function buildNext() {
  let pattern;
  if (L.mode === 'endless') {
    if (phraseNo > 0 && phraseNo % 4 === 0) setTempo(Math.min(150, bpmNow + 6));
    pattern = POOL[(Math.random() * Math.min(POOL.length, 3 + phraseNo)) | 0];
  } else {
    if (phraseNo >= L.phrases.length) { levelDone = true; return; }
    pattern = L.phrases[phraseNo];
  }
  const at = nextPhraseAt;
  let resp = pattern.map(p => ({ b: p.b, lane: p.lane }));
  if (L.mode === 'mirror') {
    const lo = Math.min(...resp.map(r => r.b)), hi = Math.max(...resp.map(r => r.b));
    resp = resp.map(r => ({ b: lo + hi - r.b, lane: r.lane }));
  }
  phrases.push({
    start: at, bar, beat, gold: comebackPending, misses: 0, no: phraseNo,
    calls: pattern.map(p => ({ t: at + p.b * beat, b: p.b, lane: p.lane, sched: false, seen: false })),
    rebounds: resp.map(r => ({ t: at + bar + r.b * beat, b: r.b, lane: r.lane, judged: false, result: null })),
  });
  phraseNo++;
  nextPhraseAt = at + bar * 2;
}

const isPractice = P => levelIndex === 0 && P.no < 2;
function lanePlayer(lane) { return players[L.mode === 'twokey' ? lane : 0]; }
// Judgement pop-ups sit beside the ball so they never cover the ball or the hint line.
function sideX(pl, lane) { return L.mode === 'twokey' ? pl.x + (lane ? 95 : -95) : pl.x + 120; }

function press(lane) {
  if (scene !== 'play' || paused) return;
  const nowA = ac.currentTime, t = nowA - offset;
  let best = null, other = null;
  for (const P of phrases) for (const r of P.rebounds) {
    if (r.judged) continue;
    const d = Math.abs(r.t - t);
    if (d > GOOD) continue;
    if (L.mode === 'twokey' && r.lane !== lane) { if (!other || d < Math.abs(other.t - t)) other = r; continue; }
    if (!best || d < Math.abs(best.t - t)) best = r;
  }
  const pl = lanePlayer(lane);
  if (best) {
    const perfect = Math.abs(best.t - t) <= PERFECT;
    best.judged = true; best.result = perfect ? 'perfect' : 'good'; stats[best.result]++;
    combo++; maxCombo = Math.max(maxCombo, combo);
    score += (perfect ? 100 : 50) * (1 + Math.floor(combo / 8));
    meter = clamp(meter + (perfect ? 0.05 : 0.025), 0, 1);
    pl.hitAt = nowA; pl.h = perfect ? 1 : 0.6;
    // Perfect hits ring slightly higher than good ones, and no two hits sound exactly alike.
    playObj(pl.obj, nowA, 0.55, (perfect ? 1.0 : 0.94) + Math.random() * 0.06);
    floater(perfect ? 'PERFECT' : 'good', sideX(pl, lane), GROUND - 265, perfect ? '#ffd23f' : '#fbf7ee', perfect ? 40 : 30);
    if (perfect) confetti(pl.x, GROUND - 40, 16);
    return;
  }
  // Pressing during the call is harmless; extra presses in your turn cost a little, so mashing can't win.
  const P = phrases.find(p => nowA >= p.start + p.bar - GOOD && nowA < p.start + p.bar * 2);
  if (!P) return;
  stats.extra++; P.misses++; combo = 0; if (!isPractice(P)) meter = clamp(meter - 0.04, 0, 1);
  pl.hitAt = nowA; pl.h = 0.15; thud(nowA, 0.3);
  floater(other ? 'wrong ball!' : 'extra', sideX(pl, lane), GROUND - 265, '#ffb3a7', 26);
}

function finalize(P) {
  if (P.gold && P.misses === 0) {
    meter = clamp(meter + 0.3 + 0.45 * (1 - meter), 0, 1);
    comebacks++; banner('BOUNCED BACK!'); confetti(W / 2, 330, 70, true); fanfare(ac.currentTime);
  }
  comebackPending = P.misses > 0 && !isPractice(P);
  const next = phrases.find(p => p.start > P.start);
  if (next) next.gold = comebackPending;
  if (L.mode === 'dark' && P.misses === 0) layers = Math.min(4, layers + 1);
}

function finishLevel() {
  const total = stats.perfect + stats.good + stats.miss;
  const acc = total ? clamp((stats.perfect + 0.6 * stats.good - 0.3 * stats.extra) / total, 0, 1) : 0;
  const stars = acc >= 0.93 ? 3 : acc >= 0.8 ? 2 : acc >= 0.6 ? 1 : 0;
  save.stars[levelIndex] = Math.max(save.stars[levelIndex] || 0, stars); persist();
  result = { acc, stars, finale: L.mode === 'dark' };
  scene = 'result';
  if (result.finale) { layers = 4; banner('THE SONG IS BACK'); } else { musicOn = false; newMusicBus(); }
  confetti(W / 2, 200, 90, true); fanfare(ac.currentTime + 0.05);
}

function fail() {
  scene = 'fail'; musicOn = false; newMusicBus(); thud(ac.currentTime, 0.8);
  result = { survived: Math.max(0, phraseNo - 2) };
  if (L.mode === 'endless' && result.survived > save.endlessBest) { save.endlessBest = result.survived; persist(); result.record = true; }
}

function toMenu() { scene = 'menu'; musicOn = false; paused = false; if (ac) newMusicBus(); }

function updatePlay(now) {
  if (!levelDone && now >= nextPhraseAt - 0.25) buildNext();
  for (const P of phrases) {
    for (const c of P.calls) {
      if (!c.sched && c.t - now < LOOKAHEAD) { c.sched = true; playObj(L.objs[c.lane], c.t, -0.55); }
      if (!c.seen && now >= c.t) { c.seen = true; const cb = callers[c.lane]; cb.hitAt = c.t; cb.h = 0.85; }
    }
    for (const r of P.rebounds) {
      if (r.judged || now - offset <= r.t + GOOD) continue;
      r.judged = true; r.result = 'miss'; stats.miss++; P.misses++; combo = 0;
      if (!isPractice(P)) meter = clamp(meter - 0.15, 0, 1);
      shake = 10;
      const pl = lanePlayer(r.lane); pl.hitAt = now; pl.h = 0.08; pl.missAt = now; thud(now);
      floater('miss', sideX(pl, r.lane), GROUND - 265, '#ffb3a7', 32);
    }
  }
  for (const P of phrases.slice()) {
    if (now >= P.start + P.bar * 2 && P.rebounds.every(r => r.judged)) { finalize(P); phrases.splice(phrases.indexOf(P), 1); }
  }
  if (meter <= 0) return fail();
  if (levelDone && phrases.length === 0) finishLevel();
}

function updateMusic(now) {
  while (musicOn && musicNext < now + LOOKAHEAD) { musicBeatAt(musicNext, musicBeat++); musicNext += beat; }
  if (musicBus && musicOn) {
    const target = scene === 'play' ? (L.mode === 'dark' ? 0.6 : 0.32) * (0.3 + 0.7 * meter) : 0.5;
    musicBus.gain.setTargetAtTime(target, now, 0.08);
  }
}

// ---------- calibration ----------
const CAL_BEAT = 0.6, CAL_N = 16;
function startCalib() {
  calib = { t0: ac.currentTime + 0.6, taps: [], done: false, value: null };
  for (let k = 0; k < CAL_N; k++) tick(calib.t0 + k * CAL_BEAT, k % 4 === 0);
  scene = 'calib';
}
function calibTap() {
  if (calib.done) return;
  const t = ac.currentTime, k = Math.round((t - calib.t0) / CAL_BEAT);
  const dt = t - (calib.t0 + k * CAL_BEAT);
  if (k >= 4 && k < CAL_N && Math.abs(dt) < 0.25) calib.taps.push(dt);
}
function updateCalib(now) {
  if (!calib.done && now > calib.t0 + CAL_N * CAL_BEAT + 0.2) {
    calib.done = true;
    if (calib.taps.length >= 4) {
      const s = calib.taps.slice().sort((a, b) => a - b);
      calib.value = s[Math.floor(s.length / 2)];
    }
  }
}

// ---------- scenes: draw ----------
const now = () => (ac ? ac.currentTime : performance.now() / 1000);
function bounceLift(hitAt, h) {
  const dur = Math.min(beat * 0.95, 0.55), p = (now() - hitAt) / dur;
  return p < 0 || p > 1 ? 0 : h * 4 * p * (1 - p);
}
function drawActor(a, alpha = 1, look = null) {
  const r = OBJ[a.obj].r, lift = bounceLift(a.hitAt, a.h);
  const squash = now() - a.hitAt < 0.07 ? 1.28 : 1 - lift * 0.08;
  g.fillStyle = `rgba(0,0,0,${0.22 * alpha})`;
  g.beginPath(); g.ellipse(a.x, GROUND + 4, r * (1 - lift * 0.45), 7, 0, 0, 7); g.fill();
  ball(a.obj, a.x, GROUND - r * (1 / squash) - lift * LIFT, squash, alpha, look);
}

function drawGround(colour, seed) { card(-20, GROUND, W + 40, H - GROUND + 30, shade(colour, -0.28), seed, 0, 0.6); }

const callX = b => 205 + b * 68, rebX = b => 505 + b * 68;
function drawTrack(n) {
  const P = phrases.find(p => n >= p.start && n < p.start + p.bar * 2) || phrases[0];
  const gold = P && P.gold;
  card(170, 22, 620, 78, gold ? '#ffe9a6' : '#eef0ec', 11, -0.005);
  if (gold) { g.lineWidth = 4; g.strokeStyle = '#d19a00'; g.strokeRect(176, 27, 608, 68); }
  text('call', 330, 38, 16, '#5b5b5b'); text('your rebound', 630, 38, 16, '#5b5b5b');
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(484, 32, 3, 60);
  for (let b = 0; b < 4; b += 0.5) {
    const hgt = b % 1 ? 6 : 14;
    g.fillRect(callX(b) - 1, 72 - hgt / 2, 2, hgt); g.fillRect(rebX(b) - 1, 72 - hgt / 2, 2, hgt);
  }
  if (!P) return;
  const laneY = lane => (L.mode === 'twokey' ? (lane ? 62 : 82) : 72);
  const laneC = lane => (L.mode === 'twokey' ? (lane ? '#9aa4a8' : '#e2762f') : OBJ[L.objs[0]].colour === '#fbfaf4' ? '#e8642c' : OBJ[L.objs[0]].colour);
  for (const c of P.calls) if (c.seen) { g.fillStyle = laneC(c.lane); g.beginPath(); g.arc(callX(c.b), laneY(c.lane), 9, 0, 7); g.fill(); }
  const callDone = n >= P.start + P.bar;
  P.rebounds.forEach((r, i) => {
    const shown = L.mode === 'mirror' ? callDone : P.calls[i] && P.calls[i].seen;
    if (!shown && !r.result) return;
    const x = rebX(r.b), y = laneY(r.lane);
    if (r.result === 'miss') {
      g.strokeStyle = '#d62828'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(x - 8, y - 8); g.lineTo(x + 8, y + 8); g.moveTo(x + 8, y - 8); g.lineTo(x - 8, y + 8); g.stroke();
    } else if (r.result) {
      g.fillStyle = r.result === 'perfect' ? '#f2b705' : '#8ecae6'; g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill();
    } else {
      g.strokeStyle = laneC(r.lane); g.lineWidth = 3; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke();
    }
  });
  const f = (n - P.start) / P.bar;
  if (f >= 0 && f < 2) {
    const x = f < 1 ? callX(f * 4) : rebX((f - 1) * 4);
    g.fillStyle = '#2b2b2b'; g.fillRect(x - 1.5, 44, 3, 50);
  }
  if (gold) text('COMEBACK PHRASE: answer it cleanly to refill your meter', 480, 120, 19, '#ffd23f');
}

function drawMeter() {
  card(230, 538, 500, 26, '#eef0ec', 23, 0.004, 0.6);
  const c = meter < 0.3 ? '#d62828' : meter < 0.6 ? '#f2b705' : '#2a9d5c';
  g.fillStyle = c; g.fillRect(236, 543, 488 * meter, 16);
  text('bounce-back meter', 480, 525, 17, '#fbf7ee');
}

function drawPlay() {
  const n = now(), dark = L.mode === 'dark';
  const cur = phrases.find(p => n >= p.start && n < p.start + p.bar * 2);
  const callTurn = !cur || n < cur.start + cur.bar;
  // The caller watches you answer; you watch the caller, and look at the floor after a miss.
  const callerLook = callTurn ? [0, 0] : [1, 0];
  const playerLook = a => (n - (a.missAt || -9) < 0.6 ? [0, 1] : callTurn ? [-1, 0] : [0, -0.4]);
  g.save();
  if (shake > 0.2) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  g.drawImage(paper(L.paper), 0, 0);
  if (!dark) {
    card(70, 150, 130, 70, shade(L.paper, 0.18), 3, -0.06, 0.5);
    card(835, 330, 100, 56, shade(L.paper, 0.15), 5, 0.05, 0.5);
  }
  drawGround(L.paper, 9);
  if (dark) {
    for (const a of callers) { const k = clamp(1 - (n - a.hitAt) * 2.2, 0, 1); if (k > 0) drawActor(a, k, callerLook); }
    for (const a of players) drawActor(a, clamp(1 - (n - a.hitAt) * 1.4, 0.14, 1), playerLook(a));
  } else {
    callers.forEach(a => drawActor(a, 1, callerLook)); players.forEach(a => drawActor(a, 1, playerLook(a)));
    drawTrack(n);
  }
  const P = phrases.find(p => n >= p.start && n < p.start + p.bar * 2);
  if (n < countInAt + bar) {
    const k = Math.floor((n - countInAt) / beat) + 1;
    text(k >= 1 ? String(k) : 'ready', W / 2, 250, 80);
  } else if (P) {
    const callTurn = n < P.start + P.bar;
    const cx = callers.reduce((s, a) => s + a.x, 0) / callers.length, px = players.reduce((s, a) => s + a.x, 0) / players.length;
    text(callTurn ? 'listen…' : 'listen', cx, GROUND + 45, callTurn ? 30 : 22, callTurn ? '#fbf7ee' : 'rgba(255,255,255,0.45)');
    text('your turn!', px, GROUND + 45, callTurn ? 22 : 30, callTurn ? 'rgba(255,255,255,0.45)' : '#fbf7ee');
  }
  if (phraseNo <= 2 && !levelDone) text(L.hint, W / 2, 150, 24, '#fbf7ee');
  if (cur && isPractice(cur)) text('practice: misses don\u2019t count yet', W / 2, 182, 19, 'rgba(255,255,255,0.8)');
  if (L.mode === 'twokey') {
    ['F', 'J'].forEach((key, i) => {
      const a = players[i], x = a.x + (i ? 1 : -1) * (OBJ[a.obj].r + 26);
      card(x - 15, GROUND - 34, 30, 30, '#eef0ec', 50 + i, 0, 0.5); text(key, x, GROUND - 18, 20, '#264653', 'center', 'bold');
    });
  }
  if (dark) {
    text(`song layers: ${layers} / 4`, W / 2, 60, 22, '#c7d2fe');
    if (phrases.some(p => p.gold && n >= p.start && n < p.start + p.bar * 2)) text('COMEBACK PHRASE: answer it cleanly', 480, 100, 22, '#ffd23f');
  }
  drawMeter();
  text(`${score}`, 30, 40, 30, '#fbf7ee', 'left', 'bold');
  if (combo >= 2) text(`${combo} in a row`, 30, 74, 20, '#ffd23f', 'left');
  text(L.name, W - 30, 40, 24, '#fbf7ee', 'right');
  const total = L.mode === 'endless' ? '' : ` / ${L.phrases.length}`;
  text(`${Math.min(phraseNo, L.phrases ? L.phrases.length : phraseNo)}${total}`, W - 30, 70, 18, 'rgba(255,255,255,0.75)', 'right');
  g.restore();
  // Colour drains as the meter empties: the world itself "loses its bounce".
  const drain = clamp((0.7 - meter) / 0.7, 0, 1) * 0.95;
  if (drain > 0.01) {
    g.save(); g.globalCompositeOperation = 'saturation'; g.fillStyle = `rgba(128,128,128,${drain})`; g.fillRect(0, 0, W, H); g.restore();
  }
}

function drawTitle() {
  g.drawImage(paper('#2f8f8a'), 0, 0);
  drawGround('#2f8f8a', 9);
  card(170, 90, 620, 150, '#ee4266', 41, -0.02);
  text('Call & Rebound', W / 2, 150, 76, '#fbf7ee', 'center', 'bold');
  text('a rhythm game about bouncing back', W / 2, 212, 24, '#ffe3e8');
  const t = performance.now() / 1000, per = 1.2, ph = (t % (per * 2)) / per;
  const hop = p => (p >= 0 && p <= 1 ? 4 * p * (1 - p) : 0);
  ball('ping', 150, GROUND - 24 - hop(ph) * 160, 1, 1, [1, 0]);
  ball('ping', 810, GROUND - 24 - hop(ph - 1) * 160, 1, 1, [-1, 0]);
  text('click or press SPACE to start', W / 2, 330, 32, '#fbf7ee');
  text('SPACE = bounce it back    R = restart    M = mute', W / 2, 375, 21, 'rgba(255,255,255,0.85)');
  text('headphones help', W / 2, 408, 18, 'rgba(255,255,255,0.65)');
}

function cardRect(i) { return { x: i % 2 ? 505 : 75, y: 112 + Math.floor(i / 2) * 120, w: 380, h: 100 }; }
const CAL_RECT = { x: 300, y: 492, w: 360, h: 56 };
function drawMenu() {
  g.drawImage(paper('#264653'), 0, 0);
  text('Call & Rebound', W / 2, 58, 46, '#fbf7ee', 'center', 'bold');
  const all = [...LEVELS, ENDLESS];
  all.forEach((lv, i) => {
    const r = cardRect(i), sel = i === menuIndex;
    card(r.x, r.y - (sel ? 6 : 0), r.w, r.h, lv.paper, 100 + i, (i % 3 - 1) * 0.012, sel ? 1.8 : 0.8);
    if (sel) { g.lineWidth = 4; g.strokeStyle = '#ffd23f'; g.strokeRect(r.x + 4, r.y - 2, r.w - 8, r.h - 8); }
    const y = r.y - (sel ? 6 : 0);
    text(i < LEVELS.length ? `${i + 1}  ${lv.name}` : lv.name, r.x + 22, y + 34, 30, '#fbf7ee', 'left', 'bold');
    text(lv.twist, r.x + 22, y + 72, 18, 'rgba(255,255,255,0.88)', 'left');
    if (i < LEVELS.length) for (let s = 0; s < 3; s++) star(r.x + r.w - 82 + s * 26, y + 34, 11, (save.stars[i] || 0) > s);
    else text(`best: ${save.endlessBest}`, r.x + r.w - 24, y + 34, 20, '#fbf7ee', 'right');
  });
  card(CAL_RECT.x, CAL_RECT.y, CAL_RECT.w, CAL_RECT.h, '#eef0ec', 77, 0.01, 0.7);
  text(`C: calibrate timing (${offset >= 0 ? '+' : ''}${Math.round(offset * 1000)} ms)`, W / 2, CAL_RECT.y + 28, 22, '#264653');
  text('arrows to choose  ·  ENTER or click to play  ·  M mutes', W / 2, 578, 17, 'rgba(255,255,255,0.75)');
}

function drawCalib() {
  g.drawImage(paper('#6d597a'), 0, 0);
  text('Timing check', W / 2, 60, 44, '#fbf7ee', 'center', 'bold');
  const n = now(), k = Math.floor((n - calib.t0) / CAL_BEAT);
  const into = (n - calib.t0) / CAL_BEAT - k;
  const live = k >= 0 && k < CAL_N;
  text(!live && !calib.done ? 'get ready…' : k < 4 && live ? 'listen to the clicks…' : calib.done ? '' : 'tap SPACE with every click',
    W / 2, 130, 28, '#fbf7ee');
  if (live) { const r = 40 + (1 - clamp(into * 3, 0, 1)) * 30; g.fillStyle = k % 4 === 0 ? '#ffd23f' : '#fbf7ee'; g.beginPath(); g.arc(W / 2, 250, r, 0, 7); g.fill(); }
  card(180, 360, 600, 60, '#eef0ec', 61, 0, 0.6);
  g.fillStyle = '#6d597a'; g.fillRect(479, 368, 2, 44);
  text('early', 215, 390, 16, '#6d597a'); text('late', 745, 390, 16, '#6d597a');
  for (const dt of calib.taps) { g.fillStyle = '#ee4266'; g.beginPath(); g.arc(480 + clamp(dt / 0.25, -1, 1) * 280, 390, 7, 0, 7); g.fill(); }
  if (calib.done) {
    if (calib.value === null) text('Not enough taps. R to try again, ESC to go back.', W / 2, 470, 24);
    else {
      text(`Your timing offset: ${calib.value >= 0 ? '+' : ''}${Math.round(calib.value * 1000)} ms`, W / 2, 460, 30, '#ffd23f');
      text('ENTER to save  ·  R to try again  ·  ESC to go back', W / 2, 510, 20);
    }
  }
}

function drawResult() {
  g.drawImage(paper(L.paper), 0, 0);
  drawGround(L.paper, 9);
  card(230, 70, 500, 330, '#eef0ec', 88, -0.01);
  g.fillStyle = '#264653';
  text(`${L.name} cleared!`, W / 2, 115, 40, '#264653', 'center', 'bold');
  for (let s = 0; s < 3; s++) star(W / 2 - 60 + s * 60, 180, 24, result.stars > s);
  text(`accuracy ${Math.round(result.acc * 100)}%`, W / 2, 240, 26, '#264653');
  text(`perfect ${stats.perfect}   good ${stats.good}   miss ${stats.miss}`, W / 2, 278, 21, '#264653');
  text(`best run ${maxCombo}   ·   bounced back ${comebacks}×   ·   score ${score}`, W / 2, 314, 21, '#264653');
  const last = levelIndex >= LEVELS.length - 1;
  text(last ? 'You finished all five. ENTER for the menu' : 'ENTER: next level', W / 2, 362, 22, '#ee4266');
  text('R: play again  ·  ESC: menu', W / 2, 440, 22);
  if (result.finale) text('the whole song is back. Listen.', W / 2, 490, 24, '#ffd23f');
}

function drawFail() {
  g.drawImage(paper(L.paper), 0, 0);
  drawGround(L.paper, 9);
  players.forEach(a => ball(a.obj, a.x, GROUND - OBJ[a.obj].r * 0.75, 1.35, 1, [0, 1]));
  g.save(); g.globalCompositeOperation = 'saturation'; g.fillStyle = 'rgba(128,128,128,0.9)'; g.fillRect(0, 0, W, H); g.restore();
  text('The ball stopped bouncing.', W / 2, 170, 48, '#fbf7ee', 'center', 'bold');
  if (L.mode === 'endless') text(`You kept it going for ${result.survived} phrases${result.record ? ' (new best!)' : ` (best ${save.endlessBest})`}`, W / 2, 240, 26);
  else text('Every miss drains the meter. Nail the gold comeback phrases to fill it back up.', W / 2, 240, 21);
  text('R or ENTER: bounce back  ·  ESC: menu', W / 2, 320, 28, '#ffd23f');
}

function drawEffects(dt) {
  for (const p of particles) {
    p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
    g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.c; g.globalAlpha = clamp(p.life, 0, 1);
    g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
  }
  particles = particles.filter(p => p.life > 0 && p.y < H + 40);
  for (const f of floaters) {
    f.t += dt;
    g.save(); g.globalAlpha = clamp(1 - f.t / 0.8, 0, 1); text(f.s, f.x, f.y - f.t * 25, f.size, f.c, 'center', 'bold'); g.restore();
  }
  floaters = floaters.filter(f => f.t < 0.8);
  const bt = performance.now() / 1000 - bannerAt;
  if (bt < 1.4) {
    g.save(); g.globalAlpha = clamp(1.4 - bt, 0, 1);
    const s = 1 + Math.max(0, 0.3 - bt) * 1.5;
    g.translate(W / 2, 300); g.scale(s, s); text(bannerText, 0, 0, 64, '#ffd23f', 'center', 'bold'); g.restore();
  }
  shake *= Math.pow(0.0001, dt);
}

// ---------- loop ----------
let lastFrame = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastFrame) / 1000); lastFrame = ts;
  if (ac && !paused) {
    const n = ac.currentTime;
    if (scene === 'play') updatePlay(n);
    if (scene === 'calib') updateCalib(n);
    updateMusic(n);
  }
  if (scene === 'title') drawTitle();
  else if (scene === 'menu') drawMenu();
  else if (scene === 'calib') drawCalib();
  else if (scene === 'play') drawPlay();
  else if (scene === 'result') drawResult();
  else if (scene === 'fail') drawFail();
  drawEffects(dt);
  if (paused) {
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, W, H);
    text('Paused', W / 2, 260, 60, '#fbf7ee', 'center', 'bold');
    text('click or press SPACE to keep bouncing  ·  ESC for the menu', W / 2, 330, 24);
  }
  if (muted) text('muted (M)', W - 20, H - 18, 16, 'rgba(255,255,255,0.7)', 'right');
  requestAnimationFrame(frame);
}

// ---------- input ----------
function begin() {
  if (!ac) initAudio();
  ac.resume();
  // First-time players go straight into Level 1; returning players get the menu.
  const played = Object.keys(save.stars).length > 0 || save.endlessBest > 0;
  if (played) scene = 'menu'; else choose(0);
}
function pause() { if (scene === 'play' && !paused && ac) { paused = true; ac.suspend(); } }
function unpause() { paused = false; ac.resume(); }
function choose(i) { menuIndex = i; startLevel(i); }
function afterResult() { if (levelIndex < LEVELS.length - 1) startLevel(levelIndex + 1); else toMenu(); }

const LEFT_KEYS = ['KeyF', 'KeyD', 'ArrowLeft'], RIGHT_KEYS = ['KeyJ', 'KeyK', 'ArrowRight'];
window.addEventListener('keydown', e => {
  const k = e.code;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  if (k === 'KeyM' && ac) { muted = !muted; master.gain.value = muted ? 0 : 1; return; }
  if (scene === 'title') { if (k === 'Space' || k === 'Enter') begin(); return; }
  if (scene === 'menu') {
    const was = menuIndex;
    if (k === 'ArrowRight') menuIndex = Math.min(5, menuIndex + 1);
    if (k === 'ArrowLeft') menuIndex = Math.max(0, menuIndex - 1);
    if (k === 'ArrowDown') menuIndex = Math.min(5, menuIndex + 2);
    if (k === 'ArrowUp') menuIndex = Math.max(0, menuIndex - 2);
    if (menuIndex !== was) blip(660 + menuIndex * 60);
    if (k === 'Enter' || k === 'Space') choose(menuIndex);
    if (k === 'KeyC') startCalib();
    return;
  }
  if (scene === 'calib') {
    if (k === 'Escape') toMenu();
    else if (k === 'KeyR') startCalib();
    else if (k === 'Enter' && calib.done && calib.value !== null) { offset = calib.value; save.offset = offset; persist(); toMenu(); }
    else if (k === 'Space' || LEFT_KEYS.includes(k) || RIGHT_KEYS.includes(k)) calibTap();
    return;
  }
  if (scene === 'play') {
    if (k === 'Escape') { if (paused) ac.resume(); toMenu(); return; }
    if (paused) { if (k === 'Space' || k === 'Enter') unpause(); return; }
    if (k === 'KeyR') { startLevel(levelIndex); return; }
    if (L.mode === 'twokey') { if (LEFT_KEYS.includes(k)) press(0); else if (RIGHT_KEYS.includes(k)) press(1); }
    else if (k === 'Space' || LEFT_KEYS.includes(k) || RIGHT_KEYS.includes(k)) press(0);
    return;
  }
  if (scene === 'result') { if (k === 'Enter') afterResult(); if (k === 'KeyR') startLevel(levelIndex); if (k === 'Escape') toMenu(); return; }
  if (scene === 'fail') { if (k === 'KeyR' || k === 'Enter') startLevel(levelIndex); if (k === 'Escape') toMenu(); }
});

function toCanvas(e) { const r = cvs.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; }
const inside = (x, y, r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
cvs.addEventListener('pointerdown', e => {
  cvs.focus();
  const [x, y] = toCanvas(e);
  if (scene === 'title') return begin();
  if (scene === 'menu') {
    for (let i = 0; i < 6; i++) if (inside(x, y, cardRect(i))) return choose(i);
    if (inside(x, y, CAL_RECT)) startCalib();
    return;
  }
  if (scene === 'calib') return calibTap();
  if (scene === 'play') { if (paused) return unpause(); return press(L.mode === 'twokey' && x > W / 2 ? 1 : 0); }
  if (scene === 'result') return afterResult();
  if (scene === 'fail') return startLevel(levelIndex);
});

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', pause);

requestAnimationFrame(frame);
