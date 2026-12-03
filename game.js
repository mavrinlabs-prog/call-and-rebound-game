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

