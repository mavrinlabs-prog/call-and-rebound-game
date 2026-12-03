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

