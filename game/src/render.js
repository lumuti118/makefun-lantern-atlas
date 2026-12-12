// render.js — all drawing: the lantern-lit maze, fog of war, the dense
// cartographer's HUD (timer, steps, map %, objectives, minimap, log), the
// full-screen atlas map, and every screen (title, pause, upgrade, clear,
// game over, victory). Pure canvas, no images: every sprite is vector ink.

import { FLOORS, NOTES } from './floors.js';

export const TILE = 34;
export const VIEW = { x: 18, y: 92, w: 838, h: 690 };
export const HUDX = 872;

export function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return String((s / 60) | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function text(c, str, x, y, size, color, align = 'left', font = 'Georgia,serif', weight = '') {
  c.fillStyle = color;
  c.font = `${weight} ${size}px ${font}`.trim();
  c.textAlign = align; c.textBaseline = 'alphabetic';
  c.fillText(str, x, y);
}

function bar(c, x, y, w, h, frac, fill, back = 'rgba(255,255,255,.12)') {
  c.fillStyle = back; rr(c, x, y, w, h, h / 2); c.fill();
  if (frac > 0) {
    c.fillStyle = fill;
    rr(c, x, y, Math.max(h, w * Math.min(1, frac)), h, h / 2); c.fill();
  }
}

// Deterministic per-tile hash so stonework texture is stable frame to frame.
function tileHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 974634) | 0;
  h = Math.imul(h ^ (h >> 13), 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

export function drawWorld(c, G) {
  const { maze, floor } = G;
  const pal = floor.pal;
  c.save();
  c.beginPath(); c.rect(VIEW.x, VIEW.y, VIEW.w, VIEW.h); c.clip();
  c.fillStyle = pal.bg; c.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  const shakeX = G.shake > 0 ? (Math.random() - 0.5) * G.shake * 10 : 0;
  const shakeY = G.shake > 0 ? (Math.random() - 0.5) * G.shake * 10 : 0;
  const camX = G.cam.x + shakeX, camY = G.cam.y + shakeY;
  const x0 = Math.max(0, Math.floor(camX / TILE));
  const y0 = Math.max(0, Math.floor(camY / TILE));
  const x1 = Math.min(maze.W - 1, Math.ceil((camX + VIEW.w) / TILE));
  const y1 = Math.min(maze.H - 1, Math.ceil((camY + VIEW.h) / TILE));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const sx = VIEW.x + x * TILE - camX;
      const sy = VIEW.y + y * TILE - camY;
      const idx = y * maze.W + x;
      if (!G.explored[idx]) { drawUnmapped(c, sx, sy, x, y); continue; }
      const dim = G.visible.has(idx) ? 1 : 0.62;
      c.globalAlpha = dim;
      if (maze.grid[idx] === 1) drawWall(c, G, sx, sy, x, y);
      else drawFloorTile(c, G, sx, sy, x, y);
      c.globalAlpha = 1;
    }
  }
  drawEntities(c, G, camX, camY);
  for (const w of G.wardens) drawWarden(c, G, w, camX, camY);
  drawPlayer(c, G, camX, camY);
  drawParticles(c, G, camX, camY);
  // Lantern light: warm radial glow + fog closing in beyond it.
  const px = VIEW.x + (G.player.px + 0.5) * TILE - camX;
  const py = VIEW.y + (G.player.py + 0.5) * TILE - camY;
  const flicker = 1 + Math.sin(G.timeGlobal * 9) * 0.02 + Math.sin(G.timeGlobal * 23) * 0.015;
  const radius = (G.stats.lantern + 1.6) * TILE * flicker *
    (0.55 + 0.45 * (G.stats.oil / 100));
  const fog = c.createRadialGradient(px, py, radius * 0.35, px, py, radius * 1.45);
  fog.addColorStop(0, 'rgba(0,0,0,0)');
  fog.addColorStop(0.62, 'rgba(2,4,10,0.18)');
  fog.addColorStop(1, 'rgba(2,4,10,0.78)');
  c.fillStyle = fog; c.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  const glow = c.createRadialGradient(px, py, 0, px, py, radius);
  glow.addColorStop(0, 'rgba(255,196,96,0.30)');
  glow.addColorStop(0.55, 'rgba(255,170,70,0.10)');
  glow.addColorStop(1, 'rgba(255,170,70,0)');
  c.fillStyle = glow; c.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  drawPathPreview(c, G, camX, camY);
  drawFloaters(c, G, camX, camY);
  if (G.flash > 0) {
    c.fillStyle = `rgba(255,60,60,${G.flash * 0.35})`;
    c.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  }
  c.restore();
  c.strokeStyle = '#4a3a20'; c.lineWidth = 2;
  c.strokeRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
  drawCompass(c, G);
}

function drawUnmapped(c, sx, sy, x, y) {
  c.fillStyle = (x + y) % 2 ? '#0a0e18' : '#0c111e';
  c.fillRect(sx, sy, TILE, TILE);
  if (tileHash(x, y, 7) < 0.12) {
    c.fillStyle = 'rgba(140,160,200,0.16)';
    c.beginPath();
    c.arc(sx + 8 + tileHash(x, y, 8) * 18, sy + 8 + tileHash(x, y, 9) * 18, 1.4, 0, 7);
    c.fill();
  }
}

function drawFloorTile(c, G, sx, sy, x, y) {
  const pal = G.floor.pal;
  c.fillStyle = (x + y) % 2 ? pal.floor : pal.floor2;
  c.fillRect(sx, sy, TILE, TILE);
  c.fillStyle = (x + y) % 2 ? 'rgba(255,242,214,0.13)' : 'rgba(255,242,214,0.05)';
  c.fillRect(sx, sy, TILE, TILE);
  c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 1;
  c.strokeRect(sx + 0.5, sy + 0.5, TILE - 1, TILE - 1);
  const h = tileHash(x, y);
  if (h < 0.3) { // worn flagstone speckle
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.fillRect(sx + 5 + h * 60, sy + 6 + tileHash(y, x) * 20, 5, 3);
  }
  if (h > 0.93) { // a cartographer's chalk tick on mapped stone
    c.strokeStyle = 'rgba(255,240,200,0.35)'; c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(sx + 11, sy + 20); c.lineTo(sx + 16, sy + 25); c.lineTo(sx + 24, sy + 12);
    c.stroke();
  }
}

