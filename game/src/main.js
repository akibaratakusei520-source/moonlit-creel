// Moonlit Creel — one quiet fishing day on a mountain lake, dawn to dusk.
// Aim with the mouse, hold to charge the cast, release to throw. Watch the
// bobber: when it plunges, click fast to set the hook, then hold and release
// to keep the tension needle in the green until the fish tires. Every catch
// goes in the creel log and pays coins; spend them at the dock shop (B) on a
// better rod, line and lures before the sun goes down. L opens the log,
// M mutes, R restarts the day. No assets, no network: everything is drawn
// and sounded from this file.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 960;
const H = 540;
const WATER_Y = 330;
const DAY_SECONDS = 180;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = Number(params.get('seed') || 7) >>> 0;
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
function rand(a, b) { return a + rnd() * (b - a); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

// Twelve residents of the lake. depth 0..1 (where they cruise), fight = how
// hard they pull, value = coins per kilogram, rarity weights the draw.
const SPECIES = [
  { name: 'Pebble Minnow',   color: '#b8c4c9', belly: '#e8eef0', minKg: 0.05, maxKg: 0.3,  depth: 0.15, fight: 0.25, value: 6,   rarity: 30 },
  { name: 'Sunny Perch',     color: '#e8a33d', belly: '#f7d774', minKg: 0.2,  maxKg: 1.1,  depth: 0.3,  fight: 0.45, value: 14,  rarity: 24 },
  { name: 'Reed Pikelet',    color: '#5d8a4a', belly: '#cfe0b8', minKg: 0.4,  maxKg: 2.2,  depth: 0.45, fight: 0.7,  value: 18,  rarity: 16 },
  { name: 'Copper Trout',    color: '#b06a3b', belly: '#f0c9a0', minKg: 0.5,  maxKg: 2.8,  depth: 0.55, fight: 0.85, value: 26,  rarity: 13 },
  { name: 'Bluegill Bard',   color: '#4a7fb5', belly: '#bcd6ee', minKg: 0.3,  maxKg: 1.4,  depth: 0.35, fight: 0.55, value: 22,  rarity: 12 },
  { name: 'Mossback Carp',   color: '#7a7d3a', belly: '#d8d9a8', minKg: 1.2,  maxKg: 5.5,  depth: 0.8,  fight: 1.0,  value: 16,  rarity: 10 },
  { name: 'Silver Dace',     color: '#cfd8dc', belly: '#ffffff', minKg: 0.15, maxKg: 0.7,  depth: 0.2,  fight: 0.5,  value: 30,  rarity: 8 },
  { name: 'Ember Koi',       color: '#d95f33', belly: '#ffd9b0', minKg: 0.8,  maxKg: 3.6,  depth: 0.6,  fight: 1.05, value: 44,  rarity: 5 },
  { name: 'Ghost Catfish',   color: '#6b7a8d', belly: '#c3cedb', minKg: 2.0,  maxKg: 9.0,  depth: 0.9,  fight: 1.3,  value: 34,  rarity: 4 },
  { name: 'Aurora Salmon',   color: '#3fa08a', belly: '#f2b8c6', minKg: 1.5,  maxKg: 6.5,  depth: 0.5,  fight: 1.45, value: 58,  rarity: 3 },
  { name: 'Old Lantern Eel', color: '#8a6d3b', belly: '#ffe9a8', minKg: 1.0,  maxKg: 4.5,  depth: 0.85, fight: 1.6,  value: 72,  rarity: 2 },
  { name: 'Moonscale Leviathan', color: '#7d6fb8', belly: '#e6defa', minKg: 6.0, maxKg: 18.0, depth: 0.95, fight: 2.1, value: 120, rarity: 1 },
];

const UPGRADES = [
  { id: 'rod',  name: 'Willow Rod',    desc: 'Cast 25% farther, steadier needle', prices: [40, 90, 180] },
  { id: 'line', name: 'Braided Line',  desc: 'Wider green tension zone',          prices: [35, 80, 160] },
  { id: 'lure', name: 'Firefly Lure',  desc: 'Bites come sooner, rarer fish',     prices: [45, 100, 200] },
];

const state = {
  mode: 'title', // title | aim | charging | flying | waiting | bite | reeling | caught | log | shop | dusk
  prevMode: 'aim',
  time: 0,
  dayT: 0.06, // 0 dawn .. 1 dusk
  mouse: { x: 700, y: 200 },
  power: 0,
  powerDir: 1,
  bobber: null,
  fish: [],        // ambient shadows
  hooked: null,    // {species, kg, stamina, distance, tension, surge}
  biteAt: 0,
  biteWindow: 0,
  nibbleAt: 0,
  castCount: 0,
  coins: 0,
  log: [],         // {name, kg, coins}
  levels: { rod: 0, line: 0, lure: 0 },
  message: '',
  messageAt: 0,
  ripples: [],
  splashes: [],
  birds: [],
  clouds: [],
  muted: false,
  best: Number(localStorage.getItem('moonlit-creel-best') || 0),
};

function say(text) {
  state.message = text;
  state.messageAt = state.time;
  statusEl.textContent = text;
}

function resetDay() {
  state.dayT = 0.06;
  state.coins = 0;
  state.log = [];
  state.levels = { rod: 0, line: 0, lure: 0 };
  state.castCount = 0;
  state.hooked = null;
  state.bobber = null;
  state.mode = 'aim';
  say('Dawn on the lake. Aim with the mouse, hold to charge, release to cast.');
}

// --- tiny synthesized sound -------------------------------------------------
let audio = null;
function ensureAudio() {
  if (!audio && !state.muted) {
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
  }
  if (audio && audio.state === 'suspended') audio.resume();
}
function tone(freq, dur, type = 'sine', gain = 0.08, slideTo = null) {
  if (!audio || state.muted) return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const g = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(audio.destination);
  osc.start(t);
  osc.stop(t + dur);
}
function noiseBurst(dur, gain = 0.05, freq = 900) {
  if (!audio || state.muted) return;
  const t = audio.currentTime;
  const len = Math.max(1, Math.floor(audio.sampleRate * dur));
  const buf = audio.createBuffer(1, len, audio.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audio.createBufferSource();
  src.buffer = buf;
  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const g = audio.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(audio.destination);
  src.start(t);
}
const sfx = {
  cast() { noiseBurst(0.35, 0.06, 1400); },
  plip() { tone(520, 0.18, 'sine', 0.09, 180); noiseBurst(0.12, 0.04, 700); },
  nibble() { tone(880, 0.07, 'triangle', 0.05); },
  bite() { tone(1180, 0.12, 'square', 0.05); tone(1560, 0.16, 'square', 0.04); },
  reel() { tone(rand(300, 420), 0.05, 'triangle', 0.03); },
  snap() { noiseBurst(0.2, 0.1, 2400); tone(220, 0.3, 'sawtooth', 0.05, 70); },
  caught() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.08), i * 90)); },
  coin() { tone(1320, 0.1, 'square', 0.04); setTimeout(() => tone(1760, 0.16, 'square', 0.04), 70); },
  denied() { tone(196, 0.2, 'sawtooth', 0.05); },
};

