'use strict';
/** Stitched in the Swamp — community quilt. Admin /quilt start posts +
 *  pins a 4x4 blanket in that channel; members tap Add Your Patch
 *  (pick open square + thread colour, then post their art in the
 *  channel) or use /quilt add with an attachment. Every patch
 *  regenerates the image and EDITS the same pinned message in place.
 *  Patches + pinned message id live in store.json (image bytes kept
 *  as base64 JPEG, resized to max 1024px, so the quilt survives
 *  restarts and dead CDN links). 16/16: the pinned post becomes the
 *  finished quilt draped over a bayou cabin sofa + full-res flat.
 *  No DMs, posts only in the quilt channel. */
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, AttachmentBuilder } = require('discord.js');
const panelPost = require('./panelpost');

const COLS = ['A', 'B', 'C', 'D'];
const SQUARES = [];
for (let r = 1; r <= 4; r++) for (const c of COLS) SQUARES.push(`${c}${r}`);
const THREADS = [
  ['hot-pink', '🧵 Hot Pink', '#ff2e9a'], ['glowshroom-purple', '🍄 Glowshroom Purple', '#a855f7'],
  ['swamp-green', '🐊 Swamp Green', '#22c55e'], ['bayou-teal', '🌊 Bayou Teal', '#14b8a6'],
  ['sunset-orange', '🌅 Sunset Orange', '#f97316'], ['gold', '👑 Royal Gold', '#f5c518'],
  ['crimson', '🩸 Crimson', '#dc2626'], ['moonlight-blue', '🌙 Moonlight Blue', '#38bdf8'],
  ['bone-white', '🦴 Bone White', '#f5f0e1'], ['voodoo-black', '🖤 Voodoo Black', '#1f2937'],
];
const threadById = (id) => THREADS.find(t => t[0] === id) || THREADS[0];
const MAX_UPLOAD = 8 * 1024 * 1024;
const MAX_DIM = 1024;
const PENDING_MS = 10 * 60 * 1000;
const PATCH_BUCKS = 200, PATCH_XP = 50; // per filled square, once
/* button-flow reservations awaiting the member's image post:
 * `${channelId}:${userId}` -> { square, thread, expiresAt } */
const pending = new Map();

function quiltsOf(ctx) {
  if (!ctx.store.data.quilts || typeof ctx.store.data.quilts !== 'object') ctx.store.data.quilts = {};
  return ctx.store.data.quilts;
}
function quiltIn(ctx, channelId) { return quiltsOf(ctx)[channelId] || null; }
function patchCount(q) { return q ? Object.keys(q.patches || {}).filter(s => q.patches[s] && q.patches[s].imageB64).length : 0; }
function openSquares(q) { return SQUARES.filter(s => !(q && q.patches && q.patches[s])); }
function isComplete(q) { return patchCount(q) >= 16; }

/** Synchronous square claim — the race guard. First claim wins; the
 *  second member gets the still-open squares to pick from. */
function claimSquare(q, square, patch) {
  if (!SQUARES.includes(square)) return { ok: false, reason: 'bad-square', open: openSquares(q) };
  if (q.patches[square]) return { ok: false, reason: 'taken', open: openSquares(q) };
  q.patches[square] = patch;
  return { ok: true };
}
/** Contain-fit: FULL artwork inside the patch, nothing cropped, so
 *  signatures and edges stay visible. Returns draw rect in the box. */
function containFit(sw, sh, dw, dh) {
  const scale = Math.min(dw / sw, dh / sh);
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  return { x: Math.round((dw - w) / 2), y: Math.round((dh - h) / 2), w, h, scale };
}
function validateUpload(att) {
  if (!att) return 'no image attached';
  const type = String(att.contentType || '').toLowerCase();
  const name = String(att.name || att.url || '').toLowerCase();
  const okType = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(type)
    || /\.(png|jpe?g|webp)(\?|$)/.test(name);
  if (!okType) return 'only PNG, JPG or WebP artwork can be stitched in';
  if (att.size && att.size > MAX_UPLOAD) return 'that picture is over 8MB - send a smaller copy';
  return null;
}
/** Download + normalise a patch: max 1024px JPEG base64 for the books. */
async function fetchPatchImage(att, fetchImpl) {
  const err = validateUpload(att);
  if (err) throw new Error(err);
  const doFetch = fetchImpl || globalThis.fetch;
  const res = await doFetch(att.url);
  if (!res || !res.ok) throw new Error('could not download that picture from Discord');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_UPLOAD) throw new Error('that picture is over 8MB - send a smaller copy');
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const img = await loadImage(buf).catch(() => null);
  if (!img || !img.width) throw new Error('that file did not read as a picture');
  const fit = containFit(img.width, img.height, MAX_DIM, MAX_DIM);
  const c = createCanvas(Math.max(1, fit.w), Math.max(1, fit.h));
  c.getContext('2d').drawImage(img, 0, 0, fit.w, fit.h);
  const jpeg = c.toBuffer('image/jpeg', 0.88);
  return { imageB64: jpeg.toString('base64'), width: img.width, height: img.height };
}

