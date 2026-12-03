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

