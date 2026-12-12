// wardens.js — the pale keepers of each floor. A warden patrols between
// random waypoints; if the cartographer steps into its sight (or carries a
// bright lantern close by) it hunts along an A* path. A catch costs a heart
// and banishes the warden to its spawn. Safe alcoves break the hunt.

import { findPath, lineOfSight } from './pathfind.js';
import { sfx } from './audio.js';

export function makeWardens(maze, rng) {
  return maze.wardenSpawns.map((s, i) => ({
    x: s.x, y: s.y, px: s.x, py: s.y, spawn: { ...s },
    state: 'patrol', path: [], stepT: 0, repathT: rng() * 0.4,
    speed: 2.05 + i * 0.12, phase: rng() * Math.PI * 2,
    alert: 0, facing: 1, rng,
  }));
}

export function updateWardens(G, dt) {
  const { maze, player, stats } = G;
  for (const w of G.wardens) {
    w.repathT -= dt;
    const dx = player.x - w.x, dy = player.y - w.y;
    const dist = Math.hypot(dx, dy);
    const sightRange = (6.2 - stats.ward * 1.4) * (player.sprinting ? 1.25 : 1);
    const inAlcove = maze.alcoves.some((a) => a.x === player.x && a.y === player.y);
    const sees = !inAlcove && dist <= sightRange &&
      lineOfSight(maze, w.x, w.y, player.x, player.y);
    if (sees && w.state !== 'hunt') {
      w.state = 'hunt'; w.alert = 1;
      sfx.wardenSpot();
      G.log('A warden has seen your lantern!');
      w.repathT = 0;
    }
    if (w.state === 'hunt' && (inAlcove || dist > sightRange + 4.5)) {
      w.state = 'patrol'; w.path = []; w.alert = 0;
      G.log('The warden loses your light…');
    }
    w.alert = Math.max(0, w.alert - dt * 0.5);
    if (w.repathT <= 0) {
      w.repathT = w.state === 'hunt' ? 0.45 : 1.2;
      const target = w.state === 'hunt'
        ? { x: player.x, y: player.y }
        : randomWaypoint(G, w);
      const path = findPath(maze, w.x, w.y, target.x, target.y,
        (x, y) => !G.doorAt(x, y) || G.doorAt(x, y).open);
      if (path) w.path = path;
    }
    // Smooth tile-to-tile movement.
    const speed = w.speed * (w.state === 'hunt' ? 1.32 - stats.ward * 0.1 : 0.72);
    w.stepT += dt * speed;
    while (w.stepT >= 1 && w.path.length) {
      w.stepT -= 1;
      const next = w.path.shift();
      if (next.x !== w.x) w.facing = next.x > w.x ? 1 : -1;
      w.x = next.x; w.y = next.y;
    }
    if (!w.path.length) w.stepT = Math.min(w.stepT, 0.99);
    const head = w.path[0] || w;
    const t = w.path.length ? w.stepT : 0;
    w.px = w.x + (head.x - w.x) * t;
    w.py = w.y + (head.y - w.y) * t;
    // Catch!
    if (w.x === player.x && w.y === player.y && player.invuln <= 0 && !inAlcove) {
      G.hurtPlayer('warden');
      w.x = w.spawn.x; w.y = w.spawn.y; w.px = w.x; w.py = w.y;
      w.path = []; w.state = 'patrol'; w.alert = 0;
    }
  }
}

function randomWaypoint(G, w) {
  const { maze } = G;
  for (let tries = 0; tries < 24; tries++) {
    const x = 1 + ((w.rng() * (maze.W - 2)) | 0);
    const y = 1 + ((w.rng() * (maze.H - 2)) | 0);
    if (maze.grid[y * maze.W + x] === 0 &&
        Math.hypot(x - w.x, y - w.y) > 5) return { x, y };
  }
  return { x: w.spawn.x, y: w.spawn.y };
}