/* ---------------- rendering ---------------- */
function mushroom(x, y, s, hue, ctx) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = '#e9d5ff'; ctx.fillRect(-7, 0, 14, 34);
  const g = ctx.createRadialGradient(0, -6, 4, 0, 0, 42);
  g.addColorStop(0, hue); g.addColorStop(1, '#581c87');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 2, 40, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  for (const [dx, dy, r] of [[-20, -16, 5], [2, -28, 6], [22, -12, 4], [-4, -10, 3]]) {
    ctx.beginPath(); ctx.arc(dx, dy, r, 0, 7); ctx.fill();
  }
  ctx.restore();
}
function gatorEye(x, y, s, ctx) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.strokeStyle = '#0d9488'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(-58, 0); ctx.quadraticCurveTo(0, -44, 58, 0);
  ctx.quadraticCurveTo(0, 40, -58, 0); ctx.stroke();
  const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
  g.addColorStop(0, '#d9f99d'); g.addColorStop(1, '#65a30d');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 24, 20, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.ellipse(0, 0, 5, 17, 0, 0, 7); ctx.fill();
  ctx.restore();
}
function vine(ctx, x, y, len, dir, color) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y);
  for (let i = 1; i <= 6; i++) ctx.lineTo(x + dir * i * (len / 6), y + Math.sin(i * 1.7) * 16);
  ctx.stroke(); ctx.restore();
}
function stitches(ctx, x, y, w, h, color, lw = 5, dash = [14, 9]) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw;
  ctx.setLineDash(dash); ctx.lineCap = 'round';
  ctx.strokeRect(x, y, w, h); ctx.restore();
}
function ropeLine(ctx, x1, y1, x2, y2) {
  const cols = ['#ff2e9a', '#f5c518', '#22c55e', '#38bdf8', '#a855f7'];
  const n = Math.max(8, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 26));
  for (let i = 0; i < n; i++) {
    ctx.save(); ctx.strokeStyle = cols[i % cols.length]; ctx.lineWidth = 8; ctx.lineCap = 'round';
    const t = i / n, t2 = (i + 0.72) / n;
    ctx.beginPath();
    ctx.moveTo(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
    ctx.lineTo(x1 + (x2 - x1) * t2, y1 + (y2 - y1) * t2);
    ctx.stroke(); ctx.restore();
  }
}
function damask(ctx, x, y, w, h) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = '#06281a'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(34,197,94,.20)'; ctx.lineWidth = 3;
  for (let i = -2; i < 8; i++) for (let j = -2; j < 8; j++) {
    ctx.beginPath();
    ctx.arc(x + i * 52 + (j % 2) * 26, y + j * 52, 20, 0, 7); ctx.stroke();
  }
  ctx.restore();
}
/** Psychedelic glowshroom border: mushrooms, gator eyes, roots, sunset. */
function drawBorder(ctx, W, H, B) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#2a0a3d'); g.addColorStop(0.5, '#06281a'); g.addColorStop(1, '#3b0764');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sunset glows top + bottom centre
  for (const cy of [B / 2, H - B / 2]) {
    const sg = ctx.createRadialGradient(W / 2, cy, 4, W / 2, cy, B * 1.5);
    sg.addColorStop(0, 'rgba(249,115,22,.95)'); sg.addColorStop(0.4, 'rgba(219,39,119,.55)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg; ctx.fillRect(W / 2 - B * 1.5, cy - B, B * 3, B * 2);
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(W / 2, cy, 20, 0, 7); ctx.fill();
  }
  for (const [x, y] of [[B * 0.55, B * 0.55], [W - B * 0.55, B * 0.55], [B * 0.55, H - B * 0.45], [W - B * 0.55, H - B * 0.45]])
    mushroom(x, y, 1.15, '#e879f9', ctx);
  mushroom(B * 0.5, H / 2 - 90, 0.8, '#c084fc', ctx);
  mushroom(W - B * 0.5, H / 2 + 60, 0.8, '#f472b6', ctx);
  gatorEye(W * 0.30, B / 2, 0.85, ctx); gatorEye(W * 0.70, B / 2, 0.85, ctx);
  gatorEye(W * 0.30, H - B / 2, 0.85, ctx); gatorEye(W * 0.70, H - B / 2, 0.85, ctx);
  gatorEye(B / 2, H / 2, 0.7, ctx); gatorEye(W - B / 2, H / 2, 0.7, ctx);
  vine(ctx, B * 0.2, B * 0.75, W * 0.22, 1, '#0d9488');
  vine(ctx, W * 0.98, B * 0.75, W * 0.22, -1, '#7c3aed');
  vine(ctx, B * 0.2, H - B * 0.25, W * 0.22, 1, '#7c3aed');
  vine(ctx, W * 0.98, H - B * 0.25, W * 0.22, -1, '#0d9488');
  // sparkles
  ctx.fillStyle = 'rgba(253,224,71,.9)';
  let seed = 42; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 130; i++) {
    const edge = rnd();
    const x = edge < 0.5 ? rnd() * W : (rnd() < 0.5 ? rnd() * B : W - rnd() * B);
    const y = edge < 0.5 ? (rnd() < 0.5 ? rnd() * B : H - rnd() * B) : rnd() * H;
    ctx.beginPath(); ctx.arc(x, y, 1.6 + rnd() * 2.2, 0, 7); ctx.fill();
  }
  stitches(ctx, 14, 14, W - 28, H - 28, '#ff2e9a', 6, [18, 11]);
  stitches(ctx, B - 16, B - 16, W - 2 * B + 32, H - 2 * B + 32, '#f5c518', 5, [15, 10]);
}
/** Flat quilt render. labels=true while filling (A-D / 1-4 tags). */
async function renderFlat(q, { size = 1600, labels = true } = {}) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const W = size, H = size, B = Math.round(size * 0.105);
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  drawBorder(ctx, W, H, B);
  const gx = B + (labels ? 54 : 8), gy = B + (labels ? 54 : 8);
  const gw = W - gx - B - 8, gh = H - gy - B - 8;
  const cell = gw / 4, cellH = gh / 4;
  for (let r = 0; r < 4; r++) for (let col = 0; col < 4; col++) {
    const sq = `${COLS[col]}${r + 1}`;
    const x = gx + col * cell, y = gy + r * cellH;
    const patch = q && q.patches ? q.patches[sq] : null;
    damask(ctx, x, y, cell, cellH);
    if (patch && patch.imageB64) {
      const img = await loadImage(Buffer.from(patch.imageB64, 'base64')).catch(() => null);
      if (img) {
        const pad = 16;
        const fit = containFit(img.width, img.height, cell - pad * 2, cellH - pad * 2);
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;
        ctx.fillStyle = '#111827';
        ctx.fillRect(x + pad + fit.x - 4, y + pad + fit.y - 4, fit.w + 8, fit.h + 8);
        ctx.restore();
        ctx.drawImage(img, x + pad + fit.x, y + pad + fit.y, fit.w, fit.h);
        // fabric weave over the art, light so signatures stay readable
        ctx.save(); ctx.globalAlpha = 0.05; ctx.fillStyle = '#000';
        for (let ly = y + pad + fit.y; ly < y + pad + fit.y + fit.h; ly += 4) ctx.fillRect(x + pad + fit.x, ly, fit.w, 1);
        ctx.restore();
      }
      stitches(ctx, x + 9, y + 9, cell - 18, cellH - 18, threadById(patch.thread)[2], 6, [15, 9]);
    }
  }
  // rope seams over the grid
  for (let i = 0; i <= 4; i++) {
    ropeLine(ctx, gx + i * cell, gy, gx + i * cell, gy + gh);
    ropeLine(ctx, gx, gy + i * cellH, gx + gw, gy + i * cellH);
  }
  if (labels) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tag = (x, y, t) => {
      ctx.save();
      ctx.fillStyle = '#e7c9a9'; ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(x - 27, y - 21, 54, 42, 9); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#451a03'; ctx.font = 'bold 30px sans-serif'; ctx.fillText(t, x, y + 1);
      ctx.restore();
    };
    for (let col = 0; col < 4; col++) tag(gx + col * cell + cell / 2, B + 24, COLS[col]);
    for (let r = 0; r < 4; r++) tag(B + 24, gy + r * cellH + cellH / 2, String(r + 1));
  }
  return c.toBuffer('image/png');
}

