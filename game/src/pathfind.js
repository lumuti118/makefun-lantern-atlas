// pathfind.js — A* over the tile grid, used by click-to-walk for the player
// and by wardens when they hunt. Locked doors count as walls unless the
// caller says the walker holds the brass key.

export function findPath(maze, sx, sy, tx, ty, passable) {
  const { grid, W, H } = maze;
  if (sx === tx && sy === ty) return [];
  const open = new MinHeap();
  const came = new Map();
  const gScore = new Map();
  const startKey = sy * W + sx;
  gScore.set(startKey, 0);
  open.push(startKey, heuristic(sx, sy, tx, ty));
  const closed = new Set();
  while (open.size) {
    const cur = open.pop();
    if (closed.has(cur)) continue;
    closed.add(cur);
    const cx = cur % W, cy = (cur / W) | 0;
    if (cx === tx && cy === ty) return rebuild(came, cur, W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (grid[ny * W + nx] === 1) continue;
      if (passable && !passable(nx, ny)) continue;
      const nk = ny * W + nx;
      const g = gScore.get(cur) + 1;
      if (g < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, g);
        came.set(nk, cur);
        open.push(nk, g + heuristic(nx, ny, tx, ty));
      }
    }
  }
  return null;
}

function heuristic(x, y, tx, ty) {
  return Math.abs(x - tx) + Math.abs(y - ty);
}

function rebuild(came, end, W) {
  const path = [];
  let cur = end;
  while (came.has(cur)) {
    path.push({ x: cur % W, y: (cur / W) | 0 });
    cur = came.get(cur);
  }
  path.reverse();
  return path;
}

class MinHeap {
  constructor() { this.keys = []; this.prio = []; }
  get size() { return this.keys.length; }
  push(key, p) {
    this.keys.push(key); this.prio.push(p);
    let i = this.keys.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.prio[parent] <= this.prio[i]) break;
      this.swap(i, parent); i = parent;
    }
  }
  pop() {
    const top = this.keys[0];
    const lastKey = this.keys.pop(), lastPrio = this.prio.pop();
    if (this.keys.length) {
      this.keys[0] = lastKey; this.prio[0] = lastPrio;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.keys.length && this.prio[l] < this.prio[m]) m = l;
        if (r < this.keys.length && this.prio[r] < this.prio[m]) m = r;
        if (m === i) break;
        this.swap(i, m); i = m;
      }
    }
    return top;
  }
  swap(a, b) {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.prio[a], this.prio[b]] = [this.prio[b], this.prio[a]];
  }
}

// Straight-ish line of sight between tile centres (sampled), for warden senses.
export function lineOfSight(maze, x0, y0, x1, y1) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
  for (let i = 1; i < steps; i++) {
    const x = Math.round(x0 + (x1 - x0) * (i / steps));
    const y = Math.round(y0 + (y1 - y0) * (i / steps));
    if (maze.grid[y * maze.W + x] === 1) return false;
  }
  return true;
}
