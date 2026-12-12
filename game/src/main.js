// main.js — Lantern Atlas game state and loop. You are the cartographer:
// walk the shifting labyrinth by lantern light, ink the atlas as you go,
// find the brass key, map enough of each floor to unseal its exit, and
// descend nine floors while wardens hunt your flame. Every run is timed
// and step-counted; par time and par steps set your rank.
//
// Controls: WASD / arrows walk, click a tile to pathfind there (A*),
// Shift sprints (stamina), M / Tab opens the atlas map, P / Esc pauses,
// N mutes, R restarts the floor. ?shot=start|play|map|end&seed=N renders
// deterministic scenes for screenshots.

import { FLOORS, UPGRADES, NOTES } from './floors.js';
import { generateMaze, mulberry32, hashSeed } from './maze-gen.js';
import { findPath } from './pathfind.js';
import { makeWardens, updateWardens } from './wardens.js';
import { audioInit, audioToggleMute, sfx } from './audio.js';
import {
  TILE, VIEW, drawWorld, drawTopBar, drawHUD, drawAtlas,
  drawTitle, drawPause, drawUpgrade, drawClear, drawGameOver,
} from './render.js';

const canvas = document.getElementById('cv');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

function fitCanvas() {
  const scale = Math.min(innerWidth / 1280, innerHeight / 800);
  canvas.style.width = Math.floor(1280 * scale) + 'px';
  canvas.style.height = Math.floor(800 * scale) + 'px';
}
addEventListener('resize', fitCanvas);
fitCanvas();