/** Finished quilt draped over a bayou cabin sofa (procedural scene,
 *  like the owner example): plank wall, swamp window, shelf + jars,
 *  lantern, worn leather sofa, rug. The flat quilt is slice-drawn
 *  with a wavy top + fold shading, fabric texture over everything. */
async function renderDraped(q, { width = 1600, height = 1200 } = {}) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const flat = await loadImage(await renderFlat(q, { size: 1400, labels: false }));
  const c = createCanvas(width, height), ctx = c.getContext('2d');
  // plank wall
  for (let x = 0; x < width; x += 92) {
    ctx.fillStyle = ['#4a3220', '#543824', '#3f2a1a', '#5b3d26'][(x / 92) % 4];
    ctx.fillRect(x, 0, 92, height);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(x, 0, 3, height);
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(x + 12 + i * 17, 0);
      ctx.bezierCurveTo(x + 8 + i * 17, height * 0.3, x + 18 + i * 17, height * 0.6, x + 12 + i * 17, height);
      ctx.stroke();
    }
  }
  const warm = ctx.createRadialGradient(width * 0.72, height * 0.3, 60, width * 0.72, height * 0.3, width * 0.75);
  warm.addColorStop(0, 'rgba(251,191,36,.30)'); warm.addColorStop(1, 'rgba(0,0,0,.28)');
  ctx.fillStyle = warm; ctx.fillRect(0, 0, width, height);
  // window with swamp view (left)
  const wx = 46, wy = 60, ww = 360, wh = 520;
  const sky = ctx.createLinearGradient(0, wy, 0, wy + wh);
  sky.addColorStop(0, '#bae6fd'); sky.addColorStop(0.55, '#fef3c7'); sky.addColorStop(1, '#166534');
  ctx.fillStyle = sky; ctx.fillRect(wx, wy, ww, wh);
  ctx.fillStyle = '#14532d';
  for (let i = 0; i < 7; i++) { // cypress silhouettes + moss
    const tx = wx + 24 + i * 50;
    ctx.fillRect(tx, wy + wh * 0.42, 9, wh * 0.58);
    ctx.beginPath(); ctx.ellipse(tx + 5, wy + wh * 0.40, 34, 52, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(101,163,13,.75)';
    for (let m = 0; m < 4; m++) ctx.fillRect(tx - 22 + m * 15, wy + wh * 0.44, 4, 66 + m * 13);
    ctx.fillStyle = '#14532d';
  }
  ctx.fillStyle = 'rgba(56,189,248,.45)'; ctx.fillRect(wx, wy + wh * 0.8, ww, wh * 0.2);
  ctx.strokeStyle = '#2d1a0e'; ctx.lineWidth = 16; ctx.strokeRect(wx, wy, ww, wh);
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh);
  ctx.moveTo(wx, wy + wh / 2); ctx.lineTo(wx + ww, wy + wh / 2); ctx.stroke();
  // shelf + jars + framed print (right)
  ctx.fillStyle = '#2d1a0e'; ctx.fillRect(width * 0.60, 238, width * 0.34, 18);
  for (let i = 0; i < 4; i++) {
    const jx = width * 0.63 + i * 96;
    ctx.fillStyle = 'rgba(254,243,199,.28)';
    ctx.beginPath(); ctx.roundRect(jx, 158, 58, 80, 10); ctx.fill();
    ctx.fillStyle = 'rgba(251,191,36,.85)';
    ctx.beginPath(); ctx.arc(jx + 29, 206, 11, 0, 7); ctx.fill();
    ctx.fillStyle = '#78350f'; ctx.fillRect(jx + 8, 148, 42, 12);
  }
  ctx.strokeStyle = '#1c0f06'; ctx.lineWidth = 12;
  ctx.strokeRect(width * 0.815, 52, 210, 160);
  ctx.fillStyle = '#d6c7a8'; ctx.fillRect(width * 0.815 + 8, 60, 194, 144);
  ctx.fillStyle = '#57534e';
  ctx.beginPath(); ctx.ellipse(width * 0.815 + 105, 150, 70, 34, 0, 0, 7); ctx.fill();
  // hanging plant
  ctx.strokeStyle = '#166534'; ctx.lineWidth = 5;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath(); ctx.moveTo(width * 0.55, 0);
    ctx.quadraticCurveTo(width * 0.55 + (i - 4) * 26, 120, width * 0.55 + (i - 4) * 38, 190 + (i % 3) * 42);
    ctx.stroke();
  }
  // floor + rug
  ctx.fillStyle = '#33200f'; ctx.fillRect(0, height - 150, width, 150);
  ctx.fillStyle = '#a68a5b';
  ctx.beginPath(); ctx.ellipse(width / 2, height - 62, width * 0.42, 74, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(69,26,3,.5)'; ctx.lineWidth = 3;
  for (let i = 1; i < 6; i++) {
    ctx.beginPath(); ctx.ellipse(width / 2, height - 62, width * 0.42 * (1 - i * 0.13), 74 * (1 - i * 0.13), 0, 0, 7); ctx.stroke();
  }
  // leather sofa
  const sofa = (x, y, w, h, r, col) => {
    ctx.save(); ctx.fillStyle = col;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    const sheen = ctx.createLinearGradient(x, y, x, y + h);
    sheen.addColorStop(0, 'rgba(255,255,255,.16)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,.35)');
    ctx.fillStyle = sheen; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    ctx.restore();
  };
  sofa(width * 0.10, height * 0.40, width * 0.80, height * 0.34, 70, '#5b3421'); // back
  sofa(width * 0.06, height * 0.52, width * 0.15, height * 0.40, 60, '#6b3f27'); // arms
  sofa(width * 0.79, height * 0.52, width * 0.15, height * 0.40, 60, '#6b3f27');
  sofa(width * 0.14, height * 0.72, width * 0.72, height * 0.20, 46, '#4e2c1b'); // seat base
  // side table + lantern (right)
  ctx.fillStyle = '#2d1a0e'; ctx.fillRect(width * 0.925, height * 0.62, 104, 16);
  ctx.fillRect(width * 0.955, height * 0.62, 16, height * 0.30);
  const lx = width * 0.925 + 52, ly = height * 0.50;
  const glow = ctx.createRadialGradient(lx, ly + 60, 8, lx, ly + 60, 190);
  glow.addColorStop(0, 'rgba(251,191,36,.75)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
  ctx.fillStyle = glow; ctx.fillRect(lx - 190, ly - 130, 380, 380);
  ctx.strokeStyle = '#111827'; ctx.lineWidth = 7;
  ctx.strokeRect(lx - 34, ly, 68, 118);
  ctx.beginPath(); ctx.arc(lx, ly - 12, 22, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.ellipse(lx, ly + 66, 15, 26, 0, 0, 7); ctx.fill();
  // the quilt, draped: vertical slices, wavy top, fold shading
  const qx = width * 0.185, qy = height * 0.315, qw = width * 0.63, qh = height * 0.665;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 46; ctx.shadowOffsetY = 26;
  ctx.fillStyle = '#1a0525';
  ctx.beginPath(); ctx.roundRect(qx, qy + 16, qw, qh, 36); ctx.fill();
  ctx.restore();
  const slices = 72;
  for (let i = 0; i < slices; i++) {
    const t = i / slices;
    const sx = (flat.width / slices) * i, sw = flat.width / slices + 1;
    const dx = qx + qw * t, dw = qw / slices + 1;
    const wave = Math.sin(t * Math.PI * 5.2) * 13 + Math.sin(t * Math.PI * 2) * 9;
    const sag = Math.sin(t * Math.PI) * 16; // middle hangs lower over the seat
    ctx.drawImage(flat, sx, 0, sw, flat.height, dx, qy + wave, dw, qh - wave * 0.4 + sag);
    const fold = 0.5 + 0.5 * Math.sin(t * Math.PI * 11 + 0.7);
    ctx.fillStyle = `rgba(0,0,0,${(fold * 0.20).toFixed(3)})`;
    ctx.fillRect(dx, qy + wave, dw, qh + sag);
    ctx.fillStyle = `rgba(255,240,200,${((1 - fold) * 0.10).toFixed(3)})`;
    ctx.fillRect(dx, qy + wave, dw, qh + sag);
  }
  // bottom fold-over corner (green backing peeking, like the example)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(qx + qw * 0.86, qy + qh * 0.98);
  ctx.lineTo(qx + qw * 1.005, qy + qh * 0.80);
  ctx.lineTo(qx + qw * 0.985, qy + qh * 1.0);
  ctx.closePath(); ctx.clip();
  ctx.fillStyle = '#14532d'; ctx.fillRect(qx + qw * 0.84, qy + qh * 0.78, qw * 0.18, qh * 0.24);
  ctx.strokeStyle = 'rgba(253,224,71,.5)'; ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(qx + qw * (0.88 + i * 0.02), qy + qh * (0.86 + (i % 3) * 0.05), 13, 0, 7); ctx.stroke(); }
  ctx.restore();
  // fabric texture over the whole quilt
  ctx.save(); ctx.globalAlpha = 0.05; ctx.fillStyle = '#000';
  for (let y = qy; y < qy + qh + 20; y += 4) ctx.fillRect(qx, y, qw, 1);
  ctx.globalAlpha = 0.035; ctx.fillStyle = '#fff';
  for (let x = qx; x < qx + qw; x += 4) ctx.fillRect(x, qy, 1, qh + 20);
  ctx.restore();
  return c.toBuffer('image/png');
}

/* ---------------- Discord payload / posting ---------------- */
function countLine(q) {
  const n = patchCount(q);
  return isComplete(q) ? `${n} of 16 patches stitched • Quilt complete` : `${n} of 16 patches stitched`;
}
async function quiltPayload(q) {
  const done = isComplete(q);
  const files = [], embeds = [];
  const main = done ? await renderDraped(q) : await renderFlat(q, { labels: true });
  files.push(new AttachmentBuilder(main, { name: done ? 'stitched-in-the-swamp-complete.png' : 'stitched-in-the-swamp.png' }));
  embeds.push(new EmbedBuilder().setColor(0xc026d3)
    .setTitle('🧵 Stitched in the Swamp')
    .setDescription(`Community Quilt No. ${q.number}\n**${countLine(q)}**`
      + (done ? '\nFinished and draped over the bayou cabin sofa. Full-size flat quilt below - every artist up close.'
        : '\nTap **Add Your Patch**, pick an open square and a thread colour, then post your art. Full artwork fits inside the patch - signatures stay visible. Every filled square earns **200 Swamp Bucks + 50 XP**.'))
    .setImage(`attachment://${files[0].name}`));
  if (done) {
    files.push(new AttachmentBuilder(await renderFlat(q, { labels: false }), { name: 'stitched-in-the-swamp-flat.png' }));
    embeds.push(new EmbedBuilder().setColor(0x166534)
      .setTitle('🖼️ Full-size flat quilt')
      .setImage('attachment://stitched-in-the-swamp-flat.png'));
  }
  const artists = SQUARES.filter(s => q.patches[s] && q.patches[s].username)
    .map(s => `${s} ${q.patches[s].username}`);
  if (artists.length) embeds[0].setFooter({ text: artists.join(' • ').slice(0, 2048) });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('quilt:add').setLabel('⬆️ Add Your Patch')
      .setStyle(ButtonStyle.Primary).setDisabled(done),
    new ButtonBuilder().setCustomId('quilt:flat').setLabel('🖼️ Full-size flat')
      .setStyle(ButtonStyle.Secondary));
  return { embeds, files, components: [row] };
}
/** Post or edit-in-place the pinned quilt message. Reposts + re-pins
 *  only if the saved message is gone. */