// --- lake life --------------------------------------------------------------
function spawnAmbient() {
  state.fish = [];
  for (let i = 0; i < 14; i++) {
    const sp = SPECIES[Math.floor(rand(0, 8))];
    state.fish.push({
      species: sp,
      x: rand(300, W - 30),
      depth: clamp(sp.depth + rand(-0.12, 0.12), 0.08, 0.97),
      dir: rnd() < 0.5 ? -1 : 1,
      speed: rand(8, 26),
      size: rand(14, 34),
      phase: rand(0, Math.PI * 2),
    });
  }
  state.clouds = Array.from({ length: 7 }, () => ({
    x: rand(0, W), y: rand(24, 130), s: rand(0.6, 1.6), v: rand(2, 7),
  }));
  state.birds = Array.from({ length: 5 }, () => ({
    x: rand(0, W), y: rand(50, 150), v: rand(14, 30), phase: rand(0, 6),
  }));
}

function pickSpecies(depthBias) {
  const lureBonus = state.levels.lure * 0.35;
  let total = 0;
  const weights = SPECIES.map((sp) => {
    const depthFit = 1 - Math.abs(sp.depth - depthBias) * 0.75;
    const rareBoost = sp.rarity <= 5 ? 1 + lureBonus : 1;
    const w = Math.max(0.05, sp.rarity * depthFit * rareBoost);
    total += w;
    return w;
  });
  let roll = rnd() * total;
  for (let i = 0; i < SPECIES.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return SPECIES[i];
  }
  return SPECIES[0];
}

function rodTip() { return { x: 238, y: 218 }; }

function castTarget() {
  // Aim point clamps to open water; power scales the throw toward it and beyond.
  const tx = clamp(state.mouse.x, 330, W - 26);
  const ty = clamp(state.mouse.y, WATER_Y + 14, H - 26);
  return { x: tx, y: ty };
}

function beginCharge() {
  if (state.mode !== 'aim') return;
  state.mode = 'charging';
  state.power = 0;
  state.powerDir = 1;
}

function releaseCast() {
  if (state.mode !== 'charging') return;
  const target = castTarget();
  const tip = rodTip();
  const reach = 0.45 + state.power * 0.75 + state.levels.rod * 0.08;
  const landX = clamp(lerp(tip.x, target.x, reach) + rand(-8, 8), 320, W - 20);
  const landY = clamp(lerp(WATER_Y + 26, target.y, reach), WATER_Y + 12, H - 22);
  state.bobber = {
    x: tip.x, y: tip.y, fromX: tip.x, fromY: tip.y,
    landX, landY, t: 0, dur: 0.55 + state.power * 0.45, settled: false,
  };
  state.mode = 'flying';
  state.castCount++;
  sfx.cast();
}

function scheduleBite() {
  const lure = state.levels.lure;
  const wait = rand(2.2, 6.5) * (1 - lure * 0.16);
  state.biteAt = state.time + wait;
  state.nibbleAt = state.time + wait * rand(0.35, 0.7);
}

function startBite() {
  state.mode = 'bite';
  state.biteWindow = 0.85;
  sfx.bite();
  splash(state.bobber.x, state.bobber.y, 10);
  say('It plunges — click or press Space to set the hook!');
}

function setHook() {
  const depthBias = clamp((state.bobber.landY - WATER_Y) / (H - WATER_Y), 0, 1);
  const sp = pickSpecies(depthBias);
  const kg = rand(sp.minKg, sp.maxKg) * (0.75 + rnd() * 0.5);
  state.hooked = {
    species: sp,
    kg,
    stamina: 1,
    distance: clamp((state.bobber.x - 250) / 620, 0.25, 1),
    tension: 0.45,
    surge: 0,
    surgeAt: state.time + rand(0.8, 1.8),
    x: state.bobber.x,
    y: state.bobber.y + 26,
    reelTick: 0,
  };
  state.mode = 'reeling';
  say(`Hooked something ${kg > 3 ? 'heavy' : 'lively'}! Hold to reel, release to ease — keep tension in the green.`);
}