function dailySeed() {
  const d = new Date();
  return hashSeed(`lantern-atlas-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
}

function loadBests() {
  try { return JSON.parse(localStorage.getItem('lantern-atlas-bests') || '{}'); }
  catch (e) { return {}; }
}
function loadUnlocked() {
  try {
    return Math.min(9, Math.max(1,
      parseInt(localStorage.getItem('lantern-atlas-unlocked') || '1', 10) || 1));
  } catch (e) { return 1; }
}

const G = {
  screen: 'title',
  floorIdx: 0,
  floor: FLOORS[0],
  maze: null,
  explored: null,
  visible: new Set(),
  wardens: [],
  player: { x: 1, y: 1, px: 1, py: 1, dirx: 1, diry: 0, invuln: 0,
            sprinting: false, moving: false },
  stats: null,
  run: null,
  floorRun: null,
  seed: params.has('seed') ? (parseInt(params.get('seed'), 10) >>> 0) : dailySeed(),
  seedLabel: '',
  logLines: [],
  noteIdx: 0, noteT: 0,
  pathPreview: [],
  walkPath: [],
  cam: { x: 0, y: 0 },
  shake: 0, flash: 0,
  particles: [], floaters: [],
  buttons: [],
  mouse: { x: -99, y: -99 },
  keys: new Set(),
  timeGlobal: 0,
  muted: false,
  upgradeChoices: [],
  lastClear: null,
  bests: loadBests(),
  unlockedFloor: loadUnlocked(),
  moveCooldown: 0,
  stepAnim: null,
  rng: mulberry32(1),
};

function freshStats() {
  return { hearts: 3, maxHearts: 3, lantern: 4.6, speed: 1, magnet: 0,
           ward: 0, oil: 100, oilRate: 1, stamina: 100, maxStamina: 100, ink: 0 };
}
function freshRun() {
  return { score: 0, combo: 0, comboT: 0, totalTime: 0, totalSteps: 0,
           relicsTotal: 0, coins: 0 };
}

G.log = function log(msg) {
  G.logLines.push(msg);
  if (G.logLines.length > 8) G.logLines.shift();
};

G.doorAt = function doorAt(x, y) {
  return G.maze.doors.find((d) => d.x === x && d.y === y) || null;
};

function passableForPlayer(x, y) {
  const d = G.doorAt(x, y);
  return !d || d.open || G.floorRun.hasKey;
}

function startFloor(idx, keepRun) {
  G.floorIdx = idx;
  G.floor = FLOORS[idx];
  if (!keepRun) { G.stats = freshStats(); G.run = freshRun(); }
  const floorSeed = (G.seed ^ Math.imul(idx + 1, 0x9E3779B1)) >>> 0;
  G.rng = mulberry32(floorSeed ^ 0x51ab);
  G.maze = generateMaze(G.floor, floorSeed);
  G.explored = new Uint8Array(G.maze.W * G.maze.H);
  G.visible = new Set();
  G.wardens = makeWardens(G.maze, G.rng);
  G.player.x = G.maze.start.x; G.player.y = G.maze.start.y;
  G.player.px = G.player.x; G.player.py = G.player.y;
  G.player.dirx = 1; G.player.diry = 0; G.player.invuln = 0;
  G.player.moving = false; G.player.sprinting = false;
  G.stats.oil = Math.max(G.stats.oil, 65);
  G.stats.stamina = G.stats.maxStamina;
  G.floorRun = { time: 0, steps: 0, hasKey: false, relics: 0, coins: 0,
                 mapPct: 0, exitOpen: false, announced: false, started: false };
  G.walkPath = []; G.pathPreview = []; G.stepAnim = null;
  G.particles = []; G.floaters = [];
  G.logLines = [];
  G.log(`Floor ${G.floor.n}: ${G.floor.name}.`);
  G.log(`Map ${G.floor.mapNeed}% + brass key to unseal the exit.`);
  updateVisibility();
  snapCamera();
}

function snapCamera() {
  G.cam.x = clampCam((G.player.px + 0.5) * TILE - VIEW.w / 2, G.maze.W * TILE - VIEW.w);
  G.cam.y = clampCam((G.player.py + 0.5) * TILE - VIEW.h / 2, G.maze.H * TILE - VIEW.h);
}
function clampCam(v, max) {
  if (max <= 0) return max / 2;
  return Math.max(0, Math.min(max, v));
}

function updateVisibility() {
  const { maze, player, stats } = G;
  const radius = stats.lantern * (0.55 + 0.45 * (stats.oil / 100));
  G.visible = new Set();
  const r = Math.ceil(radius);
  for (let y = player.y - r; y <= player.y + r; y++) {
    for (let x = player.x - r; x <= player.x + r; x++) {
      if (x < 0 || y < 0 || x >= maze.W || y >= maze.H) continue;
      const d = Math.hypot(x - player.x, y - player.y);
      if (d <= radius + 0.4) {
        const idx = y * maze.W + x;
        G.visible.add(idx);
        G.explored[idx] = 1;
      }
    }
  }
  if (stats.ink > 0) { // Indelible Ink: steps ink the neighbourhood too.
    for (let y = player.y - 1; y <= player.y + 1; y++) {
      for (let x = player.x - 1; x <= player.x + 1; x++) {
        if (x >= 0 && y >= 0 && x < maze.W && y < maze.H) {
          G.explored[y * maze.W + x] = 1;
        }
      }
    }
  }
  let mapped = 0;
  for (let i = 0; i < G.explored.length; i++) {
    if (G.explored[i] && maze.grid[i] === 0) mapped++;
  }
  G.floorRun.mapPct = Math.round(100 * mapped / maze.openCount);
  checkExitSeal();
}

function checkExitSeal() {
  const fr = G.floorRun;
  const was = fr.exitOpen;
  fr.exitOpen = fr.hasKey && fr.mapPct >= G.floor.mapNeed;
  if (fr.exitOpen && !was && !fr.announced) {
    fr.announced = true;
    sfx.unlock();
    G.log('✦ The exit gate unseals! Follow the compass.');
    addFloater(G.player.x, G.player.y, 'EXIT OPEN!', '#7dffb0');
    burst(G.maze.exit.x, G.maze.exit.y, '#7dffb0', 26);
  }
}

function addFloater(x, y, str, color) {
  G.floaters.push({ x, y, str, color, life: 1.4 });
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 14 + Math.random() * 46;
    G.particles.push({
      x, y, ox: 0, oy: 0,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 22,
      size: 1.6 + Math.random() * 2.6, color,
      life: 0.55 + Math.random() * 0.5, maxLife: 1,
    });
  }
}

function addScore(points, x, y, label) {
  G.run.combo = Math.min(9, G.run.combo + 1);
  G.run.comboT = 4;
  const total = points * G.run.combo;
  G.run.score += total;
  if (label) addFloater(x, y, `${label} +${total}`, '#ffe9a3');
  return total;
}

G.hurtPlayer = function hurtPlayer(cause) {
  if (G.player.invuln > 0 || G.screen !== 'play') return;
  G.stats.hearts -= 1;
  G.player.invuln = 1.6;
  G.shake = 1; G.flash = 1;
  G.run.combo = 0;
  sfx.hurt();
  G.log(cause === 'warden'
    ? 'A warden catches you! −1 heart.'
    : 'Spikes! −1 heart. Watch the floor.');
  addFloater(G.player.x, G.player.y, '−1 ♥', '#ff6b81');
  burst(G.player.x, G.player.y, '#ff6b81', 18);
  if (G.stats.hearts <= 0) {
    G.screen = 'over';
    sfx.gameOver();
  }
};

function tryStep(dx, dy) {
  const p = G.player;
  p.dirx = dx; p.diry = dy;
  const nx = p.x + dx, ny = p.y + dy;
  if (nx < 0 || ny < 0 || nx >= G.maze.W || ny >= G.maze.H) return false;
  if (G.maze.grid[ny * G.maze.W + nx] === 1) return false;
  const door = G.doorAt(nx, ny);
  if (door && !door.open) {
    if (G.floorRun.hasKey) {
      door.open = true;
      sfx.door();
      G.log('The brass key turns. Door open.');
      burst(nx, ny, '#ffd24d', 14);
    } else {
      sfx.denied();
      G.log('Locked. It wants the brass key.');
      G.shake = Math.max(G.shake, 0.35);
      return false;
    }
  }
  p.x = nx; p.y = ny;
  G.floorRun.steps += 1;
  G.run.totalSteps += 1;
  G.floorRun.started = true;
  const trap = G.maze.traps.find((t) => t.x === nx && t.y === ny);
  if (trap && trap.kind === 'flood') { sfx.splash(); G.moveCooldown += 0.14; }
  else sfx.step();
  onEnterTile(nx, ny);
  updateVisibility();
  return true;
}

function onEnterTile(x, y) {
  const { maze, floorRun: fr } = G;
  if (maze.key && !fr.hasKey && maze.key.x === x && maze.key.y === y) {
    fr.hasKey = true;
    sfx.key();
    G.log('🗝 Brass key found!');
    addScore(150, x, y, 'KEY');
    burst(x, y, '#ffd24d', 22);
    checkExitSeal();
  }
  collectAt(x, y);
  const trap = maze.traps.find((t) => t.x === x && t.y === y);
  if (trap && trap.kind === 'spikes' && trap.sprung <= 0) {
    trap.sprung = 2.4;
    sfx.spike();
    G.hurtPlayer('spikes');
  }
  if (maze.alcoves.some((a) => a.x === x && a.y === y)) {
    if (G.stats.oil < 100) G.stats.oil = Math.min(100, G.stats.oil + 6);
  }
  if (x === maze.exit.x && y === maze.exit.y) {
    if (fr.exitOpen) clearFloor();
    else {
      const missing = [];
      if (!fr.hasKey) missing.push('the brass key');
      if (fr.mapPct < G.floor.mapNeed) {
        missing.push(`${G.floor.mapNeed - fr.mapPct}% more map`);
      }
      G.log(`Sealed. Still needs ${missing.join(' and ')}.`);
      sfx.denied();
    }
  }
}

function collectAt(x, y) {
  const { maze, floorRun: fr } = G;
  const reach = G.stats.magnet;
  for (const coin of maze.coins) {
    if (!coin.got && Math.abs(coin.x - x) + Math.abs(coin.y - y) <= reach) {
      coin.got = true; fr.coins += 1; G.run.coins += 1;
      sfx.coin(G.run.combo);
      addScore(10, coin.x, coin.y, '¢');
      burst(coin.x, coin.y, '#ffd24d', 7);
    }
  }
  for (const relic of maze.relics) {
    if (!relic.got && Math.abs(relic.x - x) + Math.abs(relic.y - y) <= reach) {
      relic.got = true; fr.relics += 1; G.run.relicsTotal += 1;
      sfx.relic();
      G.log(`◆ Relic ${fr.relics}/${maze.relics.length} recovered.`);
      addScore(100, relic.x, relic.y, 'RELIC');
      burst(relic.x, relic.y, '#ff7dc4', 18);
    }
  }
  for (const oil of maze.oils) {
    if (!oil.got && oil.x === x && oil.y === y) {
      oil.got = true;
      G.stats.oil = Math.min(100, G.stats.oil + 45);
      sfx.oil();
      G.log('♨ Oil flask: lantern refilled.');
      addFloater(x, y, '+OIL', '#ffb84d');
      burst(x, y, '#ffb84d', 12);
    }
  }
}

function rankFor(fr) {
  let points = 0;
  if (fr.time <= G.floor.parTime) points += 2;
  else if (fr.time <= G.floor.parTime * 1.5) points += 1;
  if (fr.steps <= G.floor.parSteps) points += 2;
  else if (fr.steps <= G.floor.parSteps * 1.5) points += 1;
  if (fr.mapPct >= 85) points += 2;
  else if (fr.mapPct >= 65) points += 1;
  if (fr.relics === G.maze.relics.length) points += 2;
  else if (fr.relics >= G.maze.relics.length / 2) points += 1;
  return points >= 7 ? 'S' : points >= 5 ? 'A' : points >= 3 ? 'B' : 'C';
}

function clearFloor() {
  const fr = G.floorRun;
  G.lastClear = { time: fr.time, steps: fr.steps, mapPct: fr.mapPct,
                  relics: fr.relics, coins: fr.coins, rank: rankFor(fr) };
  addScore(500 + G.floor.n * 100, G.maze.exit.x, G.maze.exit.y, 'FLOOR CLEAR');
  sfx.clear();
  burst(G.maze.exit.x, G.maze.exit.y, '#ffe9a3', 40);
  const prevBest = G.bests[G.floor.n];
  if (!prevBest || fr.time < prevBest) {
    G.bests[G.floor.n] = Math.round(fr.time);
    try { localStorage.setItem('lantern-atlas-bests', JSON.stringify(G.bests)); }
    catch (e) { /* private mode: bests simply do not persist */ }
  }
  if (G.floor.n >= G.unlockedFloor && G.floor.n < 9) {
    G.unlockedFloor = G.floor.n + 1;
    try { localStorage.setItem('lantern-atlas-unlocked', String(G.unlockedFloor)); }
    catch (e) { /* ignore */ }
  }
  G.screen = G.floorIdx >= 8 ? 'victory' : 'clear';
}

function rollUpgrades() {
  const pool = [...UPGRADES];
  G.upgradeChoices = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    const j = (G.rng() * pool.length) | 0;
    G.upgradeChoices.push(pool.splice(j, 1)[0]);
  }
}

function chooseUpgrade(i) {
  const u = G.upgradeChoices[i];
  if (!u) return;
  u.apply(G.stats);
  sfx.upgrade();
  const next = G.floorIdx + 1;
  startFloor(next, true);
  G.log(`Gift taken: ${u.name}.`);
  G.screen = 'play';
}

// ---- Input -------------------------------------------------------------------

const KEY_DIRS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

addEventListener('keydown', (e) => {
  audioInit();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']
      .includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  G.keys.add(e.code);
  handleKey(e.code);
});
addEventListener('keyup', (e) => G.keys.delete(e.code));

function handleKey(code) {
  if (code === 'KeyN') { G.muted = audioToggleMute(); return; }
  if (G.screen === 'title') {
    if (code === 'Enter' || code === 'Space') beginDescent(0);
    if (code === 'KeyD') { G.seed = dailySeed(); refreshSeedLabel(); startFloor(0, false); }
    if (code === 'KeyR') {
      G.seed = (Math.random() * 0xFFFFFFFF) >>> 0;
      refreshSeedLabel(); startFloor(0, false);
    }
    return;
  }
  if (G.screen === 'play') {
    if (code === 'KeyM' || code === 'Tab') { G.screen = 'map'; sfx.click(); }
    else if (code === 'KeyP' || code === 'Escape') G.screen = 'pause';
    else if (code === 'KeyR') { startFloor(G.floorIdx, true); G.log('Floor restarted.'); }
    return;
  }
  if (G.screen === 'map') {
    if (code === 'KeyM' || code === 'Tab' || code === 'Escape' || code === 'Enter') {
      G.screen = 'play';
    }
    return;
  }
  if (G.screen === 'pause') {
    if (code === 'KeyP' || code === 'Escape' || code === 'Enter') G.screen = 'play';
    return;
  }
  if (G.screen === 'clear') {
    if (code === 'Enter' || code === 'Space') { rollUpgrades(); G.screen = 'upgrade'; }
    return;
  }
  if (G.screen === 'upgrade') {
    if (code === 'Digit1') chooseUpgrade(0);
    if (code === 'Digit2') chooseUpgrade(1);
    if (code === 'Digit3') chooseUpgrade(2);
    return;
  }
  if (G.screen === 'over') {
    if (code === 'Enter' || code === 'KeyR') {
      G.stats.hearts = G.stats.maxHearts;
      startFloor(G.floorIdx, true);
      G.screen = 'play';
    }
    return;
  }
  if (G.screen === 'victory') {
    if (code === 'Enter') beginDescent(0);
  }
}

function beginDescent(idx) {
  startFloor(idx, false);
  G.screen = 'play';
  sfx.click();
}

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (1280 / rect.width),
    y: (e.clientY - rect.top) * (800 / rect.height),
  };
}
canvas.addEventListener('mousemove', (e) => { G.mouse = canvasPos(e); });
canvas.addEventListener('click', (e) => {
  audioInit();
  const pos = canvasPos(e);
  G.mouse = pos;
  for (const b of G.buttons) {
    if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) {
      handleAction(b.action);
      return;
    }
  }
  if (G.screen === 'play') clickToWalk(pos);
  else if (G.screen === 'map') G.screen = 'play';
});

function handleAction(action) {
  sfx.click();
  if (action === 'start') beginDescent(0);
  else if (action.startsWith('floor:')) beginDescent(parseInt(action.slice(6), 10));
  else if (action === 'resume') G.screen = 'play';
  else if (action === 'title') { startFloor(0, false); G.screen = 'title'; }
  else if (action === 'restart') {
    G.stats.hearts = G.stats.maxHearts;
    startFloor(G.floorIdx, true);
    G.screen = 'play';
  } else if (action === 'toUpgrade') { rollUpgrades(); G.screen = 'upgrade'; }
  else if (action.startsWith('upgrade:')) chooseUpgrade(parseInt(action.slice(8), 10));
}

function clickToWalk(pos) {
  const tx = Math.floor((pos.x - VIEW.x + G.cam.x) / TILE);
  const ty = Math.floor((pos.y - VIEW.y + G.cam.y) / TILE);
  if (tx < 0 || ty < 0 || tx >= G.maze.W || ty >= G.maze.H) return;
  if (pos.x < VIEW.x || pos.x > VIEW.x + VIEW.w ||
      pos.y < VIEW.y || pos.y > VIEW.y + VIEW.h) return;
  if (G.maze.grid[ty * G.maze.W + tx] === 1) {
    G.log('That is solid wall, cartographer.');
    sfx.denied();
    return;
  }
  const path = findPath(G.maze, G.player.x, G.player.y, tx, ty, passableForPlayer);
  if (!path || !path.length) {
    G.log('No path there — a locked door may bar the way.');
    sfx.denied();
    return;
  }
  G.walkPath = path;
  G.pathPreview = path;
  G.log(`Path inked: ${path.length} steps.`);
}

// ---- Update --------------------------------------------------------------------

function update(dt) {
  G.timeGlobal += dt;
  G.shake = Math.max(0, G.shake - dt * 2.4);
  G.flash = Math.max(0, G.flash - dt * 2);
  G.noteT += dt;
  if (G.noteT > 9) { G.noteT = 0; G.noteIdx = (G.noteIdx + 1) % NOTES.length; }
  for (const pt of G.particles) {
    pt.life -= dt;
    pt.ox += pt.vx * dt; pt.oy += pt.vy * dt;
    pt.vy += 130 * dt;
  }
  G.particles = G.particles.filter((p) => p.life > 0);
  for (const f of G.floaters) f.life -= dt;
  G.floaters = G.floaters.filter((f) => f.life > 0);
  if (G.screen !== 'play' && G.screen !== 'map') return;

  const fr = G.floorRun;
  if (fr.started || G.screen === 'play') {
    fr.time += dt;
    G.run.totalTime += dt;
  }
  if (G.run.comboT > 0) {
    G.run.comboT -= dt;
    if (G.run.comboT <= 0) G.run.combo = 0;
  }
  G.player.invuln = Math.max(0, G.player.invuln - dt);
  for (const t of G.maze.traps) t.sprung = Math.max(0, t.sprung - dt);
  // Lantern oil: a slow, honest drain; darkness shrinks the light.
  G.stats.oil = Math.max(0, G.stats.oil - dt * 0.55 * G.stats.oilRate);
  if (G.stats.oil <= 0 && !fr.oilWarned) {
    fr.oilWarned = true;
    G.log('🕯 The lantern gutters — find oil!');
  }
  if (G.screen === 'map') return; // clock runs, feet do not

  updateMovement(dt);
  updateWardens(G, dt);
  // Smooth sprite + camera follow.
  const p = G.player;
  p.px += (p.x - p.px) * Math.min(1, dt * 14);
  p.py += (p.y - p.py) * Math.min(1, dt * 14);
  const targetX = clampCam((p.px + 0.5) * TILE - VIEW.w / 2, G.maze.W * TILE - VIEW.w);
  const targetY = clampCam((p.py + 0.5) * TILE - VIEW.h / 2, G.maze.H * TILE - VIEW.h);
  G.cam.x += (targetX - G.cam.x) * Math.min(1, dt * 6);
  G.cam.y += (targetY - G.cam.y) * Math.min(1, dt * 6);
}

function updateMovement(dt) {
  const p = G.player;
  G.moveCooldown -= dt;
  const wantSprint = G.keys.has('ShiftLeft') || G.keys.has('ShiftRight');
  p.sprinting = wantSprint && G.stats.stamina > 1;
  if (p.sprinting && p.moving) {
    G.stats.stamina = Math.max(0, G.stats.stamina - dt * 26);
  } else {
    G.stats.stamina = Math.min(G.stats.maxStamina, G.stats.stamina + dt * 17);
  }
  if (G.moveCooldown > 0) { p.moving = true; return; }
  let dir = null;
  for (const code of G.keys) if (KEY_DIRS[code]) dir = KEY_DIRS[code];
  if (dir) {
    G.walkPath = []; G.pathPreview = [];
    if (tryStep(dir[0], dir[1])) {
      p.moving = true;
      G.moveCooldown = stepInterval();
    } else {
      p.moving = false;
      G.moveCooldown = 0.09;
    }
    return;
  }
  if (G.walkPath.length) {
    const next = G.walkPath[0];
    const dx = Math.sign(next.x - p.x), dy = Math.sign(next.y - p.y);
    if (tryStep(dx, dy)) {
      G.walkPath.shift();
      G.pathPreview = G.walkPath;
      p.moving = true;
      G.moveCooldown = stepInterval();
    } else {
      G.walkPath = []; G.pathPreview = [];
      p.moving = false;
    }
    return;
  }
  p.moving = false;
}

function stepInterval() {
  const base = 0.155 / G.stats.speed;
  return G.player.sprinting ? base * 0.58 : base;
}

// ---- Draw ----------------------------------------------------------------------

function draw() {
  G.buttons = [];
  ctx.fillStyle = '#07090f';
  ctx.fillRect(0, 0, 1280, 800);
  switch (G.screen) {
    case 'title': drawTitle(ctx, G); break;
    case 'play':
      drawWorld(ctx, G); drawTopBar(ctx, G); drawHUD(ctx, G);
      break;
    case 'map':
      drawWorld(ctx, G); drawTopBar(ctx, G); drawHUD(ctx, G);
      drawAtlas(ctx, G);
      break;
    case 'pause': drawPause(ctx, G); break;
    case 'upgrade': drawUpgrade(ctx, G); break;
    case 'clear': drawClear(ctx, G, false); break;
    case 'victory': drawClear(ctx, G, true); break;
    case 'over': drawGameOver(ctx, G); break;
    default:
      drawWorld(ctx, G); drawTopBar(ctx, G); drawHUD(ctx, G);
  }
}

// ---- Deterministic screenshot scenes -------------------------------------------
// ?shot=start|play|map|end&seed=N builds a fixed, dense mid-run state:
// the cartographer deep in floor 3, map partly inked, key in hand, a warden
// hunting — so screenshots show the real game at its busiest.

function setupShotScene(kind) {
  G.seedLabel = String(G.seed);
  startFloor(kind === 'start' ? 0 : 2, false);
  if (kind === 'start') { G.screen = 'title'; return; }
  const maze = G.maze;
  // Walk a real A* route toward the key, then onward, inking the map.
  G.screen = 'play';
  const walkTo = (tx, ty, maxSteps) => {
    const path = findPath(maze, G.player.x, G.player.y, tx, ty, () => true);
    if (!path) return;
    for (const step of path.slice(0, maxSteps)) {
      G.player.x = step.x; G.player.y = step.y;
      G.floorRun.steps += 1; G.run.totalSteps += 1;
      collectAt(step.x, step.y);
      updateVisibility();
    }
  };
  if (maze.key) walkTo(maze.key.x, maze.key.y, 400);
  G.floorRun.hasKey = true;
  // Detour to the two nearest relics so the atlas is inked across the floor,
  // then head for the exit but stop short of it: the gate, its beacon and
  // the dotted path to it should all be in frame, not underfoot.
  const relicsByDist = maze.relics
    .map((r) => ({ r, d: Math.hypot(r.x - G.player.x, r.y - G.player.y) }))
    .sort((a, b) => a.d - b.d);
  for (const { r } of relicsByDist.slice(0, 3)) walkTo(r.x, r.y, 400);
  const oil = maze.oils.find((o) => !o.got);
  if (oil) walkTo(oil.x, oil.y, 400);
  const toExit = findPath(maze, G.player.x, G.player.y, maze.exit.x, maze.exit.y,
    () => true);
  if (toExit && toExit.length > 18) {
    walkTo(maze.exit.x, maze.exit.y, toExit.length - 15);
  }
  // Open a door on the way for the screenshot, if one is near.
  for (const d of maze.doors) {
    if (G.explored[d.y * maze.W + d.x]) { d.open = true; break; }
  }
  G.player.px = G.player.x; G.player.py = G.player.y;
  G.player.dirx = 1; G.player.diry = 0;
  G.floorRun.time = 97; G.run.totalTime = 412;
  G.floorRun.started = true;
  G.stats.lantern = 5.6; // as if a Wider Lantern gift was taken on floor 2
  G.stats.oil = 82; G.stats.stamina = 64; G.stats.hearts = 2;
  G.run.score = 2840; G.run.combo = 4; G.run.comboT = 4;
  G.log('🗝 Brass key found!');
  G.log('◆ Relic recovered from a dead end.');
  G.log('A warden has seen your lantern!');
  checkExitSeal();
  // Park a warden on the path ahead, hunting, for the cover shot; keep one
  // clean floater instead of the pile the simulated walk collected.
  const ahead = findPath(maze, G.player.x, G.player.y, maze.exit.x, maze.exit.y,
    passableForPlayer);
  if (G.wardens.length && ahead && ahead.length > 5) {
    const w = G.wardens[0];
    const cell = ahead[4];
    w.x = cell.x; w.y = cell.y; w.px = w.x; w.py = w.y;
    w.state = 'hunt'; w.alert = 1; w.facing = -1;
  }
  G.pathPreview = ahead ? ahead.slice(0, 18) : [];
  G.floaters = [];
  G.particles = [];
  addFloater(G.player.x, G.player.y,
    `EXIT OPEN — ${ahead ? ahead.length : '?'} steps!`, '#7dffb0');
  updateVisibility();
  snapCamera();
  if (kind === 'map') G.screen = 'map';
  if (kind === 'end') {
    G.lastClear = { time: 132, steps: 288, mapPct: G.floorRun.mapPct,
                    relics: G.floorRun.relics, coins: G.floorRun.coins, rank: 'A' };
    G.screen = 'clear';
  }
}

function refreshSeedLabel() {
  G.seedLabel = params.has('seed') ? String(G.seed)
    : (G.seed === dailySeed() ? 'daily ' + G.seed : String(G.seed));
}

refreshSeedLabel();
if (SHOT) {
  setupShotScene(SHOT);
  G.timeGlobal = 3.7; // fixed animation phase: identical renders
  draw();
  window.__shotReady = true;
} else {
  startFloor(0, false);
  G.screen = 'title';
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Small handle for automated play tests (read-only state snapshot).
window.__lanternAtlas = {
  state: () => ({
    screen: G.screen, floor: G.floor.n,
    x: G.player.x, y: G.player.y,
    steps: G.floorRun.steps, time: G.floorRun.time,
    mapPct: G.floorRun.mapPct, hasKey: G.floorRun.hasKey,
    exitOpen: G.floorRun.exitOpen, hearts: G.stats.hearts,
    score: G.run.score,
    exitX: G.maze.exit.x, exitY: G.maze.exit.y,
    exitDist: Math.round(Math.hypot(G.maze.exit.x - G.player.x,
      G.maze.exit.y - G.player.y)),
  }),
  start: () => beginDescent(0),
};