async function refreshQuiltMessage(ctx, guild, q) {
  const { channel: ch, error } = await panelPost.resolveChannel(guild, q.channelId, 'quilt');
  if (!ch || !ch.send) return { ok: false, reason: error || 'quilt channel not reachable' };
  const payload = await quiltPayload(q);
  if (q.messageId && ch.messages) {
    const old = await ch.messages.fetch(q.messageId).catch(() => null);
    if (old) {
      const edited = await old.edit({ ...payload, attachments: [] }).catch(e => ({ error: e }));
      if (edited && !edited.error) return { ok: true, message: edited, edited: true };
      if (edited && edited.error) console.warn(`[quilt] edit failed: ${panelPost.describeError(edited.error)}`);
    }
  }
  const msg = await ch.send(payload).catch(e => ({ error: e }));
  if (!msg || msg.error) return { ok: false, reason: panelPost.describeError(msg && msg.error) };
  q.messageId = msg.id; ctx.store.save();
  try { await msg.pin(); } catch { /* pin is best effort */ }
  return { ok: true, message: msg, edited: false };
}

/* ---------------- patch submission ---------------- */
/** Claim + stitch one patch. Reservation is synchronous (race-safe);
 *  image download fills it in, failure releases the square. */
async function submitPatch(ctx, guild, q, { user, member, square, thread, attachment, fetchImpl }) {
  const claim = claimSquare(q, square, {
    userId: user.id, username: user.username || user.id,
    thread: threadById(thread)[0], url: attachment && attachment.url,
    imageB64: null, at: Date.now(),
  });
  if (!claim.ok) return claim;
  ctx.store.save();
  try {
    const img = await fetchPatchImage(attachment, fetchImpl);
    q.patches[square].imageB64 = img.imageB64;
    q.patches[square].width = img.width; q.patches[square].height = img.height;
    if (isComplete(q)) { q.complete = true; q.completedAt = Date.now(); }
    ctx.store.save();
  } catch (e) {
    delete q.patches[square]; ctx.store.save();
    return { ok: false, reason: 'image', error: e.message, open: openSquares(q) };
  }
  // Reward: 200 Swamp Bucks + 50 XP once per member per quilt per
  // square. Admin removal never claws back, and re-adding the same
  // square on the same quilt pays nothing again (no farming).
  if (!Array.isArray(q.rewarded)) q.rewarded = [];
  const rewardKey = `${q.number}:${square}:${user.id}`;
  let reward = null;
  if (!q.rewarded.includes(rewardKey)) {
    q.rewarded.push(rewardKey);
    const rec = ctx.store.user ? ctx.store.user(user.id) : null;
    if (rec) {
      if (ctx.bucksBridge && ctx.bucksBridge.adjust)
        await ctx.bucksBridge.adjust(rec, PATCH_BUCKS, `quilt patch ${square}`);
      else rec.swampBucks = (rec.swampBucks || 0) + PATCH_BUCKS;
      if (ctx.grantXp) await ctx.grantXp({ user, member: member || null, channelId: q.channelId }, PATCH_XP);
      else rec.xp = (rec.xp || 0) + PATCH_XP;
    }
    reward = { bucks: PATCH_BUCKS, xp: PATCH_XP };
    ctx.store.save();
  }
  const posted = await refreshQuiltMessage(ctx, guild, q);
  return { ok: true, complete: isComplete(q), posted, reward };
}
function openList(q) { const o = openSquares(q); return o.length ? o.join(', ') : 'none - quilt is full'; }