function landFish() {
  const h = state.hooked;
  const coins = Math.max(1, Math.round(h.kg * h.species.value));
  state.coins += coins;
  state.log.push({ name: h.species.name, kg: h.kg, coins });
  state.caughtFish = { species: h.species, kg: h.kg, coins };
  state.hooked = null;
  state.bobber = null;
  state.mode = 'caught';
  splash(300, WATER_Y + 8, 16);
  sfx.caught();
  setTimeout(() => sfx.coin(), 380);
  say(`${h.species.name}, ${h.kg.toFixed(2)} kg — sold at the dock for ${coins} coins.`);
}

function loseFish(reason) {
  state.hooked = null;
  state.bobber = null;
  state.mode = 'aim';
  if (reason === 'snap') sfx.snap();
  say(reason === 'snap'
    ? 'The line snaps! Ease off when the needle runs red.'
    : 'It shakes the hook and is gone. Cast again.');
}

function splash(x, y, n) {
  for (let i = 0; i < n; i++) {
    state.splashes.push({
      x, y, vx: rand(-55, 55), vy: rand(-130, -40), life: rand(0.3, 0.7), t: 0,
    });
  }
  state.ripples.push({ x, y, r: 4, t: 0 });
}

function buyUpgrade(index) {
  const up = UPGRADES[index];
  const level = state.levels[up.id];
  if (level >= up.prices.length) { say(`${up.name} is already the finest on the lake.`); sfx.denied(); return; }
  const price = up.prices[level];
  if (state.coins < price) { say(`Need ${price} coins for the ${up.name} — the creel pays for it soon.`); sfx.denied(); return; }
  state.coins -= price;
  state.levels[up.id]++;
  sfx.coin();
  say(`${up.name} upgraded to level ${state.levels[up.id]}.`);
}

function endDay() {
  state.mode = 'dusk';
  const totalKg = state.log.reduce((s, e) => s + e.kg, 0);
  if (state.coins > state.best) {
    state.best = state.coins;
    localStorage.setItem('moonlit-creel-best', String(state.best));
  }
  say(`Dusk. ${state.log.length} fish, ${totalKg.toFixed(1)} kg, ${state.coins} coins earned.`);
}

// --- simulation -------------------------------------------------------------
let holding = false;

function update(dt) {
  state.time += dt;
  for (const c of state.clouds) { c.x += c.v * dt; if (c.x > W + 90) c.x = -90; }
  for (const b of state.birds) { b.x += b.v * dt; if (b.x > W + 30) { b.x = -30; b.y = rand(50, 150); } }
  for (const f of state.fish) {
    f.x += f.dir * f.speed * dt;
    if (f.x < 300) f.dir = 1;
    if (f.x > W - 24) f.dir = -1;
  }
  state.ripples = state.ripples.filter((r) => (r.t += dt) < 1.6 && (r.r += dt * 34, true));
  state.splashes = state.splashes.filter((p) => {
    p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt;
    return p.t < p.life;
  });

  if (['title', 'log', 'shop', 'dusk'].includes(state.mode)) return;

  state.dayT += dt / DAY_SECONDS;
  if (state.dayT >= 1) { endDay(); return; }

  if (state.mode === 'charging') {
    state.power += state.powerDir * dt * 1.15;
    if (state.power >= 1) { state.power = 1; state.powerDir = -1; }
    if (state.power <= 0 && state.powerDir < 0) { state.power = 0; state.powerDir = 1; }
  }

  if (state.mode === 'flying' && state.bobber) {
    const b = state.bobber;
    b.t += dt / b.dur;
    const t = clamp(b.t, 0, 1);
    b.x = lerp(b.fromX, b.landX, t);
    b.y = lerp(b.fromY, b.landY, t) - Math.sin(t * Math.PI) * (90 + state.power * 70);
    if (b.t >= 1) {
      b.x = b.landX; b.y = b.landY; b.settled = true;
      state.mode = 'waiting';
      splash(b.x, b.y, 7);
      sfx.plip();
      scheduleBite();
      say('The bobber settles. Watch it…');
    }
  }

  if (state.mode === 'waiting') {
    if (state.nibbleAt && state.time >= state.nibbleAt) {
      state.nibbleAt = 0;
      state.ripples.push({ x: state.bobber.x, y: state.bobber.y, r: 3, t: 0 });
      sfx.nibble();
    }
    if (state.time >= state.biteAt) startBite();
  }

  if (state.mode === 'bite') {
    state.biteWindow -= dt;
    if (state.biteWindow <= 0) {
      state.mode = 'waiting';
      say('Too slow — it mouths the bait and drifts off. Still fishing…');
      scheduleBite();
    }
  }

  if (state.mode === 'reeling' && state.hooked) {
    const h = state.hooked;
    const rodSteady = 1 - state.levels.rod * 0.12;
    if (state.time >= h.surgeAt) {
      h.surge = rand(0.5, 1) * h.species.fight;
      h.surgeAt = state.time + rand(1.1, 2.4);
      splash(h.x, WATER_Y + 6, 6);
    }
    h.surge = Math.max(0, h.surge - dt * 0.55);
    // Holding reels in and raises tension; releasing eases tension but the
    // fish recovers a little ground. Surges spike tension on their own.
    if (holding) {
      h.tension += dt * (0.55 + h.surge * 0.5) * rodSteady;
      h.distance -= dt * (0.16 - h.species.fight * 0.045 + state.levels.rod * 0.02);
      h.stamina -= dt * 0.16;
      h.reelTick -= dt;
      if (h.reelTick <= 0) { h.reelTick = 0.14; sfx.reel(); }
    } else {
      h.tension -= dt * 0.85;
      h.distance += dt * 0.035 * h.species.fight;
      h.stamina -= dt * 0.035;
    }
    h.tension += h.surge * dt * 0.35 * rodSteady;
    h.tension = clamp(h.tension, 0, 1.15);
    h.distance = clamp(h.distance, 0, 1.05);
    h.x = lerp(310, W - 60, h.distance);
    h.y = WATER_Y + 30 + Math.sin(state.time * 3.1) * 10 + h.species.depth * 60;
    if (rnd() < dt * 6) state.ripples.push({ x: h.x, y: WATER_Y + 8, r: 3, t: 0 });
    if (h.tension >= 1.12) loseFish('snap');
    else if (h.distance >= 1.04 && h.stamina > 0.25) loseFish('escape');
    else if (h.distance <= 0.02 || h.stamina <= 0) landFish();
  }
}

