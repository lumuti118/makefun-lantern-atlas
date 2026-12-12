// maze-gen.js — seeded procedural labyrinth generation.
// Recursive backtracker carves a perfect maze over a cell lattice, then a
// braiding pass knocks out extra walls to create loops (so wardens can be
// dodged and click-to-pathfind has interesting choices). Items, doors,
// traps and warden spawns are placed by BFS distance from the entrance so
// the brass key is always a real detour and the exit is the far corner.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Tile grid: 1 = wall, 0 = open. Dimensions are (2*cols+1) x (2*rows+1).
export function generateMaze(floor, seed) {
  const rng = mulberry32(seed);
  const W = floor.cols * 2 + 1;
  const H = floor.rows * 2 + 1;
  const grid = new Uint8Array(W * H).fill(1);
  const at = (x, y) => y * W + x;
  const seen = new Uint8Array(floor.cols * floor.rows);
  const stack = [[0, 0]];
  seen[0] = 1;
  grid[at(1, 1)] = 0;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const options = [];
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= floor.cols || ny >= floor.rows) continue;
      if (!seen[ny * floor.cols + nx]) options.push([nx, ny, dx, dy]);
    }
    if (!options.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = options[(rng() * options.length) | 0];
    seen[ny * floor.cols + nx] = 1;
    grid[at(1 + cx * 2 + dx, 1 + cy * 2 + dy)] = 0; // wall between cells
    grid[at(1 + nx * 2, 1 + ny * 2)] = 0;           // the new cell
    stack.push([nx, ny]);
  }
  // Braiding: open a fraction of remaining interior walls to make loops.
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[at(x, y)] !== 1) continue;
      const horiz = grid[at(x - 1, y)] === 0 && grid[at(x + 1, y)] === 0;
      const vert = grid[at(x, y - 1)] === 0 && grid[at(x, y + 1)] === 0;
      if ((horiz || vert) && rng() < floor.braid) grid[at(x, y)] = 0;
    }
  }
  const start = { x: 1, y: 1 };
  const dist = bfsDistances(grid, W, H, start.x, start.y);
  // Exit: the reachable tile farthest (by walking) from the entrance.
  let exit = { x: W - 2, y: H - 2 }, best = -1;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const d = dist[at(x, y)];
    if (d > best) { best = d; exit = { x, y }; }
  }
  const open = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (grid[at(x, y)] === 0) open.push({ x, y, d: dist[at(x, y)] });
  }
  const taken = new Set([start.x + ',' + start.y, exit.x + ',' + exit.y]);
  const pick = (minD, maxD) => {
    const pool = open.filter((c) => c.d >= minD && c.d <= maxD &&
      !taken.has(c.x + ',' + c.y));
    if (!pool.length) return null;
    const c = pool[(rng() * pool.length) | 0];
    taken.add(c.x + ',' + c.y);
    return { x: c.x, y: c.y };
  };
  const maxD = best;
  // Brass key: a genuine detour — far, but not past the exit's doorstep.
  const key = pick(maxD * 0.45, maxD * 0.8) || pick(6, maxD);
  const doors = [];
  for (let i = 0; i < floor.doors; i++) {
    const d = pick(maxD * 0.3, maxD * 0.95);
    if (d) doors.push({ ...d, open: false });
  }
  const relics = [], coins = [], oils = [], traps = [], alcoves = [];
  for (let i = 0; i < floor.relics; i++) { const p = pick(5, maxD); if (p) relics.push({ ...p, got: false }); }
  for (let i = 0; i < floor.coins; i++) { const p = pick(3, maxD); if (p) coins.push({ ...p, got: false }); }
  for (let i = 0; i < floor.oil; i++) { const p = pick(6, maxD); if (p) oils.push({ ...p, got: false }); }
  for (let i = 0; i < floor.traps; i++) {
    const p = pick(7, maxD);
    if (p) traps.push({ ...p, kind: rng() < 0.55 ? 'spikes' : 'flood', sprung: 0 });
  }
  for (let i = 0; i < 3; i++) { const p = pick(8, maxD); if (p) alcoves.push(p); }
  const wardenSpawns = [];
  for (let i = 0; i < floor.wardens; i++) {
    const p = pick(maxD * 0.35, maxD);
    if (p) wardenSpawns.push(p);
  }
  return { grid, W, H, start, exit, key, doors, relics, coins, oils,
           traps, alcoves, wardenSpawns, openCount: open.length, rng };
}

export function bfsDistances(grid, W, H, sx, sy, blocked) {
  const dist = new Int32Array(W * H).fill(-1);
  const queue = [sy * W + sx];
  dist[sy * W + sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % W, cy = (cur / W) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (dist[ni] !== -1 || grid[ni] === 1) continue;
      if (blocked && blocked.has(nx + ',' + ny)) continue;
      dist[ni] = dist[cur] + 1;
      queue.push(ni);
    }
  }
  return dist;
}