async function handleQuiltCommand(ctx, interaction) {
  const eph = (content, extra = {}) => interaction.reply({ content, ephemeral: true, ...extra });
  const sub = interaction.options.getSubcommand();
  const channelId = interaction.channelId;
  const staff = !!(ctx.isAdmin || ctx.isMod);
  if (sub === 'start' || sub === 'reset') {
    if (!staff) return eph('Admins only - starting a quilt is crown business.');
    const quilts = quiltsOf(ctx);
    const existing = quilts[channelId];
    if (sub === 'start' && existing && !isComplete(existing)) {
      const r = await refreshQuiltMessage(ctx, interaction.guild, existing);
      return eph(r.ok
        ? `🧵 Community Quilt No. ${existing.number} is already running here (${countLine(existing)}) - refreshed the pinned post in place. \`/quilt reset\` starts a fresh one.`
        : `🧵 Quilt No. ${existing.number} is already running here but I could not post: ${r.reason}`);
    }
    const number = (ctx.store.data.quiltSeq = (ctx.store.data.quiltSeq || 0) + 1);
    const q = { channelId, messageId: null, number, startedBy: interaction.user.id,
      startedAt: Date.now(), complete: false, patches: {} };
    quilts[channelId] = q; ctx.store.save();
    const r = await refreshQuiltMessage(ctx, interaction.guild, q);
    return eph(r.ok
      ? `🧵 **Stitched in the Swamp** - Community Quilt No. ${number} posted + pinned. Members tap **Add Your Patch**.`
      : `Could not post the quilt here: ${r.reason}`);
  }
  const q = quiltIn(ctx, channelId);
  if (sub === 'view') {
    if (!q) return eph('No quilt running in this channel yet. An admin starts one with `/quilt start`.');
    const kind = interaction.options.getString('style') || (isComplete(q) ? 'draped' : 'flat');
    const buf = kind === 'draped' && isComplete(q) ? await renderDraped(q)
      : await renderFlat(q, { labels: !isComplete(q) });
    return eph(`🧵 Community Quilt No. ${q.number} - ${countLine(q)}`, {
      files: [new AttachmentBuilder(buf, { name: `quilt-${kind}.png` })] });
  }
  if (sub === 'remove') {
    if (!staff) return eph('Admins only - unpicking patches is crown business.');
    if (!q) return eph('No quilt running in this channel.');
    const square = interaction.options.getString('square');
    if (!q.patches[square]) return eph(`Square ${square} is already open.`);
    delete q.patches[square]; q.complete = false; ctx.store.save();
    const r = await refreshQuiltMessage(ctx, interaction.guild, q);
    return eph(`🧵 Patch ${square} unpicked. ${countLine(q)}.${r.ok ? '' : ` (pinned post: ${r.reason})`}`);
  }
  if (sub === 'add') {
    if (!q) return eph('No quilt running in this channel yet. An admin starts one with `/quilt start`.');
    if (isComplete(q)) return eph('🧵 This quilt is complete - 16 of 16. An admin can `/quilt reset` for the next one.');
    const attachment = interaction.options.getAttachment('image');
    const square = interaction.options.getString('square');
    const thread = interaction.options.getString('thread') || 'hot-pink';
    const bad = validateUpload(attachment);
    if (bad) return eph(`🧵 ${bad}.`);
    await interaction.deferReply({ ephemeral: true });
    const r = await submitPatch(ctx, interaction.guild, q,
      { user: interaction.user, member: interaction.member, square, thread, attachment });
    if (!r.ok && r.reason === 'taken')
      return interaction.editReply(`🧵 Square **${square}** was just taken. Open squares: **${openList(q)}** - run \`/quilt add\` again with one of those.`);
    if (!r.ok) return interaction.editReply(`🧵 Could not stitch that in: ${r.error || r.reason}. Square ${square} is still open.`);
    const pay = r.reward ? ` **+${r.reward.bucks} Swamp Bucks +${r.reward.xp} XP** for filling your square.` : '';
    return interaction.editReply(r.complete
      ? `🧵🎉 **That was the 16th patch - quilt complete!**${pay} The finished blanket is draped on the pinned post, full-size flat underneath.`
      : `🧵 Stitched in at **${square}** with ${threadById(thread)[1]} thread.${pay} ${countLine(q)} - watch the pinned quilt grow.`);
  }
  return eph('Unknown quilt move.');
}