// --- drawing ----------------------------------------------------------------
function mixColor(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(lerp(v, pb[i], t))).join(',')})`;
}

function skyColors() {
  const t = state.dayT;
  // dawn -> noon -> dusk in two blends
  if (t < 0.5) {
    const k = t / 0.5;
    return { top: mixColor('#3a4a7a', '#5fa8d3', k), mid: mixColor('#e8907a', '#a8d4ea', k), low: mixColor('#f7c873', '#dff2f7', k), sun: mixColor('#ffb36b', '#fff3b0', k) };
  }
  const k = (t - 0.5) / 0.5;
  return { top: mixColor('#5fa8d3', '#2c2a55', k), mid: mixColor('#a8d4ea', '#b85c7a', k), low: mixColor('#dff2f7', '#f2995c', k), sun: mixColor('#fff3b0', '#ff8a5c', k) };
}

function drawScene() {
  const sky = skyColors();
  const grad = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  grad.addColorStop(0, sky.top);
  grad.addColorStop(0.62, sky.mid);
  grad.addColorStop(1, sky.low);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, WATER_Y);

  // sun travels an arc; moon fades in near dusk
  const sunX = lerp(120, W - 140, state.dayT);
  const sunY = WATER_Y - 40 - Math.sin(state.dayT * Math.PI) * 210;
  ctx.fillStyle = sky.sun;
  ctx.beginPath(); ctx.arc(sunX, sunY, 30, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.25;
  ctx.beginPath(); ctx.arc(sunX, sunY, 48, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  if (state.dayT > 0.72) {
    ctx.globalAlpha = (state.dayT - 0.72) / 0.28;
    ctx.fillStyle = '#f4f1de';
    ctx.beginPath(); ctx.arc(W - 110, 66, 20, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = sky.top;
    ctx.beginPath(); ctx.arc(W - 100, 60, 17, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (const c of state.clouds) {
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 46 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x + 30 * c.s, c.y + 4, 34 * c.s, 11 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x - 32 * c.s, c.y + 5, 30 * c.s, 10 * c.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(30,40,60,0.8)';
  ctx.lineWidth = 2;
  for (const b of state.birds) {
    const flap = Math.sin(state.time * 7 + b.phase) * 5;
    ctx.beginPath();
    ctx.moveTo(b.x - 9, b.y + flap);
    ctx.quadraticCurveTo(b.x, b.y - 4, b.x + 1, b.y);
    ctx.quadraticCurveTo(b.x + 3, b.y - 4, b.x + 11, b.y + flap);
    ctx.stroke();
  }

  // far mountains, then pine shore
  ctx.fillStyle = mixColor('#5a6b9a', '#3a3560', state.dayT);
  ctx.beginPath();
  ctx.moveTo(0, WATER_Y);
  const peaks = [[0, 250], [130, 150], [250, 225], [390, 120], [520, 215], [660, 140], [790, 230], [900, 165], [960, 220]];
  for (const [x, y] of peaks) ctx.lineTo(x, y);
  ctx.lineTo(W, WATER_Y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const [x, y] of [[390, 120], [660, 140], [130, 150]]) {
    ctx.beginPath();
    ctx.moveTo(x - 18, y + 22); ctx.lineTo(x, y); ctx.lineTo(x + 18, y + 22);
    ctx.lineTo(x + 7, y + 15); ctx.lineTo(x, y + 21); ctx.lineTo(x - 8, y + 14);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = mixColor('#2e5d4b', '#1d2f3a', state.dayT);
  ctx.beginPath();
  ctx.moveTo(0, WATER_Y);
  ctx.quadraticCurveTo(240, WATER_Y - 58, 520, WATER_Y - 26);
  ctx.quadraticCurveTo(760, WATER_Y - 52, W, WATER_Y - 20);
  ctx.lineTo(W, WATER_Y);
  ctx.closePath(); ctx.fill();
  for (let i = 0; i < 42; i++) {
    const x = (i * 97) % W;
    const base = WATER_Y - 18 - ((i * 53) % 30);
    const hgt = 22 + ((i * 29) % 20);
    ctx.fillStyle = i % 3 ? '#24493a' : '#2e5d4b';
    ctx.beginPath();
    ctx.moveTo(x - 8, base); ctx.lineTo(x, base - hgt); ctx.lineTo(x + 8, base);
    ctx.closePath(); ctx.fill();
  }

  // water
  const wgrad = ctx.createLinearGradient(0, WATER_Y, 0, H);
  wgrad.addColorStop(0, mixColor('#7fb6c9', '#4a4a7a', state.dayT));
  wgrad.addColorStop(0.25, mixColor('#3f7f9e', '#2e3a66', state.dayT));
  wgrad.addColorStop(1, mixColor('#1d4258', '#141c38', state.dayT));
  ctx.fillStyle = wgrad;
  ctx.fillRect(0, WATER_Y, W, H - WATER_Y);
  // sun glitter path
  ctx.fillStyle = 'rgba(255,220,150,0.35)';
  for (let i = 0; i < 26; i++) {
    const y = WATER_Y + 8 + i * 8;
    const wob = Math.sin(state.time * 2 + i * 1.7) * (10 + i);
    ctx.fillRect(sunX - 26 - i * 1.4 + wob, y, 52 + i * 2.8, 2.4);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 12; i++) {
    const y = WATER_Y + 16 + i * 16;
    ctx.beginPath();
    for (let x = 280; x <= W; x += 24) {
      const yy = y + Math.sin(x * 0.03 + state.time * 1.6 + i) * 2.2;
      if (x === 280) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  // reeds at the near shore
  ctx.strokeStyle = '#2e5d4b';
  ctx.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    const x = 292 + i * 9 + Math.sin(i * 7) * 4;
    const sway = Math.sin(state.time * 1.3 + i) * 5;
    ctx.beginPath();
    ctx.moveTo(x, H);
    ctx.quadraticCurveTo(x + sway, H - 60, x + sway * 1.8, H - 104 - (i % 4) * 12);
    ctx.stroke();
  }
}

function drawFishShape(x, y, size, dir, species, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.globalAlpha = alpha;
  const wag = Math.sin(state.time * 6 + x * 0.05) * size * 0.14;
  ctx.fillStyle = species.color;
  ctx.beginPath(); // tail
  ctx.moveTo(-size * 0.85, 0);
  ctx.lineTo(-size * 1.3, -size * 0.42 + wag);
  ctx.lineTo(-size * 1.3, size * 0.42 + wag);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); // body
  ctx.ellipse(0, 0, size, size * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = species.belly;
  ctx.beginPath();
  ctx.ellipse(size * 0.08, size * 0.18, size * 0.78, size * 0.24, 0, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = species.color; // dorsal fin + stripes
  ctx.beginPath();
  ctx.moveTo(-size * 0.25, -size * 0.36);
  ctx.lineTo(size * 0.12, -size * 0.72);
  ctx.lineTo(size * 0.34, -size * 0.34);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = alpha * 0.35;
  ctx.fillStyle = '#10222e';
  for (const sx of [-0.45, -0.05, 0.35]) ctx.fillRect(size * sx, -size * 0.36, size * 0.13, size * 0.72);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#10222e';
  ctx.beginPath(); ctx.arc(size * 0.62, -size * 0.1, Math.max(1.6, size * 0.09), 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawDockAndAngler() {
  // near bank + dock planks
  ctx.fillStyle = '#33513f';
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, WATER_Y + 44);
  ctx.quadraticCurveTo(150, WATER_Y + 20, 300, WATER_Y + 66);
  ctx.lineTo(320, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7a5a3d';
  ctx.fillRect(96, WATER_Y + 34, 212, 12);
  ctx.fillStyle = '#64482f';
  for (let i = 0; i < 7; i++) ctx.fillRect(104 + i * 30, WATER_Y + 34, 4, 12);
  ctx.fillRect(130, WATER_Y + 46, 10, 54);
  ctx.fillRect(272, WATER_Y + 46, 10, 54);
  // creel basket + lantern
  ctx.fillStyle = '#a87f4f';
  ctx.beginPath();
  ctx.moveTo(118, WATER_Y + 34); ctx.lineTo(128, WATER_Y + 8); ctx.lineTo(158, WATER_Y + 8); ctx.lineTo(166, WATER_Y + 34);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#7a5a3d'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(143, WATER_Y + 8, 15, Math.PI, 0); ctx.stroke();
  const glow = 0.35 + state.dayT * 0.65;
  ctx.fillStyle = `rgba(255,196,96,${glow})`;
  ctx.beginPath(); ctx.arc(292, WATER_Y + 16, 9, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = glow * 0.3;
  ctx.beginPath(); ctx.arc(292, WATER_Y + 16, 26, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#3a2c1c'; ctx.lineWidth = 2;
  ctx.strokeRect(285, WATER_Y + 5, 14, 22);

  // angler: seated silhouette with a wide hat
  const ax = 196;
  const ay = WATER_Y + 34;
  ctx.fillStyle = '#274b63'; // coat
  ctx.beginPath();
  ctx.moveTo(ax - 17, ay); ctx.quadraticCurveTo(ax - 20, ay - 52, ax - 4, ay - 66);
  ctx.lineTo(ax + 14, ay - 62); ctx.quadraticCurveTo(ax + 20, ay - 30, ax + 17, ay);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8b98d'; // head
  ctx.beginPath(); ctx.arc(ax + 3, ay - 76, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c9a24d'; // hat
  ctx.beginPath(); ctx.ellipse(ax + 3, ay - 84, 21, 5, -0.06, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(ax + 3, ay - 88, 11, 7, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#3a4a5a'; // legs over the dock edge
  ctx.fillRect(ax + 8, ay - 8, 30, 9);
  ctx.fillRect(ax + 30, ay - 2, 8, 26);
  ctx.fillStyle = '#5a3d26'; // boot
  ctx.fillRect(ax + 28, ay + 22, 15, 6);

  // rod: angle follows aim / charge / fight
  const hand = { x: ax + 16, y: ay - 48 };
  let tip = rodTip();
  if (state.mode === 'aim' || state.mode === 'charging') {
    const lift = state.mode === 'charging' ? state.power * 46 : 10;
    tip = { x: 252, y: 196 - lift };
  } else if (state.mode === 'reeling' && state.hooked) {
    tip = { x: 246, y: 214 - state.hooked.tension * 34 };
  }
  state._tip = tip;
  ctx.strokeStyle = '#4a3520';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.quadraticCurveTo((hand.x + tip.x) / 2, Math.min(hand.y, tip.y) - 16, tip.x, tip.y);
  ctx.stroke();
  ctx.fillStyle = '#e8b98d';
  ctx.beginPath(); ctx.arc(hand.x, hand.y, 5.5, 0, Math.PI * 2); ctx.fill();
}

function panel(x, y, w, h, alpha = 0.82) {
  ctx.fillStyle = `rgba(13,26,38,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,160,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
}
function text(str, x, y, size = 16, color = '#f4ecd8', align = 'left', weight = 600) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align;
  ctx.fillText(str, x, y);
}