function drawWall(c, G, sx, sy, x, y) {
  const pal = G.floor.pal;
  const belowOpen = y + 1 < G.maze.H && G.maze.grid[(y + 1) * G.maze.W + x] === 0;
  c.fillStyle = pal.wall;
  c.fillRect(sx, sy, TILE, TILE);
  c.fillStyle = 'rgba(0,0,0,0.55)';
  c.fillRect(sx, sy, TILE, TILE);
  c.fillStyle = pal.wallTop;
  c.fillRect(sx, sy, TILE, belowOpen ? 9 : 5);
  c.fillStyle = 'rgba(0,0,0,0.28)';
  const off = (y % 2) * 11;
  c.fillRect(sx + ((off + 6) % TILE), sy + 12, 2, 9);
  c.fillRect(sx + ((off + 22) % TILE), sy + 23, 2, 9);
  c.fillRect(sx, sy + 21, TILE, 2);
  if (tileHash(x, y, 3) < 0.16) { // accent crystal / moss / ember in the stone
    c.fillStyle = pal.accent;
    const cxp = sx + 8 + tileHash(x, y, 4) * 18;
    const cyp = sy + 12 + tileHash(x, y, 5) * 14;
    c.beginPath();
    c.moveTo(cxp, cyp - 5); c.lineTo(cxp + 3.4, cyp); c.lineTo(cxp, cyp + 5);
    c.lineTo(cxp - 3.4, cyp); c.closePath(); c.fill();
  }
}

function tileCenter(G, x, y, camX, camY) {
  return [VIEW.x + (x + 0.5) * TILE - camX, VIEW.y + (y + 0.5) * TILE - camY];
}

function drawEntities(c, G, camX, camY) {
  const { maze, floor } = G;
  const bob = Math.sin(G.timeGlobal * 3.2) * 2;
  for (const a of maze.alcoves) {
    if (!G.explored[a.y * maze.W + a.x]) continue;
    const [sx, sy] = tileCenter(G, a.x, a.y, camX, camY);
    c.strokeStyle = 'rgba(140,255,210,0.75)'; c.lineWidth = 2;
    c.beginPath(); c.arc(sx, sy, 12 + Math.sin(G.timeGlobal * 2.4) * 1.6, 0, 7); c.stroke();
    text(c, '✦', sx, sy + 5, 13, '#9ff5d8', 'center');
  }
  for (const t of maze.traps) {
    if (!G.explored[t.y * maze.W + t.x]) continue;
    const [sx, sy] = tileCenter(G, t.x, t.y, camX, camY);
    if (t.kind === 'flood') {
      c.fillStyle = 'rgba(70,160,220,0.5)';
      rr(c, sx - 15, sy - 11, 30, 22, 7); c.fill();
      c.strokeStyle = 'rgba(190,235,255,0.8)'; c.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        const yy = sy - 6 + i * 6;
        c.moveTo(sx - 11, yy);
        c.quadraticCurveTo(sx - 4, yy - 3 + Math.sin(G.timeGlobal * 4 + i) * 1.5, sx + 3, yy);
        c.quadraticCurveTo(sx + 8, yy + 3, sx + 12, yy);
        c.stroke();
      }
    } else {
      c.fillStyle = 'rgba(20,16,12,0.55)';
      rr(c, sx - 14, sy - 12, 28, 24, 4); c.fill();
      const up = t.sprung > 0 ? 1 : 0.45 + Math.sin(G.timeGlobal * 2 + t.x) * 0.1;
      c.fillStyle = t.sprung > 0 ? '#e8e8f0' : '#9aa2b0';
      for (let i = -1; i <= 1; i++) {
        c.beginPath();
        c.moveTo(sx + i * 9 - 3.4, sy + 9);
        c.lineTo(sx + i * 9, sy + 9 - 15 * up);
        c.lineTo(sx + i * 9 + 3.4, sy + 9);
        c.closePath(); c.fill();
      }
    }
  }
  for (const coin of maze.coins) {
    if (coin.got || !G.explored[coin.y * maze.W + coin.x]) continue;
    const [sx, sy] = tileCenter(G, coin.x, coin.y, camX, camY);
    const sq = Math.abs(Math.sin(G.timeGlobal * 3 + coin.x * 1.7));
    c.fillStyle = '#ffd24d';
    c.beginPath(); c.ellipse(sx, sy + bob * 0.4, 3 + sq * 4.5, 7.5, 0, 0, 7); c.fill();
    c.strokeStyle = '#a87c14'; c.lineWidth = 1.4; c.stroke();
    text(c, '¢', sx, sy + 4 + bob * 0.4, 10, '#7a5808', 'center', 'Georgia,serif', 'bold');
  }
  for (const r of maze.relics) {
    if (r.got || !G.explored[r.y * maze.W + r.x]) continue;
    const [sx, sy] = tileCenter(G, r.x, r.y, camX, camY);
    const yy = sy + bob;
    const g = c.createRadialGradient(sx, yy, 0, sx, yy, 20);
    g.addColorStop(0, 'rgba(255,120,200,0.5)'); g.addColorStop(1, 'rgba(255,120,200,0)');
    c.fillStyle = g; c.beginPath(); c.arc(sx, yy, 20, 0, 7); c.fill();
    c.fillStyle = '#ff7dc4';
    c.beginPath();
    c.moveTo(sx, yy - 11); c.lineTo(sx + 7, yy - 2); c.lineTo(sx, yy + 12);
    c.lineTo(sx - 7, yy - 2); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.beginPath();
    c.moveTo(sx, yy - 11); c.lineTo(sx + 7, yy - 2); c.lineTo(sx, yy + 1);
    c.lineTo(sx - 7, yy - 2); c.closePath(); c.fill();
  }
  for (const o of maze.oils) {
    if (o.got || !G.explored[o.y * maze.W + o.x]) continue;
    const [sx, sy] = tileCenter(G, o.x, o.y, camX, camY);
    c.fillStyle = '#7a4a1e'; rr(c, sx - 6, sy - 4, 12, 15, 4); c.fill();
    c.fillStyle = '#ffb84d'; rr(c, sx - 4.5, sy + 1, 9, 8, 3); c.fill();
    c.fillStyle = '#3a2a14'; c.fillRect(sx - 2.5, sy - 9, 5, 6);
    text(c, 'oil', sx, sy + 22, 9, '#ffcf8a', 'center');
  }
  if (maze.key && !G.floorRun.hasKey && G.explored[maze.key.y * maze.W + maze.key.x]) {
    const [sx, sy] = tileCenter(G, maze.key.x, maze.key.y, camX, camY);
    const yy = sy + bob;
    const g = c.createRadialGradient(sx, yy, 0, sx, yy, 24);
    g.addColorStop(0, 'rgba(255,210,80,0.65)'); g.addColorStop(1, 'rgba(255,210,80,0)');
    c.fillStyle = g; c.beginPath(); c.arc(sx, yy, 24, 0, 7); c.fill();
    c.strokeStyle = '#ffd24d'; c.lineWidth = 3.4;
    c.beginPath(); c.arc(sx - 6, yy, 6, 0, 7); c.stroke();
    c.beginPath(); c.moveTo(sx, yy); c.lineTo(sx + 13, yy); c.stroke();
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(sx + 9, yy); c.lineTo(sx + 9, yy + 6); c.stroke();
    c.beginPath(); c.moveTo(sx + 13, yy); c.lineTo(sx + 13, yy + 8); c.stroke();
    text(c, 'BRASS KEY', sx, yy - 16, 9, '#ffe9a3', 'center', 'Georgia,serif', 'bold');
  }
  for (const d of maze.doors) {
    if (!G.explored[d.y * maze.W + d.x]) continue;
    const [sx, sy] = tileCenter(G, d.x, d.y, camX, camY);
    if (d.open) {
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillRect(sx - 15, sy - 15, 6, 30); c.fillRect(sx + 9, sy - 15, 6, 30);
      continue;
    }
    c.fillStyle = '#5a3d1c'; rr(c, sx - 14, sy - 16, 28, 32, 3); c.fill();
    c.fillStyle = '#6e4c24';
    c.fillRect(sx - 10, sy - 16, 4, 32); c.fillRect(sx - 2, sy - 16, 4, 32);
    c.fillRect(sx + 6, sy - 16, 4, 32);
    c.fillStyle = '#2e2e38';
    c.fillRect(sx - 14, sy - 10, 28, 4); c.fillRect(sx - 14, sy + 7, 28, 4);
    c.fillStyle = '#ffd24d';
    c.beginPath(); c.arc(sx, sy + 1, 4.6, 0, 7); c.fill();
    c.fillStyle = '#3a2a08'; c.fillRect(sx - 1.2, sy + 1, 2.4, 5);
  }
  drawExitGate(c, G, camX, camY);
  // Entrance marker.
  const [ex, ey] = tileCenter(G, maze.start.x, maze.start.y, camX, camY);
  if (G.explored[maze.start.y * maze.W + maze.start.x]) {
    text(c, '⌂', ex, ey + 7, 18, 'rgba(200,230,255,0.8)', 'center');
  }
  void floor;
}