/* ---------------- button flow ---------------- */
function squareSelect(q) {
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId('quilt:square').setPlaceholder('Choose an open square')
    .addOptions(openSquares(q).map(s => ({ label: `Square ${s}`, value: s }))));
}
function threadSelect() {
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId('quilt:thread').setPlaceholder('Thread colour')
    .addOptions(THREADS.map(([id, label]) => ({ label, value: id }))));
}
async function handleQuiltComponent(ctx, interaction) {
  const id = interaction.customId || '';
  const q = quiltIn(ctx, interaction.channelId);
  const eph = (content, extra = {}) => interaction.reply({ content, ephemeral: true, ...extra });
  if (!q) return eph('No quilt running in this channel anymore.');
  if (id === 'quilt:flat') {
    const buf = await renderFlat(q, { labels: !isComplete(q) });
    return eph(`🧵 Community Quilt No. ${q.number} - ${countLine(q)} (full-size flat)`, {
      files: [new AttachmentBuilder(buf, { name: 'stitched-in-the-swamp-flat.png' })] });
  }
  if (id === 'quilt:add') {
    if (isComplete(q)) return eph('🧵 This quilt is complete - 16 of 16.');
    return eph('🧵 **Add your patch**\n1. Pick an open square\n2. Pick a thread colour\n3. Post your artwork (PNG, JPG or WebP) right here in this channel - I will stitch it in and tidy the upload away.\nFull artwork fits inside the patch, signatures and edges visible.',
      { components: [squareSelect(q)] });
  }
  if (id === 'quilt:square') {
    const square = interaction.values && interaction.values[0];
    if (!openSquares(q).includes(square))
      return interaction.update({ content: `🧵 Square **${square}** was just taken. Open squares: **${openList(q)}** - pick another:`,
        components: openSquares(q).length ? [squareSelect(q)] : [] });
    pending.set(`${interaction.channelId}:${interaction.user.id}`,
      { square, thread: null, expiresAt: Date.now() + PENDING_MS });
    return interaction.update({ content: `🧵 Square **${square}** held for you. Now pick your thread colour:`,
      components: [threadSelect()] });
  }
  if (id === 'quilt:thread') {
    const key = `${interaction.channelId}:${interaction.user.id}`;
    const p = pending.get(key);
    if (!p) return interaction.update({ content: '🧵 That patch pick expired - tap **Add Your Patch** on the pinned quilt to start again.', components: [] });
    p.thread = interaction.values && interaction.values[0];
    p.expiresAt = Date.now() + PENDING_MS;
    return interaction.update({
      content: `🧵 **${p.square}** + ${threadById(p.thread)[1]} thread. Now **post your artwork as an image attachment in this channel** (PNG, JPG or WebP, from your phone or computer) within 10 minutes and I will stitch it straight into the pinned quilt. Prefer one step? \`/quilt add\` does it all at once.`,
      components: [] });
  }
  return undefined;
}
/** Member posted an image after the button flow: stitch it in, tidy
 *  the upload message away (best effort), confirm privately-ish via
 *  reaction only - no channel spam, no DM. Returns true if consumed. */