function drawPlay() {
  // ambient fish shadows under the surface
  for (const f of state.fish) {
    const y = WATER_Y + 24 + f.depth * (H - WATER_Y - 60) + Math.sin(state.time * 1.4 + f.phase) * 5;
    drawFishShape(f.x, y, f.size, f.dir, f.species, 0.34);
  }

  // aim guide
  if (state.mode === 'aim' || state.mode === 'charging') {
    const t = castTarget();
    ctx.strokeStyle = 'rgba(255,240,200,0.55)';
    ctx.setLineDash([5, 7]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y, 26, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // line + bobber / hooked fish
  const tip = state._tip || rodTip();
  let lineEnd = null;
  if (state.bobber && ['flying', 'waiting', 'bite'].includes(state.mode)) lineEnd = state.bobber;
  if (state.mode === 'reeling' && state.hooked) lineEnd = { x: state.hooked.x, y: WATER_Y + 10 };
  if (lineEnd) {
    ctx.strokeStyle = 'rgba(240,248,255,0.85)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    const sag = state.mode === 'reeling' ? 6 : 34;
    ctx.quadraticCurveTo((tip.x + lineEnd.x) / 2, Math.max(tip.y, lineEnd.y) + sag, lineEnd.x, lineEnd.y);
    ctx.stroke();
  }
  if (state.bobber && state.mode !== 'reeling') {
    const b = state.bobber;
    const bob = state.mode === 'waiting' ? Math.sin(state.time * 2.6) * 2.4 : 0;
    const dip = state.mode === 'bite' ? 7 : 0;
    ctx.fillStyle = '#d94f3d';
    ctx.beginPath(); ctx.arc(b.x, b.y + bob + dip, 6, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#f7f3e8';
    ctx.beginPath(); ctx.arc(b.x, b.y + bob + dip, 6, 0, Math.PI); ctx.fill();
    if (state.mode === 'bite') {
      text('!', b.x, b.y - 22, 34, '#ffd34d', 'center', 900);
    }
  }
  if (state.mode === 'reeling' && state.hooked) {
    const h = state.hooked;
    drawFishShape(h.x, h.y, 20 + h.kg * 3.2, -1, h.species, 0.92);
  }
  if (state.mode === 'caught' && state.caughtFish) {
    const c = state.caughtFish;
    drawFishShape(330, WATER_Y - 34 + Math.sin(state.time * 5) * 4, 30 + c.kg * 3.4, 1, c.species, 1);
  }

  for (const r of state.ripples) {
    ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - r.t / 1.6)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r, r.r * 0.32, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(240,250,255,0.9)';
  for (const p of state.splashes) ctx.fillRect(p.x, p.y, 2.6, 2.6);

  drawHud();
}

function drawHud() {
  panel(14, 12, 332, 64, 0.66);
  text(`🪙 ${state.coins}`, 28, 40, 21, '#ffd34d');
  text(`🐟 ${state.log.length} caught`, 128, 40, 17);
  const totalKg = state.log.reduce((s, e) => s + e.kg, 0);
  text(`${totalKg.toFixed(1)} kg`, 248, 40, 17, '#bcd6ee');
  // day progress: dawn -> dusk
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(28, 54, 300, 7);
  const dg = ctx.createLinearGradient(28, 0, 328, 0);
  dg.addColorStop(0, '#ffb36b'); dg.addColorStop(0.5, '#fff3b0'); dg.addColorStop(1, '#b85c7a');
  ctx.fillStyle = dg;
  ctx.fillRect(28, 54, 300 * clamp(state.dayT, 0, 1), 7);
  text(state.dayT < 0.33 ? 'morning' : state.dayT < 0.7 ? 'afternoon' : 'evening', 28, 74, 12, '#d8e4ee');

  panel(W - 252, 12, 238, 64, 0.66);
  text('B shop · L log · M mute · R restart', W - 238, 38, 14.5);
  text(`rod ${state.levels.rod} · line ${state.levels.line} · lure ${state.levels.lure}`, W - 238, 62, 14.5, '#bcd6ee');

  if (state.message && state.time - state.messageAt < 6) {
    panel(W / 2 - 330, H - 52, 660, 38, 0.72);
    text(state.message, W / 2, H - 27, 16.5, '#f7efdb', 'center');
  }

  if (state.mode === 'charging') {
    panel(W / 2 - 170, H - 104, 340, 34, 0.8);
    text('POWER', W / 2 - 152, H - 81, 14, '#ffd34d');
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(W / 2 - 92, H - 94, 238, 13);
    const pg = ctx.createLinearGradient(W / 2 - 92, 0, W / 2 + 146, 0);
    pg.addColorStop(0, '#7fc97f'); pg.addColorStop(0.7, '#ffd34d'); pg.addColorStop(1, '#d94f3d');
    ctx.fillStyle = pg;
    ctx.fillRect(W / 2 - 92, H - 94, 238 * state.power, 13);
  }

  if (state.mode === 'reeling' && state.hooked) {
    const h = state.hooked;
    const greenHalf = 0.17 + state.levels.line * 0.045;
    panel(W / 2 - 220, 88, 440, 74, 0.82);
    text(`${h.species.name} · ${h.kg.toFixed(2)} kg`, W / 2, 112, 17, '#f7efdb', 'center');
    const bx = W / 2 - 190;
    const bw = 380;
    ctx.fillStyle = '#8a3b32';
    ctx.fillRect(bx, 124, bw, 16);
    ctx.fillStyle = '#e8b13d';
    ctx.fillRect(bx + bw * (0.55 - greenHalf - 0.14), 124, bw * (greenHalf * 2 + 0.28), 16);
    ctx.fillStyle = '#58b368';
    ctx.fillRect(bx + bw * (0.55 - greenHalf), 124, bw * greenHalf * 2, 16);
    const nx = bx + bw * clamp(h.tension, 0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(nx - 2.5, 118, 5, 28);
    text('tension', bx, 156, 12.5, '#d8e4ee');
    text(`stamina ${Math.max(0, Math.round(h.stamina * 100))}%`, bx + bw, 156, 12.5, '#d8e4ee', 'right');
  }
}

function drawOverlays() {
  if (state.mode === 'title') {
    panel(W / 2 - 330, 74, 660, 330, 0.78);
    text('Moonlit Creel', W / 2, 148, 54, '#ffe9b8', 'center', 900);
    text('one quiet fishing day, dawn to dusk', W / 2, 182, 19, '#bcd6ee', 'center');
    const lines = [
      'Aim with the mouse. Hold click / Space to charge, release to cast.',
      'When the bobber plunges, click fast to set the hook.',
      'Then hold to reel, release to ease: keep tension in the green.',
      'Sell your catch, upgrade rod, line and lure at the shop (B),',
      'check the creel log (L) — and mind the sun.',
    ];
    lines.forEach((l, i) => text(l, W / 2, 226 + i * 27, 17, '#f4ecd8', 'center'));
    text(state.best ? `best day so far: ${state.best} coins` : 'twelve species share this lake — one is a legend', W / 2, 226 + lines.length * 27 + 8, 15, '#ffd34d', 'center');
    text('click or press Space to start fishing', W / 2, 392, 18, '#ffffff', 'center', 800);
  }
  if (state.mode === 'caught' && state.caughtFish) {
    const c = state.caughtFish;
    panel(W / 2 - 240, 96, 480, 128, 0.86);
    text(c.species.name, W / 2, 140, 30, '#ffe9b8', 'center', 900);
    text(`${c.kg.toFixed(2)} kg · +${c.coins} coins`, W / 2, 172, 20, '#ffd34d', 'center');
    text('click to cast again · B for the shop · L for the log', W / 2, 204, 15, '#bcd6ee', 'center');
  }
  if (state.mode === 'log') {
    panel(W / 2 - 300, 60, 600, 420, 0.9);
    text('Creel Log', W / 2, 104, 32, '#ffe9b8', 'center', 900);
    if (!state.log.length) text('Nothing yet — the lake is patient, and so are you.', W / 2, 160, 17, '#f4ecd8', 'center');
    const byName = new Map();
    for (const e of state.log) {
      const row = byName.get(e.name) || { n: 0, kg: 0, coins: 0, best: 0 };
      row.n++; row.kg += e.kg; row.coins += e.coins; row.best = Math.max(row.best, e.kg);
      byName.set(e.name, row);
    }
    let y = 146;
    for (const [name, row] of [...byName.entries()].sort((a, b) => b[1].coins - a[1].coins)) {
      text(name, W / 2 - 264, y, 17);
      text(`×${row.n}`, W / 2 - 30, y, 17, '#bcd6ee');
      text(`best ${row.best.toFixed(2)} kg`, W / 2 + 30, y, 17, '#bcd6ee');
      text(`${row.coins} coins`, W / 2 + 264, y, 17, '#ffd34d', 'right');
      y += 30;
    }
    const totalKg = state.log.reduce((s, e) => s + e.kg, 0);
    text(`total: ${state.log.length} fish · ${totalKg.toFixed(1)} kg · ${state.coins} coins in purse`, W / 2, 436, 17, '#f7efdb', 'center');
    text('L or Esc to return to the water', W / 2, 464, 14, '#bcd6ee', 'center');
  }
  if (state.mode === 'shop') {
    panel(W / 2 - 320, 70, 640, 380, 0.9);
    text('Dock Shop', W / 2, 116, 34, '#ffe9b8', 'center', 900);
    text(`purse: ${state.coins} coins`, W / 2, 146, 17, '#ffd34d', 'center');
    UPGRADES.forEach((up, i) => {
      const y = 196 + i * 76;
      const level = state.levels[up.id];
      panel(W / 2 - 280, y - 34, 560, 64, 0.55);
      text(`${i + 1}. ${up.name}`, W / 2 - 256, y - 6, 20);
      text(up.desc, W / 2 - 256, y + 18, 14.5, '#bcd6ee');
      text('●'.repeat(level) + '○'.repeat(3 - level), W / 2 + 120, y + 2, 17, '#ffd34d');
      text(level >= 3 ? 'finest' : `${up.prices[level]} coins`, W / 2 + 256, y + 2, 18, level >= 3 ? '#9fd49f' : '#ffd34d', 'right');
    });
    text('press 1, 2 or 3 to buy · B or Esc to return', W / 2, 428, 15, '#bcd6ee', 'center');
  }
  if (state.mode === 'dusk') {
    panel(W / 2 - 320, 84, 640, 340, 0.86);
    text('Dusk on the Lake', W / 2, 150, 42, '#ffe9b8', 'center', 900);
    const totalKg = state.log.reduce((s, e) => s + e.kg, 0);
    const bestFish = state.log.reduce((m, e) => (e.kg > (m?.kg || 0) ? e : m), null);
    text(`${state.log.length} fish · ${totalKg.toFixed(1)} kg · ${state.castCount} casts`, W / 2, 200, 20, '#f4ecd8', 'center');
    text(`${state.coins} coins earned today`, W / 2, 236, 24, '#ffd34d', 'center');
    if (bestFish) text(`finest catch: ${bestFish.name}, ${bestFish.kg.toFixed(2)} kg`, W / 2, 276, 18, '#bcd6ee', 'center');
    text(`best day: ${state.best} coins`, W / 2, 312, 17, '#bcd6ee', 'center');
    text('click or press R for a new dawn', W / 2, 372, 18, '#ffffff', 'center', 800);
  }
}

// --- input ------------------------------------------------------------------
function press() {
  ensureAudio();
  holding = true;
  if (state.mode === 'title') { resetDay(); return; }
  if (state.mode === 'dusk') { resetDay(); return; }
  if (state.mode === 'caught') { state.mode = 'aim'; state.caughtFish = null; return; }
  if (state.mode === 'aim') beginCharge();
  else if (state.mode === 'bite') setHook();
}
function release() {
  holding = false;
  if (state.mode === 'charging') releaseCast();
}
function toGameCoords(event) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / W, rect.height / H);
  const ox = (rect.width - W * scale) / 2;
  const oy = (rect.height - H * scale) / 2;
  state.mouse.x = clamp((event.clientX - rect.left - ox) / scale, 0, W);
  state.mouse.y = clamp((event.clientY - rect.top - oy) / scale, 0, H);
}
canvas.addEventListener('pointermove', toGameCoords);
canvas.addEventListener('pointerdown', (e) => { toGameCoords(e); press(); });
window.addEventListener('pointerup', release);
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const key = e.key.toLowerCase();
  if (key === ' ' || key === 'enter') { e.preventDefault(); press(); }
  else if (key === 'm') { state.muted = !state.muted; say(state.muted ? 'Sound off.' : 'Sound on.'); }
  else if (key === 'r') { resetDay(); }
  else if (key === 'l' && !['title', 'dusk'].includes(state.mode)) {
    if (state.mode === 'log') state.mode = state.prevMode;
    else { state.prevMode = state.mode === 'shop' ? state.prevMode : state.mode; state.mode = 'log'; }
  } else if (key === 'b' && !['title', 'dusk'].includes(state.mode)) {
    if (state.mode === 'shop') state.mode = state.prevMode;
    else { state.prevMode = state.mode === 'log' ? state.prevMode : state.mode; state.mode = 'shop'; }
  } else if (key === 'escape' && ['log', 'shop'].includes(state.mode)) {
    state.mode = state.prevMode;
  } else if (state.mode === 'shop' && ['1', '2', '3'].includes(key)) {
    buyUpgrade(Number(key) - 1);
  } else if (key === 'arrowleft') state.mouse.x = clamp(state.mouse.x - 36, 330, W - 26);
  else if (key === 'arrowright') state.mouse.x = clamp(state.mouse.x + 36, 330, W - 26);
  else if (key === 'arrowup') state.mouse.y = clamp(state.mouse.y - 24, WATER_Y + 14, H - 26);
  else if (key === 'arrowdown') state.mouse.y = clamp(state.mouse.y + 24, WATER_Y + 14, H - 26);
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ' || e.key === 'Enter') release();
});