function drawExitGate(c, G, camX, camY) {
  const { maze } = G;
  const [sx, sy] = tileCenter(G, maze.exit.x, maze.exit.y, camX, camY);
  const open = G.floorRun.exitOpen;
  const pulse = 0.5 + Math.sin(G.timeGlobal * 3.4) * 0.5;
  // Beacon pillar so the way out is worth finding even through fog.
  const beam = c.createLinearGradient(sx, sy - 130, sx, sy);
  beam.addColorStop(0, 'rgba(255,220,130,0)');
  beam.addColorStop(1, open ? `rgba(140,255,190,${0.34 + pulse * 0.2})`
                             : `rgba(255,200,90,${0.22 + pulse * 0.14})`);
  c.fillStyle = beam;
  c.beginPath();
  c.moveTo(sx - 5, sy); c.lineTo(sx + 5, sy); c.lineTo(sx + 16, sy - 130);
  c.lineTo(sx - 16, sy - 130); c.closePath(); c.fill();
  const g = c.createRadialGradient(sx, sy, 0, sx, sy, 34);
  g.addColorStop(0, open ? 'rgba(140,255,190,0.55)' : 'rgba(255,200,90,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(sx, sy, 34, 0, 7); c.fill();
  // Stone arch.
  c.fillStyle = '#8a94a8';
  c.fillRect(sx - 16, sy - 14, 7, 30); c.fillRect(sx + 9, sy - 14, 7, 30);
  c.beginPath(); c.arc(sx, sy - 13, 16, Math.PI, 0); c.lineTo(sx + 16, sy - 6);
  c.lineTo(sx - 16, sy - 6); c.closePath(); c.fill();
  c.fillStyle = open ? '#b8ffd8' : '#2a2438';
  c.beginPath(); c.arc(sx, sy - 8, 9.5, Math.PI, 0); c.lineTo(sx + 9.5, sy + 16);
  c.lineTo(sx - 9.5, sy + 16); c.closePath(); c.fill();
  if (!open) {
    c.strokeStyle = '#ffd24d'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(sx - 10, sy - 4); c.lineTo(sx + 10, sy + 10); c.stroke();
    c.beginPath(); c.moveTo(sx + 10, sy - 4); c.lineTo(sx - 10, sy + 10); c.stroke();
  }
  text(c, open ? 'EXIT — OPEN!' : 'EXIT (SEALED)', sx, sy - 36, 11,
    open ? '#9fffc8' : '#ffd98a', 'center', 'Georgia,serif', 'bold');
}

function drawPathPreview(c, G, camX, camY) {
  if (!G.pathPreview || G.pathPreview.length < 1) return;
  c.fillStyle = 'rgba(255,233,163,0.85)';
  G.pathPreview.forEach((p, i) => {
    if (i % 2 === 1) return;
    const [sx, sy] = tileCenter(G, p.x, p.y, camX, camY);
    c.beginPath(); c.arc(sx, sy, 3.2, 0, 7); c.fill();
  });
  const last = G.pathPreview[G.pathPreview.length - 1];
  const [lx, ly] = tileCenter(G, last.x, last.y, camX, camY);
  c.strokeStyle = '#ffe9a3'; c.lineWidth = 2;
  c.beginPath(); c.arc(lx, ly, 9 + Math.sin(G.timeGlobal * 6) * 2, 0, 7); c.stroke();
}

function drawWarden(c, G, w, camX, camY) {
  const idx = w.y * G.maze.W + w.x;
  if (!G.visible.has(idx) && w.state !== 'hunt') return;
  const [sx, sy] = tileCenter(G, w.px, w.py, camX, camY);
  const hover = Math.sin(G.timeGlobal * 2.6 + w.phase) * 3;
  const hunt = w.state === 'hunt';
  const g = c.createRadialGradient(sx, sy + hover, 0, sx, sy + hover, 30);
  g.addColorStop(0, hunt ? 'rgba(255,80,80,0.4)' : 'rgba(170,200,255,0.32)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(sx, sy + hover, 30, 0, 7); c.fill();
  // Tattered cloak.
  c.fillStyle = hunt ? 'rgba(70,18,28,0.94)' : 'rgba(30,38,66,0.94)';
  c.beginPath();
  c.moveTo(sx, sy - 17 + hover);
  c.quadraticCurveTo(sx + 14, sy - 8 + hover, sx + 12, sy + 12 + hover);
  for (let i = 0; i < 4; i++) {
    const fx = sx + 12 - i * 8;
    c.lineTo(fx - 4, sy + 7 + hover + Math.sin(G.timeGlobal * 5 + i + w.phase) * 2.4);
    c.lineTo(fx - 8, sy + 13 + hover);
  }
  c.quadraticCurveTo(sx - 14, sy - 8 + hover, sx, sy - 17 + hover);
  c.fill();
  // Pale mask + burning eyes.
  c.fillStyle = '#e8ecf4';
  c.beginPath(); c.ellipse(sx, sy - 8 + hover, 7.5, 9.5, 0, 0, 7); c.fill();
  c.fillStyle = hunt ? '#ff3040' : '#7fd4ff';
  const ex = w.facing * 1.6;
  c.beginPath(); c.arc(sx - 3 + ex, sy - 9 + hover, 1.9, 0, 7); c.fill();
  c.beginPath(); c.arc(sx + 3 + ex, sy - 9 + hover, 1.9, 0, 7); c.fill();
  c.strokeStyle = 'rgba(20,20,30,0.8)'; c.lineWidth = 1.6;
  c.beginPath(); c.arc(sx + ex, sy - 2 + hover, 3, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
  if (hunt) text(c, '!', sx, sy - 26 + hover, 17, '#ff5a5a', 'center', 'Georgia,serif', 'bold');
}

function drawPlayer(c, G, camX, camY) {
  const p = G.player;
  const [sx, sy] = tileCenter(G, p.px, p.py, camX, camY);
  if (p.invuln > 0 && Math.floor(G.timeGlobal * 12) % 2 === 0) c.globalAlpha = 0.45;
  const bob = p.moving ? Math.abs(Math.sin(G.timeGlobal * 11)) * 2.6 : Math.sin(G.timeGlobal * 2.2) * 0.8;
  // Shadow + cloak.
  c.fillStyle = 'rgba(0,0,0,0.4)';
  c.beginPath(); c.ellipse(sx, sy + 14, 11, 4, 0, 0, 7); c.fill();
  c.fillStyle = '#7a3b2e';
  c.beginPath();
  c.moveTo(sx, sy - 16 - bob);
  c.quadraticCurveTo(sx + 12, sy - 6 - bob, sx + 10, sy + 14 - bob);
  c.lineTo(sx - 10, sy + 14 - bob);
  c.quadraticCurveTo(sx - 12, sy - 6 - bob, sx, sy - 16 - bob);
  c.fill();
  c.fillStyle = '#93503c';
  c.beginPath();
  c.moveTo(sx, sy - 16 - bob);
  c.quadraticCurveTo(sx + 8, sy - 8 - bob, sx + 6, sy + 12 - bob);
  c.lineTo(sx - 2, sy + 12 - bob);
  c.quadraticCurveTo(sx - 6, sy - 8 - bob, sx, sy - 16 - bob);
  c.fill();
  // Face in the hood.
  c.fillStyle = '#f2c99a';
  c.beginPath(); c.arc(sx + p.dirx * 2, sy - 9 - bob, 6.4, 0, 7); c.fill();
  c.fillStyle = '#5a2c20';
  c.beginPath(); c.arc(sx + p.dirx * 2, sy - 12.5 - bob, 6.6, Math.PI * 0.95, Math.PI * 2.05); c.fill();
  c.fillStyle = '#241a12';
  c.beginPath(); c.arc(sx - 2.4 + p.dirx * 2.6, sy - 9 - bob, 1.15, 0, 7); c.fill();
  c.beginPath(); c.arc(sx + 2.4 + p.dirx * 2.6, sy - 9 - bob, 1.15, 0, 7); c.fill();
  // Scroll tube on the back + lantern in hand.
  c.strokeStyle = '#e8dcc0'; c.lineWidth = 4;
  c.beginPath(); c.moveTo(sx - 8, sy - 4 - bob); c.lineTo(sx + 4, sy + 8 - bob); c.stroke();
  const lx = sx + 13 + p.dirx * 3, ly = sy + 3 - bob + Math.sin(G.timeGlobal * 5) * 1.4;
  c.strokeStyle = '#3a2c14'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(sx + 7, sy - 2 - bob); c.lineTo(lx, ly - 7); c.stroke();
  c.fillStyle = '#2e2412'; rr(c, lx - 5, ly - 7, 10, 13, 2); c.fill();
  const flame = 0.75 + Math.sin(G.timeGlobal * 13) * 0.25;
  c.fillStyle = `rgba(255,${190 + Math.floor(flame * 40)},90,1)`;
  c.beginPath(); c.ellipse(lx, ly, 3, 4.6 * flame, 0, 0, 7); c.fill();
  c.globalAlpha = 1;
}

function drawParticles(c, G, camX, camY) {
  for (const pt of G.particles) {
    const [sx, sy] = tileCenter(G, pt.x, pt.y, camX, camY);
    c.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    c.fillStyle = pt.color;
    c.beginPath(); c.arc(sx + pt.ox, sy + pt.oy, pt.size, 0, 7); c.fill();
  }
  c.globalAlpha = 1;
}

function drawFloaters(c, G, camX, camY) {
  for (const f of G.floaters) {
    const [sx, sy] = tileCenter(G, f.x, f.y, camX, camY);
    c.globalAlpha = Math.min(1, f.life);
    text(c, f.str, sx, sy - 22 - (1.4 - f.life) * 26, 15, f.color,
      'center', 'Georgia,serif', 'bold');
  }
  c.globalAlpha = 1;
}

function drawCompass(c, G) {
  const dx = G.maze.exit.x - G.player.x, dy = G.maze.exit.y - G.player.y;
  const dist = Math.round(Math.hypot(dx, dy));
  const cxp = VIEW.x + 44, cyp = VIEW.y + 44;
  c.fillStyle = 'rgba(10,14,24,0.82)';
  c.beginPath(); c.arc(cxp, cyp, 34, 0, 7); c.fill();
  c.strokeStyle = '#8a6f38'; c.lineWidth = 2; c.stroke();
  text(c, 'N', cxp, cyp - 22, 11, '#cbbd92', 'center', 'Georgia,serif', 'bold');
  const ang = Math.atan2(dy, dx);
  c.save(); c.translate(cxp, cyp); c.rotate(ang);
  c.fillStyle = G.floorRun.exitOpen ? '#7dffb0' : '#ffd24d';
  c.beginPath(); c.moveTo(20, 0); c.lineTo(-8, -7); c.lineTo(-3, 0); c.lineTo(-8, 7);
  c.closePath(); c.fill(); c.restore();
  c.fillStyle = '#e8dcc0'; c.beginPath(); c.arc(cxp, cyp, 3.4, 0, 7); c.fill();
  text(c, `exit ${dist}`, cxp, cyp + 48, 12, '#ffe9a3', 'center', 'Georgia,serif', 'bold');
}

// ---- Top banner + right-hand HUD -------------------------------------------

export function drawTopBar(c, G) {
  c.fillStyle = '#0d1220'; c.fillRect(0, 0, 1280, 80);
  c.fillStyle = '#8a6f38'; c.fillRect(0, 78, 1280, 2);
  text(c, '🏮 LANTERN ATLAS', 22, 36, 27, '#ffe9a3', 'left', 'Georgia,serif', 'bold');
  text(c, `Floor ${G.floor.n} of 9 — ${G.floor.name}`, 22, 63, 16, G.floor.pal.accent);
  text(c, G.floor.sub, 430, 63, 14, '#9aa4bc', 'left', 'Georgia,serif', 'italic');
  // Big run clock + step counter: the run is timed and counted, front and centre.
  text(c, '⏱ ' + fmtTime(G.floorRun.time), 700, 40, 30, '#ffffff', 'right',
    'ui-monospace,Menlo,monospace', 'bold');
  text(c, `par ${fmtTime(G.floor.parTime)}`, 700, 64, 13, '#9aa4bc', 'right',
    'ui-monospace,Menlo,monospace');
  text(c, `👣 ${G.floorRun.steps} steps`, 852, 40, 21, '#ffe9a3', 'right',
    'ui-monospace,Menlo,monospace', 'bold');
  text(c, `par ${G.floor.parSteps}`, 852, 64, 13, '#9aa4bc', 'right',
    'ui-monospace,Menlo,monospace');
  text(c, `seed ${G.seedLabel}`, 1258, 34, 13, '#9aa4bc', 'right', 'ui-monospace,Menlo,monospace');
  text(c, G.muted ? '🔇 N' : '🔊 N', 1258, 58, 14, '#cbbd92', 'right');
}

export function drawHUD(c, G) {
  const x = HUDX, w = 1280 - HUDX;
  c.fillStyle = '#101627'; c.fillRect(x, 80, w, 720);
  c.fillStyle = '#8a6f38'; c.fillRect(x, 80, 2, 720);
  let y = 112;
  const fr = G.floorRun, st = G.stats;
  // Hearts / score row.
  let hearts = '';
  for (let i = 0; i < st.maxHearts; i++) hearts += i < st.hearts ? '♥' : '♡';
  text(c, hearts, x + 18, y, 24, '#ff6b81');
  text(c, `score ${G.run.score}`, x + w - 16, y - 2, 19, '#ffe9a3', 'right',
    'ui-monospace,Menlo,monospace', 'bold');
  y += 22;
  if (G.run.combo > 1) {
    text(c, `combo ×${G.run.combo}`, x + w - 16, y, 14, '#ff9ad5', 'right',
      'ui-monospace,Menlo,monospace', 'bold');
  }
  text(c, `total ⏱ ${fmtTime(G.run.totalTime)} · 👣 ${G.run.totalSteps}`, x + 18, y, 13, '#9aa4bc');
  y += 16;
  // Oil + stamina.
  text(c, '🛢 oil', x + 18, y + 12, 13, '#ffcf8a');
  bar(c, x + 74, y, w - 150, 13, st.oil / 100, st.oil < 25 ? '#ff5a5a' : '#ffb84d');
  text(c, `${Math.ceil(st.oil)}%`, x + w - 16, y + 12, 13, '#ffcf8a', 'right');
  y += 24;
  text(c, '⚡ stamina', x + 18, y + 12, 13, '#a8e063');
  bar(c, x + 96, y, w - 172, 13, st.stamina / st.maxStamina, '#7ed957');
  text(c, G.player.sprinting ? 'SPRINT' : '', x + w - 16, y + 12, 12, '#a8e063', 'right',
    'Georgia,serif', 'bold');
  y += 34;
  // Map progress — the heart of the game.
  text(c, `🗺 MAP ${fr.mapPct}%`, x + 18, y, 20, '#ffffff', 'left', 'Georgia,serif', 'bold');
  text(c, `need ${G.floor.mapNeed}% to unseal exit`, x + w - 16, y, 12.5, '#9aa4bc', 'right');
  y += 8;
  bar(c, x + 18, y, w - 36, 16, fr.mapPct / 100, G.floor.pal.accent);
  const needX = x + 18 + (w - 36) * (G.floor.mapNeed / 100);
  c.fillStyle = '#ffd24d'; c.fillRect(needX - 1.5, y - 3, 3, 22);
  y += 34;
  // Objective checklist.
  text(c, 'OBJECTIVES', x + 18, y, 13, '#8a6f38', 'left', 'Georgia,serif', 'bold');
  y += 21;
  const objs = [
    [fr.hasKey, fr.hasKey ? 'Brass key in hand' : 'Find the brass key'],
    [fr.mapPct >= G.floor.mapNeed, `Map ${G.floor.mapNeed}% of this floor (${fr.mapPct}%)`],
    [fr.exitOpen, fr.exitOpen ? 'Exit gate OPEN — go!' : 'Unseal the exit gate'],
    [fr.relics >= Math.ceil(G.maze.relics.length / 2),
      `Relics ${fr.relics}/${G.maze.relics.length} (half for pride)`],
  ];
  for (const [done, label] of objs) {
    text(c, done ? '☑' : '☐', x + 20, y, 16, done ? '#7dffb0' : '#9aa4bc');
    text(c, label, x + 44, y, 14.5, done ? '#b8ffd8' : '#e8dcc0');
    y += 21;
  }
  y += 4;
  // Inventory row.
  text(c, `🗝 ${fr.hasKey ? 'brass key' : 'no key'}`, x + 18, y, 15,
    fr.hasKey ? '#ffd24d' : '#7a8499');
  text(c, `◆ relics ${fr.relics}/${G.maze.relics.length}`, x + 150, y, 15, '#ff9ad5');
  text(c, `¢ coins ${fr.coins}`, x + 282, y, 15, '#ffd24d');
  y += 14;
  drawMinimap(c, G, x + 18, y, w - 36, 196);
  y += 208;
  // Cartographer's log.
  text(c, 'CARTOGRAPHER’S LOG', x + 18, y, 13, '#8a6f38', 'left', 'Georgia,serif', 'bold');
  y += 19;
  for (const line of G.logLines.slice(-4)) {
    text(c, '· ' + line, x + 18, y, 13.5, '#c9d2e4');
    y += 18;
  }
  y = 736;
  text(c, '“' + NOTES[G.noteIdx % NOTES.length] + '”', x + 18, y, 12.5, '#8f9bb3',
    'left', 'Georgia,serif', 'italic');
  text(c, 'WASD/arrows · click = pathfind · Shift sprint', x + 18, y + 22, 12, '#7a8499');
  text(c, 'M/Tab atlas map · P pause · N mute · R restart', x + 18, y + 40, 12, '#7a8499');
}

export function drawMinimap(c, G, x, y, w, h) {
  const { maze } = G;
  c.fillStyle = '#0a0f1c'; rr(c, x, y, w, h, 6); c.fill();
  c.strokeStyle = '#4a3a20'; c.lineWidth = 1.6; rr(c, x, y, w, h, 6); c.stroke();
  const s = Math.min((w - 14) / maze.W, (h - 14) / maze.H);
  const ox = x + (w - s * maze.W) / 2, oy = y + (h - s * maze.H) / 2;
  for (let ty = 0; ty < maze.H; ty++) {
    for (let tx = 0; tx < maze.W; tx++) {
      const idx = ty * maze.W + tx;
      if (!G.explored[idx]) continue;
      c.fillStyle = maze.grid[idx] === 1
        ? 'rgba(150,165,195,0.55)' : G.floor.pal.accent;
      c.globalAlpha = maze.grid[idx] === 1 ? 1 : 0.75;
      c.fillRect(ox + tx * s, oy + ty * s, Math.ceil(s), Math.ceil(s));
    }
  }
  c.globalAlpha = 1;
  const dot = (tx, ty, color, r = 3.4) => {
    c.fillStyle = color;
    c.beginPath(); c.arc(ox + (tx + 0.5) * s, oy + (ty + 0.5) * s, r, 0, 7); c.fill();
  };
  if (!G.floorRun.hasKey && maze.key &&
      G.explored[maze.key.y * maze.W + maze.key.x]) dot(maze.key.x, maze.key.y, '#ffd24d', 4);
  for (const r of maze.relics) if (!r.got && G.explored[r.y * maze.W + r.x]) dot(r.x, r.y, '#ff7dc4', 2.6);
  for (const wd of G.wardens) if (wd.state === 'hunt') dot(wd.x, wd.y, '#ff4040', 3.6);
  dot(maze.exit.x, maze.exit.y, G.floorRun.exitOpen ? '#7dffb0' : '#ffb84d', 4.6);
  c.strokeStyle = '#ffffff'; c.lineWidth = 1.6;
  c.beginPath();
  c.arc(ox + (maze.exit.x + 0.5) * s, oy + (maze.exit.y + 0.5) * s,
    7 + Math.sin(G.timeGlobal * 4) * 1.6, 0, 7); c.stroke();
  dot(G.player.x, G.player.y, '#ffffff', 4);
  c.strokeStyle = '#ffd24d';
  c.beginPath(); c.arc(ox + (G.player.x + 0.5) * s, oy + (G.player.y + 0.5) * s, 6.4, 0, 7); c.stroke();
  c.fillStyle = 'rgba(10,15,28,0.88)';
  rr(c, x + 6, y + 5, 168, 17, 4); c.fill();
  text(c, 'ATLAS — fills as you walk', x + 12, y + 17, 10.5, '#cbbd92',
    'left', 'Georgia,serif', 'bold');
}

// ---- Full-screen atlas map ---------------------------------------------------

export function drawAtlas(c, G) {
  c.fillStyle = 'rgba(5,8,15,0.93)'; c.fillRect(0, 0, 1280, 800);
  const { maze } = G;
  text(c, `🗺 THE ATLAS — Floor ${G.floor.n}: ${G.floor.name}`, 640, 52, 30,
    '#ffe9a3', 'center', 'Georgia,serif', 'bold');
  text(c, `mapped ${G.floorRun.mapPct}% of ${G.floor.mapNeed}% needed · ` +
    `⏱ ${fmtTime(G.floorRun.time)} · 👣 ${G.floorRun.steps} steps · ` +
    (G.floorRun.exitOpen ? 'EXIT OPEN' : 'exit sealed'),
    640, 82, 16, '#c9d2e4', 'center');
  const s = Math.min(1120 / maze.W, 590 / maze.H);
  const ox = (1280 - s * maze.W) / 2, oy = 104 + (590 - s * maze.H) / 2;
  // Parchment backing.
  c.fillStyle = '#e6d7ae'; rr(c, ox - 16, oy - 16, s * maze.W + 32, s * maze.H + 32, 10); c.fill();
  c.strokeStyle = '#8a6f38'; c.lineWidth = 3; rr(c, ox - 16, oy - 16, s * maze.W + 32, s * maze.H + 32, 10); c.stroke();
  for (let ty = 0; ty < maze.H; ty++) {
    for (let tx = 0; tx < maze.W; tx++) {
      const idx = ty * maze.W + tx;
      const px = ox + tx * s, py = oy + ty * s;
      if (!G.explored[idx]) {
        c.fillStyle = '#cbb98d'; c.fillRect(px, py, s, s);
        if (tileHash(tx, ty, 11) < 0.05) text(c, '?', px + s / 2, py + s - 3, s * 0.8, '#a68d55', 'center');
        continue;
      }
      if (maze.grid[idx] === 1) {
        c.fillStyle = '#4a3a24'; c.fillRect(px, py, s, s);
      } else {
        c.fillStyle = (tx + ty) % 2 ? '#f4ead0' : '#efe0ba';
        c.fillRect(px, py, s, s);
      }
    }
  }
  const mark = (tx, ty, glyph, color, size = 17) =>
    text(c, glyph, ox + (tx + 0.5) * s, oy + (ty + 0.5) * s + size * 0.36,
      size, color, 'center', 'Georgia,serif', 'bold');
  mark(maze.start.x, maze.start.y, '⌂', '#2e6da8');
  for (const d of maze.doors) if (G.explored[d.y * maze.W + d.x]) mark(d.x, d.y, d.open ? '▯' : '▣', '#7a4a1e');
  for (const r of maze.relics) if (!r.got && G.explored[r.y * maze.W + r.x]) mark(r.x, r.y, '◆', '#d63384', 14);
  for (const o of maze.oils) if (!o.got && G.explored[o.y * maze.W + o.x]) mark(o.x, o.y, '♨', '#b8641e', 14);
  for (const t of maze.traps) if (G.explored[t.y * maze.W + t.x]) mark(t.x, t.y, t.kind === 'flood' ? '≋' : '✕', '#8a2c2c', 13);
  for (const a of maze.alcoves) if (G.explored[a.y * maze.W + a.x]) mark(a.x, a.y, '✦', '#1e8a5a', 15);
  if (!G.floorRun.hasKey && maze.key && G.explored[maze.key.y * maze.W + maze.key.x]) {
    mark(maze.key.x, maze.key.y, '🗝', '#a87c14', 19);
  }
  mark(maze.exit.x, maze.exit.y, '⬢', G.floorRun.exitOpen ? '#1e9a4a' : '#c46a1e', 22);
  text(c, G.floorRun.exitOpen ? 'EXIT — OPEN' : 'EXIT (SEALED)',
    ox + (maze.exit.x + 0.5) * s, oy + maze.exit.y * s - 6, 13,
    G.floorRun.exitOpen ? '#1e7a3a' : '#8a4a12', 'center', 'Georgia,serif', 'bold');
  // Player with lantern radius ring.
  const px = ox + (G.player.x + 0.5) * s, py = oy + (G.player.y + 0.5) * s;
  c.strokeStyle = 'rgba(200,140,30,0.65)'; c.lineWidth = 2;
  c.beginPath(); c.arc(px, py, G.stats.lantern * s, 0, 7); c.stroke();
  c.fillStyle = '#c22e3e'; c.beginPath(); c.arc(px, py, 7, 0, 7); c.fill();
  c.strokeStyle = '#ffffff'; c.lineWidth = 2.4; c.stroke();
  text(c, 'YOU', px, py - 14, 12, '#8a1420', 'center', 'Georgia,serif', 'bold');
  text(c, '⌂ entrance   🗝 brass key   ◆ relic   ♨ oil   ✕ spikes   ≋ flood   ✦ safe alcove   ▣ locked door   ⬢ exit',
    640, 736, 15, '#c9d2e4', 'center');
  text(c, 'M / Tab / Esc — back to the maze (the clock is still running!)',
    640, 764, 14, '#8f9bb3', 'center', 'Georgia,serif', 'italic');
}

// ---- Screens -----------------------------------------------------------------

function panel(c, x, y, w, h) {
  c.fillStyle = 'rgba(13,18,32,0.96)'; rr(c, x, y, w, h, 14); c.fill();
  c.strokeStyle = '#8a6f38'; c.lineWidth = 2.4; rr(c, x, y, w, h, 14); c.stroke();
  c.strokeStyle = 'rgba(138,111,56,0.4)'; c.lineWidth = 1;
  rr(c, x + 7, y + 7, w - 14, h - 14, 10); c.stroke();
}

export function drawButton(c, G, x, y, w, h, label, action, hot = false) {
  const hover = G.mouse.x >= x && G.mouse.x <= x + w &&
    G.mouse.y >= y && G.mouse.y <= y + h;
  c.fillStyle = hover || hot ? '#8a6f38' : '#2a3350';
  rr(c, x, y, w, h, 9); c.fill();
  c.strokeStyle = hover || hot ? '#ffd24d' : '#5a6a8a'; c.lineWidth = 2;
  rr(c, x, y, w, h, 9); c.stroke();
  text(c, label, x + w / 2, y + h / 2 + 6, 17, '#ffffff', 'center', 'Georgia,serif', 'bold');
  G.buttons.push({ x, y, w, h, action });
}

export function drawTitle(c, G) {
  // Backdrop: the first floor, dimmed, already mapping itself.
  drawWorld(c, G); drawTopBar(c, G); drawHUD(c, G);
  c.fillStyle = 'rgba(5,8,15,0.72)'; c.fillRect(0, 0, 1280, 800);
  panel(c, 150, 54, 980, 692);
  text(c, '🏮 LANTERN ATLAS 🏮', 640, 128, 54, '#ffe9a3', 'center', 'Georgia,serif', 'bold');
  text(c, 'The Cartographer’s Maze — nine floors, one lantern, a map that fills as you walk',
    640, 162, 17, '#c9d2e4', 'center', 'Georgia,serif', 'italic');
  const lines = [
    ['🗺  MAP IT', 'Your lantern reveals the maze; every corridor you see is inked onto the atlas.'],
    ['🗝  UNSEAL IT', 'The exit gate opens only with the brass key AND enough of the floor mapped.'],
    ['👻  DODGE THEM', 'Wardens patrol and hunt your light. Alcoves ✦ break their gaze. 3 hearts.'],
    ['⏱  RACE THE PAR', 'Every run is timed and step-counted. Beat par time and par steps for rank S.'],
    ['⌨  PLAY IT', 'WASD / arrows walk · click a tile to pathfind · Shift sprints · M atlas · P pause.'],
  ];
  let y = 208;
  for (const [head, body] of lines) {
    text(c, head, 226, y, 16.5, '#ffd24d', 'left', 'Georgia,serif', 'bold');
    text(c, body, 392, y, 15.5, '#e8dcc0');
    y += 33;
  }
  y += 8;
  text(c, 'THE NINE FLOORS — click one to start there (progress is kept)', 640, y, 14,
    '#8a6f38', 'center', 'Georgia,serif', 'bold');
  y += 14;
  FLOORS.forEach((f, i) => {
    const col = i % 3, row = (i / 3) | 0;
    const bx = 226 + col * 286, by = y + row * 62;
    const unlocked = f.n <= G.unlockedFloor;
    const best = G.bests[f.n];
    c.fillStyle = unlocked ? 'rgba(42,51,80,0.9)' : 'rgba(24,28,42,0.9)';
    rr(c, bx, by, 272, 52, 8); c.fill();
    c.strokeStyle = f.pal.accent; c.lineWidth = 1.6; rr(c, bx, by, 272, 52, 8); c.stroke();
    c.fillStyle = f.pal.accent; c.fillRect(bx, by, 7, 52);
    text(c, `${f.n}. ${f.name}`, bx + 16, by + 22, 15,
      unlocked ? '#ffffff' : '#7a8499', 'left', 'Georgia,serif', 'bold');
    text(c, unlocked
      ? `${f.cols}×${f.rows} · map ${f.mapNeed}% · par ${fmtTime(f.parTime)}` +
        (best ? ` · best ${fmtTime(best)}` : '')
      : '🔒 clear the floor above', bx + 16, by + 41, 12, '#9aa4bc');
    if (unlocked) G.buttons.push({ x: bx, y: by, w: 272, h: 52, action: 'floor:' + i });
  });
  y += 3 * 62 + 16;
  drawButton(c, G, 440, y, 400, 52,
    `▶  BEGIN THE DESCENT  (seed ${G.seedLabel})`, 'start', true);
  text(c, 'Enter = begin · D = daily seed · R = new random seed · every floor is generated from the seed',
    640, y + 78, 13, '#8f9bb3', 'center');
}

export function drawPause(c, G) {
  drawWorld(c, G); drawTopBar(c, G); drawHUD(c, G);
  c.fillStyle = 'rgba(5,8,15,0.66)'; c.fillRect(0, 0, 1280, 800);
  panel(c, 400, 210, 480, 380);
  text(c, '⏸ PAUSED', 640, 282, 40, '#ffe9a3', 'center', 'Georgia,serif', 'bold');
  text(c, `Floor ${G.floor.n} — ${G.floor.name}`, 640, 316, 16, '#c9d2e4', 'center');
  text(c, `⏱ ${fmtTime(G.floorRun.time)} · 👣 ${G.floorRun.steps} steps · 🗺 ${G.floorRun.mapPct}% mapped`,
    640, 344, 15, '#e8dcc0', 'center');
  drawButton(c, G, 500, 372, 280, 48, '▶  RESUME  (P)', 'resume', true);
  drawButton(c, G, 500, 432, 280, 48, '↻  RESTART FLOOR', 'restart');
  drawButton(c, G, 500, 492, 280, 48, '⌂  TITLE SCREEN', 'title');
}

export function drawUpgrade(c, G) {
  drawWorld(c, G); drawTopBar(c, G); drawHUD(c, G);
  c.fillStyle = 'rgba(5,8,15,0.74)'; c.fillRect(0, 0, 1280, 800);
  text(c, `✦ FLOOR ${G.floor.n} MAPPED AND SEALED ✦`, 640, 128, 34, '#ffe9a3',
    'center', 'Georgia,serif', 'bold');
  text(c, 'The atlas grows. Choose one gift before descending — click, or press 1 · 2 · 3',
    640, 162, 16, '#c9d2e4', 'center', 'Georgia,serif', 'italic');
  G.upgradeChoices.forEach((u, i) => {
    const x = 190 + i * 310, y = 216, w = 282, h = 330;
    const hover = G.mouse.x >= x && G.mouse.x <= x + w &&
      G.mouse.y >= y && G.mouse.y <= y + h;
    panel(c, x, y, w, h);
    if (hover) { c.strokeStyle = '#ffd24d'; c.lineWidth = 3; rr(c, x, y, w, h, 14); c.stroke(); }
    text(c, u.icon, x + w / 2, y + 104, 64, '#ffd24d', 'center');
    text(c, u.name, x + w / 2, y + 158, 23, '#ffffff', 'center', 'Georgia,serif', 'bold');
    wrapText(c, u.text, x + 26, y + 196, w - 52, 16, '#c9d2e4', 24);
    text(c, `[ ${i + 1} ]`, x + w / 2, y + h - 30, 17, '#8a6f38', 'center',
      'Georgia,serif', 'bold');
    G.buttons.push({ x, y, w, h, action: 'upgrade:' + i });
  });
  text(c, `Next: Floor ${G.floor.n + 1} — ${FLOORS[G.floorIdx + 1]?.name ?? ''}`,
    640, 606, 18, FLOORS[G.floorIdx + 1]?.pal.accent ?? '#fff', 'center',
    'Georgia,serif', 'bold');
}

function wrapText(c, str, x, y, maxW, size, color, lineH) {
  c.font = `${size}px Georgia,serif`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (c.measureText(test).width > maxW && line) {
      text(c, line, x + maxW / 2, yy, size, color, 'center');
      line = word; yy += lineH;
    } else line = test;
  }
  if (line) text(c, line, x + maxW / 2, yy, size, color, 'center');
  return yy;
}

export function drawClear(c, G, final = false) {
  drawWorld(c, G); drawTopBar(c, G); drawHUD(c, G);
  c.fillStyle = 'rgba(5,8,15,0.7)'; c.fillRect(0, 0, 1280, 800);
  panel(c, 300, 96, 680, 608);
  const r = G.lastClear;
  text(c, final ? '🏆 THE ATLAS IS COMPLETE 🏆' : `⬢ FLOOR ${G.floor.n} CLEAR!`,
    640, 168, 38, '#ffe9a3', 'center', 'Georgia,serif', 'bold');
  text(c, final ? 'Nine floors mapped. The last page drew itself — and you held the pen.'
                : `${G.floor.name} is inked into the atlas.`,
    640, 200, 15.5, '#c9d2e4', 'center', 'Georgia,serif', 'italic');
  // Rank medallion.
  const rankColor = { S: '#ffd24d', A: '#7dffb0', B: '#7fd4ff', C: '#c9a86a' }[r.rank];
  c.fillStyle = '#1a2138'; c.beginPath(); c.arc(640, 282, 52, 0, 7); c.fill();
  c.strokeStyle = rankColor; c.lineWidth = 4; c.stroke();
  text(c, r.rank, 640, 302, 58, rankColor, 'center', 'Georgia,serif', 'bold');
  text(c, 'RANK', 640, 356, 13, '#8a6f38', 'center', 'Georgia,serif', 'bold');
  const rows = [
    ['⏱  Time', `${fmtTime(r.time)}  (par ${fmtTime(G.floor.parTime)})`, r.time <= G.floor.parTime],
    ['👣  Steps', `${r.steps}  (par ${G.floor.parSteps})`, r.steps <= G.floor.parSteps],
    ['🗺  Map filled', `${r.mapPct}% of the floor`, r.mapPct >= 80],
    ['◆  Relics', `${r.relics} / ${G.maze.relics.length}`, r.relics === G.maze.relics.length],
    ['¢  Coins', `${r.coins}`, r.coins >= 8],
    ['♥  Hearts left', `${G.stats.hearts} / ${G.stats.maxHearts}`, G.stats.hearts === G.stats.maxHearts],
    ['★  Score', `${G.run.score}`, true],
  ];
  let y = 396;
  for (const [label, value, good] of rows) {
    text(c, label, 420, y, 17, '#c9d2e4');
    text(c, value, 860, y, 17, good ? '#7dffb0' : '#e8dcc0', 'right',
      'ui-monospace,Menlo,monospace', 'bold');
    y += 31;
  }
  if (final) {
    text(c, `TOTAL RUN — ⏱ ${fmtTime(G.run.totalTime)} · 👣 ${G.run.totalSteps} steps · ` +
      `◆ ${G.run.relicsTotal} relics · ★ ${G.run.score}`,
      640, y + 8, 16, '#ffe9a3', 'center', 'Georgia,serif', 'bold');
    drawButton(c, G, 470, y + 30, 340, 50, '↻  NEW DESCENT  (Enter)', 'start', true);
  } else {
    drawButton(c, G, 470, y + 22, 340, 50, '⬇  CHOOSE A GIFT  (Enter)', 'toUpgrade', true);
  }
}

export function drawGameOver(c, G) {
  drawWorld(c, G); drawTopBar(c, G); drawHUD(c, G);
  c.fillStyle = 'rgba(10,4,8,0.76)'; c.fillRect(0, 0, 1280, 800);
  panel(c, 330, 170, 620, 460);
  text(c, '🕯 THE LANTERN DIES', 640, 252, 40, '#ff8a9c', 'center', 'Georgia,serif', 'bold');
  text(c, `The wardens of ${G.floor.name} keep their secrets — this time.`,
    640, 288, 15.5, '#c9d2e4', 'center', 'Georgia,serif', 'italic');
  const rows = [
    ['Floor reached', `${G.floor.n} of 9 — ${G.floor.name}`],
    ['🗺 Map filled', `${G.floorRun.mapPct}%`],
    ['⏱ Time on floor', fmtTime(G.floorRun.time)],
    ['👣 Steps', `${G.floorRun.steps}`],
    ['★ Score', `${G.run.score}`],
  ];
  let y = 344;
  for (const [label, value] of rows) {
    text(c, label, 440, y, 17, '#c9d2e4');
    text(c, value, 840, y, 17, '#e8dcc0', 'right', 'ui-monospace,Menlo,monospace', 'bold');
    y += 33;
  }
  drawButton(c, G, 420, y + 16, 200, 50, '↻  RETRY FLOOR', 'restart', true);
  drawButton(c, G, 660, y + 16, 200, 50, '⌂  TITLE', 'title');
}