async function handleQuiltMessage(ctx, message) {
  const key = `${message.channelId}:${message.author.id}`;
  const p = pending.get(key);
  if (!p) return false;
  if (p.expiresAt < Date.now()) { pending.delete(key); return false; }
  const att = message.attachments && message.attachments.first
    ? message.attachments.first() : null;
  if (!att) return false;
  const q = quiltIn(ctx, message.channelId);
  if (!q || isComplete(q)) { pending.delete(key); return false; }
  pending.delete(key);
  const r = await submitPatch(ctx, message.guild, q,
    { user: message.author, member: message.member, square: p.square, thread: p.thread || 'hot-pink', attachment: att });
  if (r.ok) {
    try { await message.delete(); } catch { /* keep clean only if perms allow */ }
    const pay = r.reward ? ` +${r.reward.bucks} Swamp Bucks +${r.reward.xp} XP.` : '';
    await message.channel.send({ allowedMentions: { parse: [] },
      content: r.complete
        ? `🧵🎉 **16th patch stitched by ${message.author.username} - quilt complete!**${pay} See the finished blanket on the pinned post.`
        : `🧵 Patch **${p.square}** stitched by ${message.author.username}.${pay} ${countLine(q)}.` }).catch(() => {});
  } else if (r.reason === 'taken') {
    // square went while they uploaded: re-arm so they can pick another
    pending.set(key, { square: null, thread: p.thread, expiresAt: Date.now() + PENDING_MS });
    await message.reply(`🧵 Square **${p.square}** was just taken by someone faster. Open squares: **${openList(q)}** - tap **Add Your Patch** on the pinned quilt, pick one, then post your art again.`).catch(() => {});
  } else {
    await message.reply(`🧵 Could not stitch that in: ${r.error || r.reason}. Tap **Add Your Patch** and try again.`).catch(() => {});
  }
  return true;
}
module.exports = {
  SQUARES, THREADS, PATCH_BUCKS, PATCH_XP, threadById, MAX_UPLOAD, pending,
  quiltsOf, quiltIn, patchCount, openSquares, isComplete, claimSquare,
  containFit, validateUpload, fetchPatchImage,
  renderFlat, renderDraped, countLine, quiltPayload, refreshQuiltMessage,
  submitPatch, handleQuiltCommand, handleQuiltComponent, handleQuiltMessage,
};