// --- screenshot staging (?shot=title|cast|reel|log) -------------------------
function stageShot() {
  if (!SHOT) return;
  state.time = 12;
  if (SHOT === 'title') { state.mode = 'title'; state.dayT = 0.12; }
  if (SHOT === 'cast') {
    resetDay();
    state.dayT = 0.3;
    state.mode = 'waiting';
    state.bobber = { x: 742, y: WATER_Y + 64, landX: 742, landY: WATER_Y + 64, settled: true };
    state.ripples.push({ x: 742, y: WATER_Y + 64, r: 16, t: 0.4 }, { x: 742, y: WATER_Y + 64, r: 30, t: 0.9 });
    state.log = [{ name: 'Sunny Perch', kg: 0.8, coins: 11 }, { name: 'Copper Trout', kg: 1.9, coins: 49 }];
    state.coins = 60;
    say('The bobber settles. Watch it…');
  }
  if (SHOT === 'reel') {
    resetDay();
    state.dayT = 0.58;
    state.mode = 'reeling';
    state.hooked = {
      species: SPECIES[7], kg: 2.74, stamina: 0.62, distance: 0.55,
      tension: 0.57, surge: 0.4, surgeAt: 1e9, x: 654, y: WATER_Y + 66, reelTick: 0,
    };
    state.log = [{ name: 'Sunny Perch', kg: 0.8, coins: 11 }, { name: 'Mossback Carp', kg: 3.4, coins: 54 }];
    state.coins = 65;
    say('Hold to reel, release to ease — keep tension in the green.');
  }
  if (SHOT === 'log') {
    resetDay();
    state.dayT = 0.86;
    state.log = [
      { name: 'Sunny Perch', kg: 0.8, coins: 11 },
      { name: 'Copper Trout', kg: 1.9, coins: 49 },
      { name: 'Ember Koi', kg: 2.74, coins: 121 },
      { name: 'Mossback Carp', kg: 3.4, coins: 54 },
      { name: 'Aurora Salmon', kg: 4.1, coins: 238 },
      { name: 'Sunny Perch', kg: 0.62, coins: 9 },
    ];
    state.coins = 482;
    state.levels = { rod: 1, line: 1, lure: 1 };
    state.mode = 'log';
  }
}

// --- main loop ----------------------------------------------------------------
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();
spawnAmbient();
stageShot();

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!SHOT) update(dt);
  else { state.time += dt * 0.25; } // gentle idle motion for staged shots

  const scale = Math.min(canvas.width / W, canvas.height / H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0d1622';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  drawScene();
  drawDockAndAngler();
  drawPlay();
  drawOverlays();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
