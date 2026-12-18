'use strict';
/**
 * /pet commands (owner 2026-12-18) - additive only.
 * list / view / watch / habits / journal / call / visit for EVERY pet
 * species in src/pets.js (gator, firefly, frog), not just the gator.
 * Activity follows Halifax time of day. Habits are discovered by
 * watching: first sighting unlocks the habit, repeats count up
 * ("Seen twice · Usually at dusk") with a Watch Again button.
 * Watch = looping GIF animated from the pet's existing art (the
 * owner's sent Moss hatchling art for a gator at dusk), gentle
 * pan/zoom + fireflies/sparkles, one-line caption.
 * Persisted on the pet record: pet.watch { habits, journal,
 * lastSightingAt, lastMood, lastActivity, care }. Nothing else touched.
 * Care (owner 2026-12-18): feed/wash/play/sleep buttons + subs, each a
 * looping GIF (feed = food bowl, pet eating from it). Free care - the
 * existing /profile pet feed is free and only stamps pet.fedAt, which
 * /pet feed also stamps (no double charge, no items).
 * All replies ephemeral - no channel posts, no DMs, no spam.
 * Activity/habit/caption/call lines are builder-written (flagged).
 */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, UserSelectMenuBuilder } = require('discord.js');
const panelPost = require('./panelpost');
const petsLib = require('./pets');
const { encodeGif } = require('./carousel');

const JOURNAL_CAP = 50;
const MOSS_ART = path.join(__dirname, '..', 'assets', 'pets', 'moss-watch.jpg');

/* species -> time of day -> habit/activity (builder-written lines) */
const ACTIVITIES = {
  gator: {
    dawn: { id: 'dawn-patrol', habit: 'Dawn Patrol', caption: '{name} slides off the bank for a slow dawn patrol.', journal: '{name} slid into the mist for a dawn patrol.', call: 'Two eyes and a snout rise from the water. {name} heard you.' },
    day: { id: 'log-basker', habit: 'Log Basker', caption: '{name} basks on a warm log, tail curled in the sun.', journal: '{name} claimed the sunniest log in the swamp.', call: '{name} lifts one eyelid, considers you, and stays basking.' },
    dusk: { id: 'firefly-watcher', habit: 'Firefly Watcher', caption: 'Watches fireflies from his favorite log at dusk.', journal: '{name} climbed onto the log when the fireflies came out.', call: '{name} turns from the fireflies just long enough to blink at you.' },
    night: { id: 'night-drifter', habit: 'Night Drifter', caption: '{name} drifts half-sunk under the moon, only eyes above water.', journal: '{name} drifted past with just eyes above the black water.', call: 'Just eyes rise above the water. {name} is resting, but listening.' },
  },
  firefly: {
    dawn: { id: 'last-blink', habit: 'Last Blink', caption: '{name} gives one last blink before the sun takes over.', journal: '{name} blinked out as the sky went gold.', call: 'A sleepy double-blink answers you from the reeds.' },
    day: { id: 'shade-napper', habit: 'Shade Napper', caption: '{name} naps in the shade of a cypress knee, light off.', journal: '{name} was found napping in the cool shade.', call: 'A faint flicker from the shade - {name} is resting.' },
    dusk: { id: 'first-light', habit: 'First Light', caption: '{name} is first to light up as the swamp goes purple.', journal: '{name} lit up first when dusk settled in.', call: '{name} loops a bright hello around your head.' },
    night: { id: 'lantern-dance', habit: 'Lantern Dance', caption: '{name} dances slow circles over the black water.', journal: '{name} danced lantern circles over the water.', call: '{name} pulses twice and drifts closer, glowing.' },
  },
  frog: {
    dawn: { id: 'mist-singer', habit: 'Mist Singer', caption: '{name} sings one low note into the morning mist.', journal: '{name} sang to the mist at first light.', call: 'One soft ribbit rolls out of the mist.' },
    day: { id: 'lily-throne', habit: 'Lily Throne', caption: '{name} holds court from the biggest lily pad.', journal: '{name} held court from the lily pad throne.', call: '{name} inflates proudly and ribbits at you.' },
    dusk: { id: 'chorus-leader', habit: 'Chorus Leader', caption: '{name} starts the evening chorus from the reeds.', journal: '{name} kicked off the dusk chorus.', call: '{name} answers with the first note of the chorus.' },
    night: { id: 'moon-bather', habit: 'Moon Bather', caption: '{name} sits still in a patch of moonlight on the water.', journal: '{name} was spotted moon-bathing, perfectly still.', call: 'Two round eyes gleam in the moonlight. {name} is resting.' },
  },
};
const TOD_LABEL = { dawn: 'at dawn', day: 'by day', dusk: 'at dusk', night: 'at night' };

/* care actions (builder-written captions, flagged) */
const CARE = {
  feed: { label: '🍖 Feed', mood: 'eating', journal: 'You filled the bowl and {name} ate every bite.',
    effects: { hunger: -45, happiness: 8 },
    captions: { gator: '{name} chomps happily from the food bowl.', firefly: '{name} sips sweet nectar from the little bowl.', frog: '{name} snaps up dinner from the food bowl.' } },
  wash: { label: '🫧 Wash', mood: 'happy', journal: 'You washed {name} until the bubbles popped.',
    effects: { cleanliness: 50, happiness: 5 },
    captions: { gator: '{name} gets bubbly, then rinsed under the shower.', firefly: '{name} sparkles through bubbles, then a gentle shower.', frog: '{name} soaks in foam, then showers it all off.' } },
  play: { label: '🎾 Play', mood: 'happy', journal: 'You threw raw meat and {name} raced the track to fetch it.',
    effects: { happiness: 35, energy: -15, hunger: 10 },
    captions: { gator: '{name} races the track to fetch the raw meat.', firefly: '{name} zooms down the track after the raw meat.', frog: '{name} hops the straight track to fetch the meat.' } },
  sleep: { label: '🌙 Sleep', mood: 'sleeping', journal: 'You tucked {name} into its pet bed for the night.',
    effects: { energy: 55, happiness: 5, hunger: 5 },
    captions: { gator: '{name} curls up in its pet bed, dreaming of fireflies.', firefly: '{name} curls up in its pet bed, light dimming low.', frog: '{name} curls up in its pet bed, throat puffing slow.' } },
};
const CARE_IDS = Object.keys(CARE);

function halifaxHour(now = Date.now()) {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax', hour: 'numeric', hourCycle: 'h23' }).format(new Date(now)));
}
function timeOfDay(now = Date.now()) {
  const h = halifaxHour(now);
  if (h >= 5 && h < 8) return 'dawn';
  if (h >= 8 && h < 17) return 'day';
  if (h >= 17 && h < 21) return 'dusk';
  return 'night';
}
function activityFor(speciesId, tod) {
  const set = ACTIVITIES[speciesId] || ACTIVITIES.gator;
  return { tod, ...(set[tod] || set.day) };
}
function fill(text, name) { return String(text).replaceAll('{name}', name); }
function seenWord(n) { return n === 1 ? 'Seen once' : n === 2 ? 'Seen twice' : `Seen ${n} times`; }

function ensureWatch(pet, now = Date.now()) {
  if (!pet.watch || typeof pet.watch !== 'object') pet.watch = {};
  const w = pet.watch;
  if (!w.habits || typeof w.habits !== 'object') w.habits = {};
  if (!Array.isArray(w.journal)) w.journal = [];
  if (!w.care || typeof w.care !== 'object') w.care = {};
  const c = w.care;
  for (const [k, d] of [['hunger', 40], ['cleanliness', 70], ['happiness', 70], ['energy', 80]]) {
    if (!Number.isFinite(c[k])) c[k] = d;
  }
  if (!Number.isFinite(c.updatedAt)) c.updatedAt = now;
  return w;
}
const clampStat = (n) => Math.max(0, Math.min(100, Math.round(n)));
/** Care stats with gentle time decay applied (hunger rises, rest fall). */
function careStats(pet, now = Date.now()) {
  const c = ensureWatch(pet, now).care;
  const hours = Math.max(0, (now - c.updatedAt) / 3600000);
  if (hours > 0) {
    c.hunger = clampStat(c.hunger + hours * 4);
    c.cleanliness = clampStat(c.cleanliness - hours * 2);
    c.happiness = clampStat(c.happiness - hours * 1.5);
    c.energy = clampStat(c.energy - hours * 3);
    c.updatedAt = now;
  }
  return c;
}
function careLine(pet, now = Date.now()) {
  const c = careStats(pet, now);
  const bar = (n) => '▰'.repeat(Math.round(n / 20)) + '▱'.repeat(5 - Math.round(n / 20));
  return `🍖 Hunger ${bar(c.hunger)} · 🫧 Clean ${bar(c.cleanliness)}\n💚 Happy ${bar(c.happiness)} · ⚡ Energy ${bar(c.energy)}`;
}
/** Apply one care action: stats (capped), mood, journal, sighting. */
function applyCare(pet, careId, now = Date.now()) {
  const care = CARE[careId];
  if (!care) return null;
  const w = ensureWatch(pet, now);
  const c = careStats(pet, now);
  for (const [k, d] of Object.entries(care.effects)) c[k] = clampStat(c[k] + d);
  c.updatedAt = now;
  if (careId === 'feed') pet.fedAt = now; // same free stamp as /profile pet feed
  w.journal.push({ at: now, habit: `care-${careId}`, text: fill(care.journal, pet.name) });
  if (w.journal.length > JOURNAL_CAP) w.journal = w.journal.slice(-JOURNAL_CAP);
  w.lastSightingAt = now;
  w.lastActivity = `care-${careId}`;
  w.lastMood = care.mood;
  return c;
}
/** Record a sighting: unlock/count the habit, journal it, stamp mood. */
function recordSighting(pet, act, now = Date.now(), mood = null) {
  const w = ensureWatch(pet);
  const h = w.habits[act.id] || { count: 0, firstAt: now, lastAt: 0, tod: act.tod, name: act.habit };
  h.count += 1; h.lastAt = now; h.tod = act.tod; h.name = act.habit;
  w.habits[act.id] = h;
  w.journal.push({ at: now, habit: act.id, text: fill(act.journal, pet.name) });
  if (w.journal.length > JOURNAL_CAP) w.journal = w.journal.slice(-JOURNAL_CAP);
  w.lastSightingAt = now;
  w.lastActivity = act.id;
  if (mood) w.lastMood = mood;
  return { habit: h, unlocked: h.count === 1 };
}
function fmtWhen(at) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(at));
}

/* ---------------- watch GIF (existing art, animated) ---------------- */
const gifCache = new Map();
async function watchGif(pet, act, mood = 'happy') {
  const key = `${pet.species}:${act.id}:${mood}`;
  if (gifCache.has(key)) return gifCache.get(key);
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const W = 480, H = 320, BAR = 44;
  const useMoss = pet.species === 'gator' && act.id === 'firefly-watcher' && fs.existsSync(MOSS_ART);
  const art = useMoss ? await loadImage(fs.readFileSync(MOSS_ART)) : null;
  const sprite = useMoss ? null : await loadImage(fs.readFileSync(petsLib.petSpritePath(pet.species, mood)));
  const habitat = useMoss ? null : await loadImage(fs.readFileSync(petsLib.habitatPath('bayou', act.tod))).catch(() => null);
  const sky = { dawn: ['#2b1a3a', '#7a3b2e'], day: ['#173d2a', '#2e6b46'], dusk: ['#1d1030', '#5a2a4a'], night: ['#060a1c', '#10203a'] }[act.tod];
  const frames = [];
  const N = 10;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const canvas = createCanvas(W, H);
    const c = canvas.getContext('2d');
    if (art) {
      // gentle pan/zoom over the sent Moss art
      const scale = Math.max(W / art.width, (H - BAR) / art.height) * (1.04 + 0.05 * Math.sin(t * Math.PI * 2));
      const dw = art.width * scale, dh = art.height * scale;
      const dx = (W - dw) / 2 + Math.sin(t * Math.PI * 2) * 10;
      const dy = ((H - BAR) - dh) / 2;
      c.drawImage(art, dx, dy, dw, dh);
    } else {
      const grad = c.createLinearGradient(0, 0, 0, H - BAR);
      grad.addColorStop(0, sky[0]); grad.addColorStop(1, sky[1]);
      c.fillStyle = grad; c.fillRect(0, 0, W, H - BAR);
      if (habitat) c.drawImage(habitat, 0, H - BAR - 90, W, 90);
      c.imageSmoothingEnabled = false;
      const size = 170;
      const bob = Math.sin(t * Math.PI * 2) * 8;
      const drift = Math.sin(t * Math.PI * 2) * 26;
      c.drawImage(sprite, W / 2 - size / 2 + drift, H - BAR - size - 26 + bob, size, size);
      c.imageSmoothingEnabled = true;
    }
    // fireflies / sparkles drifting (deterministic per frame)
    for (let f = 0; f < 16; f++) {
      const fx = ((f * 97 + i * (7 + f % 5)) % W);
      const fy = 24 + ((f * 53 + Math.round(Math.sin(t * Math.PI * 2 + f) * 14) + 200) % (H - BAR - 50));
      const glow = 0.35 + 0.65 * Math.abs(Math.sin(t * Math.PI * 2 + f * 1.7));
      c.fillStyle = `rgba(255,236,150,${glow.toFixed(2)})`;
      c.beginPath(); c.arc(fx, fy, 2.4, 0, Math.PI * 2); c.fill();
    }
    // caption bar
    c.fillStyle = '#0d2018'; c.fillRect(0, H - BAR, W, BAR);
    c.fillStyle = '#f5e9c9'; c.font = '600 17px sans-serif'; c.textAlign = 'left';
    const sp = petsLib.speciesById(pet.species);
    c.fillText(`${pet.name}  /  ${(sp ? sp.name : pet.species).toUpperCase()}`, 14, H - BAR + 19);
    c.fillStyle = '#cfe3c8'; c.font = '15px sans-serif';
    c.fillText(fill(act.caption, pet.name).slice(0, 64), 14, H - BAR + 38);
    frames.push({ data: c.getImageData(0, 0, W, H).data, delay: 50 }); // 10 x 0.5s = 5s loop
  }
  const gif = encodeGif(W, H, frames);
  if (gifCache.size > 24) gifCache.clear();
  gifCache.set(key, gif);
  return gif;
}

/* ---------------- care GIFs (drawn overlay scenes) ---------------- */
async function careGif(pet, careId) {
  const care = CARE[careId];
  const key = `care:${pet.species}:${careId}`;
  if (gifCache.has(key)) return gifCache.get(key);
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const W = 480, H = 320, BAR = 44, sceneH = H - BAR;
  const tod = careId === 'sleep' ? 'night' : timeOfDay();
  const sprite = await loadImage(fs.readFileSync(petsLib.petSpritePath(pet.species, care.mood)));
  const habitat = await loadImage(fs.readFileSync(petsLib.habitatPath('bayou', tod))).catch(() => null);
  const sky = { dawn: ['#2b1a3a', '#7a3b2e'], day: ['#173d2a', '#2e6b46'], dusk: ['#1d1030', '#5a2a4a'], night: ['#060a1c', '#10203a'] }[tod];
  const frames = [];
  const N = 10;
  for (let i = 0; i < N; i++) {
    const t = i / N, ph = t * Math.PI * 2;
    const canvas = createCanvas(W, H);
    const c = canvas.getContext('2d');
    const grad = c.createLinearGradient(0, 0, 0, sceneH);
    grad.addColorStop(0, sky[0]); grad.addColorStop(1, sky[1]);
    c.fillStyle = grad; c.fillRect(0, 0, W, sceneH);
    if (habitat) c.drawImage(habitat, 0, sceneH - 90, W, 90);
    // pet position/size per care scene
    let size = 170, px = W / 2 - size / 2, py = sceneH - size - 26;
    if (careId === 'feed') { // dips toward the bowl in front
      const dip = Math.max(0, Math.sin(ph));
      px += dip * 34; py += dip * 26;
    } else if (careId === 'wash') { px += Math.sin(ph * 4) * 7; py += Math.abs(Math.sin(ph * 2)) * -8; }
    else if (careId === 'play') { // straight race track: run left -> finish line
      size = 128; px = 6 + t * (W - size - 66); py = sceneH - size - 30 - Math.abs(Math.sin(ph * 5)) * 16;
    }
    else if (careId === 'sleep') { // curled up small in the pet bed
      size = 132 + Math.sin(ph) * 5; px = W / 2 - size / 2; py = sceneH - size - 34;
    }
    if (careId === 'sleep') {
      // pet bed: cushion base + raised rim behind the curled pet
      c.fillStyle = '#4a2c5a'; c.beginPath(); c.ellipse(W / 2, sceneH - 40, 158, 42, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#6b4182'; c.beginPath(); c.ellipse(W / 2, sceneH - 48, 146, 36, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#8a5aa8'; c.beginPath(); c.ellipse(W / 2, sceneH - 52, 118, 27, 0, 0, Math.PI * 2); c.fill();
    }
    if (careId === 'play') {
      // straight race track with lanes + checkered finish line
      c.fillStyle = '#7a4a2e'; c.fillRect(0, sceneH - 58, W, 58);
      c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 3; c.setLineDash([16, 12]);
      for (const ly of [sceneH - 40, sceneH - 18]) { c.beginPath(); c.moveTo(0, ly); c.lineTo(W, ly); c.stroke(); }
      c.setLineDash([]);
      for (let r = 0; r < 6; r++) for (let q = 0; q < 2; q++) {
        c.fillStyle = (r + q) % 2 ? '#111' : '#fff';
        c.fillRect(W - 44 + q * 14, sceneH - 58 + r * 10, 14, 10);
      }
      // raw meat waiting past the finish line (fetch target)
      const mx = W - 26, my = sceneH - 78;
      c.fillStyle = '#b03040'; c.beginPath(); c.ellipse(mx, my, 24, 15, -0.4, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#d86070'; c.beginPath(); c.ellipse(mx - 3, my - 3, 15, 9, -0.4, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#f3e2c7'; c.beginPath(); c.arc(mx + 20, my - 10, 6, 0, Math.PI * 2); c.fill();
      c.fillRect(mx + 8, my - 13, 13, 6);
    }
    c.imageSmoothingEnabled = false;
    if (careId === 'sleep') { // slight curl tilt
      c.save(); c.translate(px + size / 2, py + size / 2); c.rotate(-0.14);
      c.drawImage(sprite, -size / 2, -size / 2, size, size); c.restore();
    } else c.drawImage(sprite, px, py, size, size);
    c.imageSmoothingEnabled = true;
    const cx = px + size / 2, cy = py + size / 2;
    if (careId === 'feed') {
      // food bowl in front of the pet, food disappearing as it eats
      const bx = W / 2 + 118, by = sceneH - 34;
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(bx, by + 16, 62, 10, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#8a4b2a'; c.beginPath(); c.ellipse(bx, by, 60, 17, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#c97b3f'; c.beginPath(); c.ellipse(bx, by - 3, 54, 14, 0, 0, Math.PI * 2); c.fill();
      const bites = 7 - Math.floor(t * 6); // food pieces vanish over the loop
      c.fillStyle = '#e8b34b';
      for (let f = 0; f < bites; f++) {
        c.beginPath(); c.arc(bx - 34 + (f % 4) * 21, by - 8 - Math.floor(f / 4) * 9, 8, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = '#6e3a1e'; c.beginPath(); c.ellipse(bx, by + 8, 46, 13, 0, 0, Math.PI); c.fill();
      // hearts float up
      c.fillStyle = 'rgba(255,120,160,0.9)'; c.font = '20px sans-serif'; c.textAlign = 'center';
      for (let f = 0; f < 3; f++) {
        const hy = cy - 60 - ((i * 9 + f * 34) % 70);
        c.fillText('♥', cx + 44 + f * 26 + Math.sin(ph + f) * 6, hy);
      }
    } else if (careId === 'wash') {
      if (t < 0.5) {
        // first: bubbles and foam all over the pet
        c.fillStyle = 'rgba(240,250,255,0.95)';
        for (let f = 0; f < 12; f++) {
          const fx = cx - 66 + (f % 5) * 32 + Math.sin(ph * 2 + f) * 4;
          const fy = py + 22 + Math.floor(f / 5) * 38;
          c.beginPath(); c.arc(fx, fy, 14 - (f % 3) * 3, 0, Math.PI * 2); c.fill();
        }
        c.strokeStyle = 'rgba(190,230,255,0.9)'; c.lineWidth = 2;
        for (let f = 0; f < 16; f++) {
          const fx = ((f * 83 + i * 5) % W);
          const fy = sceneH - 20 - ((i * 16 + f * 29) % (sceneH - 60));
          c.beginPath(); c.arc(fx, fy, 4 + (f % 4) * 2.4, 0, Math.PI * 2); c.stroke();
        }
      } else {
        // then: water shower rinses the foam away
        const rinse = (t - 0.5) * 2;
        c.strokeStyle = '#9fb6c4'; c.lineWidth = 8;
        c.beginPath(); c.moveTo(cx, 0); c.lineTo(cx, 30); c.stroke();
        c.fillStyle = '#c7d8e2'; c.beginPath();
        c.moveTo(cx - 44, 52); c.lineTo(cx + 44, 52); c.lineTo(cx + 18, 28); c.lineTo(cx - 18, 28); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(140,205,255,0.85)'; c.lineWidth = 3;
        for (let f = 0; f < 11; f++) {
          const fx = cx - 52 + f * 10.5;
          const off = (i * 22 + f * 13) % 34;
          for (let d = 0; d < 4; d++) {
            const fy = 58 + off + d * 42;
            if (fy < py + size - 6) { c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx - 3, fy + 20); c.stroke(); }
          }
        }
        c.fillStyle = 'rgba(240,250,255,0.9)';
        const left = Math.round(9 * (1 - rinse));
        for (let f = 0; f < left; f++) {
          c.beginPath(); c.arc(cx - 58 + (f % 5) * 29, py + 30 + Math.floor(f / 5) * 36, 11, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = 'rgba(160,215,255,0.95)';
        for (let f = 0; f < 10; f++) {
          const a = ph * 3 + f * 0.63;
          c.beginPath(); c.arc(cx + Math.cos(a) * 92, sceneH - 22 + Math.sin(a) * 10, 3, 0, Math.PI * 2); c.fill();
        }
      }
    } else if (careId === 'play') {
      c.fillStyle = 'rgba(230,205,170,0.75)';
      for (let f = 0; f < 5; f++) {
        c.beginPath(); c.arc(px + 8 - f * 13, sceneH - 30 - (f % 2) * 9, 6 + f * 2, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = 'rgba(255,236,150,0.9)';
      for (let f = 0; f < 8; f++) {
        c.beginPath(); c.arc(((f * 97 + i * 23) % W), 26 + ((f * 41) % 80), 2.4, 0, Math.PI * 2); c.fill();
      }
      if (t > 0.82) {
        c.fillStyle = 'rgba(255,120,160,0.95)'; c.font = '22px sans-serif'; c.textAlign = 'center';
        c.fillText('♥', W - 30, sceneH - 112); c.fillText('♥', W - 58, sceneH - 96);
      }
    } else if (careId === 'sleep') {
      // blanket tucked over the curled pet in its bed
      c.fillStyle = '#2e6b46';
      c.beginPath(); c.ellipse(cx, py + size - 26, 84, 34, 0, 0, Math.PI); c.fill();
      c.fillStyle = '#3f8a5c';
      c.beginPath(); c.ellipse(cx, py + size - 30, 84, 30, 0, 0, Math.PI); c.fill();
      c.fillStyle = 'rgba(4,6,24,0.38)'; c.fillRect(0, 0, W, sceneH);
      c.fillStyle = '#f7e7a8'; c.beginPath(); c.arc(W - 66, 52, 26, 0, Math.PI * 2); c.fill();
      c.fillStyle = sky[0]; c.beginPath(); c.arc(W - 50, 44, 22, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,220,0.9)';
      for (let f = 0; f < 22; f++) {
        c.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(ph + f * 1.9));
        c.beginPath(); c.arc((f * 89) % W, 18 + ((f * 47) % 110), 1.8, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;
      c.fillStyle = '#cfe3ff'; c.textAlign = 'center';
      for (let f = 0; f < 3; f++) {
        const rise = (i * 8 + f * 30) % 84;
        c.font = `700 ${15 + f * 7 + Math.floor(rise / 14)}px sans-serif`;
        c.fillText('Z', cx + 66 + rise * 0.35, cy - 52 - rise);
      }
    }
    // caption bar
    c.fillStyle = '#0d2018'; c.fillRect(0, H - BAR, W, BAR);
    c.fillStyle = '#f5e9c9'; c.font = '600 17px sans-serif'; c.textAlign = 'left';
    const sp = petsLib.speciesById(pet.species);
    c.fillText(`${pet.name}  /  ${(sp ? sp.name : pet.species).toUpperCase()}`, 14, H - BAR + 19);
    c.fillStyle = '#cfe3c8'; c.font = '15px sans-serif';
    c.fillText(fill(care.captions[pet.species] || care.captions.gator, pet.name).slice(0, 64), 14, H - BAR + 38);
    frames.push({ data: c.getImageData(0, 0, W, H).data, delay: 50 });
  }
  const gif = encodeGif(W, H, frames);
  if (gifCache.size > 24) gifCache.clear();
  gifCache.set(key, gif);
  return gif;
}

/* ---------------- payloads ---------------- */
function petOf(ctx, userId) {
  const rec = ctx.store.user(userId);
  const p = ctx.ensureProfile(rec);
  return { rec, profile: p, pet: p.pet || null };
}
function moodOf(ctx, rec, pet, interaction) {
  const status = interaction && interaction.member && interaction.member.presence ? interaction.member.presence.status : null;
  return petsLib.petMood(pet, { ownerStatus: status, streak: rec.streak || 0 });
}
function btn(id, label, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(id).setLabel(label.slice(0, 80)).setStyle(style);
}
function careButtons(ownerId) {
  return new ActionRowBuilder().addComponents(
    CARE_IDS.map(id => btn(`petcmd:care:${ownerId}:${id}`, CARE[id].label,
      id === 'feed' ? ButtonStyle.Success : ButtonStyle.Secondary)));
}
function petButtons(ownerId, extra = []) {
  return [new ActionRowBuilder().addComponents(
    btn(`petcmd:watch:${ownerId}`, '👀 Watch Again', ButtonStyle.Primary),
    btn(`petcmd:habits:${ownerId}`, '🌿 Habits'),
    btn(`petcmd:journal:${ownerId}`, '📖 Journal'),
    btn(`petcmd:call:${ownerId}`, '📣 Call'),
    ...extra,
  ), careButtons(ownerId)];
}
function portrait(pet, mood) {
  return new AttachmentBuilder(petsLib.petSpritePath(pet.species, mood), { name: petsLib.petSpriteFile(pet.species, mood) });
}
function galleryPayload(ctx, ownerId, ownerLabel, interaction) {
  const { rec, pet } = petOf(ctx, ownerId);
  if (!pet) return { content: `🐾 ${ownerLabel} has no pet yet - /profile pet adopt picks a critter.`, ephemeral: true };
  const sp = petsLib.speciesById(pet.species);
  const act = activityFor(pet.species, timeOfDay());
  const mood = moodOf(ctx, rec, pet, interaction);
  const file = portrait(pet, mood);
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle(`${sp ? sp.emoji : '🐾'} ${pet.name} the ${sp ? sp.name : pet.species}`)
    .setDescription(`**Now:** ${fill(act.caption, pet.name)}\nLevel ${petsLib.petLevel(pet)} · Mood: ${mood}\n${careLine(pet)}`)
    .setThumbnail(`attachment://${petsLib.petSpriteFile(pet.species, mood)}`);
  const select = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId(`petcmd:visitpick:${ownerId}`).setPlaceholder('Choose a pet to open its habitat')
    .addOptions([{ label: `${pet.name} the ${sp ? sp.name : pet.species}`, value: pet.species, description: fill(act.caption, pet.name).slice(0, 100) }]));
  return { embeds: [embed], files: [file], components: [select, ...petButtons(ownerId)], ephemeral: true };
}
function viewPayload(ctx, ownerId, interaction) {
  const { rec, profile, pet } = petOf(ctx, ownerId);
  if (!pet) return { content: '🐾 No pet yet - /profile pet adopt picks your critter.', ephemeral: true };
  const sp = petsLib.speciesById(pet.species);
  const act = activityFor(pet.species, timeOfDay());
  const mood = moodOf(ctx, rec, pet, interaction);
  const w = ensureWatch(pet);
  const file = portrait(pet, mood);
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle(`${sp ? sp.emoji : '🐾'} ${pet.name}`)
    .setDescription(sp ? sp.blurb : '')
    .addFields(
      { name: 'Species', value: sp ? sp.name : pet.species, inline: true },
      { name: 'Mood', value: mood, inline: true },
      { name: 'Level', value: `${petsLib.petLevel(pet)} (${pet.xp || 0} XP)`, inline: true },
      { name: 'Now', value: fill(act.caption, pet.name) },
      { name: 'Habitat', value: petsLib.habitatById(profile.habitat).name, inline: true },
      { name: 'Last sighting', value: w.lastSightingAt ? fmtWhen(w.lastSightingAt) : 'Not watched yet - /pet watch', inline: true },
      { name: 'Habits discovered', value: `${Object.keys(w.habits).length} of ${Object.keys(ACTIVITIES[pet.species] || {}).length}`, inline: true },
      { name: 'Care', value: careLine(pet) },
    )
    .setThumbnail(`attachment://${petsLib.petSpriteFile(pet.species, mood)}`);
  return { embeds: [embed], files: [file], components: petButtons(ownerId), ephemeral: true };
}
async function watchPayload(ctx, ownerId, interaction, habitId = null) {
  const { rec, pet } = petOf(ctx, ownerId);
  if (!pet) return { content: '🐾 No pet yet - /profile pet adopt picks your critter.', ephemeral: true };
  const set = ACTIVITIES[pet.species] || ACTIVITIES.gator;
  let act = activityFor(pet.species, timeOfDay());
  if (habitId) {
    const tod = Object.keys(set).find(t => set[t].id === habitId);
    if (tod) act = activityFor(pet.species, tod);
  }
  const mood = moodOf(ctx, rec, pet, interaction);
  const { habit, unlocked } = recordSighting(pet, act, Date.now(), mood);
  ctx.store.save();
  const gif = await watchGif(pet, act, mood);
  const file = new AttachmentBuilder(gif, { name: 'pet-watch.gif' });
  const sp = petsLib.speciesById(pet.species);
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle(`${sp ? sp.emoji : '🐾'} ${pet.name} - ${act.habit}`)
    .setDescription(`${fill(act.caption, pet.name)}\n${unlocked ? `🌿 **New habit discovered: ${act.habit}!**` : `${seenWord(habit.count)} · Usually ${TOD_LABEL[act.tod]}`}`)
    .setImage('attachment://pet-watch.gif');
  return { embeds: [embed], files: [file], components: petButtons(ownerId), ephemeral: true };
}
function habitsPayload(ctx, ownerId) {
  const { pet } = petOf(ctx, ownerId);
  if (!pet) return { content: '🐾 No pet yet - /profile pet adopt picks your critter.', ephemeral: true };
  const set = ACTIVITIES[pet.species] || {};
  const w = ensureWatch(pet);
  const lines = [];
  const rows = [];
  const discovered = Object.values(set).filter(a => w.habits[a.id]);
  for (const a of discovered) {
    const h = w.habits[a.id];
    lines.push(`🌿 **${a.habit}** - ${seenWord(h.count)} · Usually ${TOD_LABEL[a.tod || Object.keys(set).find(t => set[t].id === a.id)]}`);
  }
  const missing = Object.keys(set).length - discovered.length;
  if (!discovered.length) lines.push(`No habits discovered yet - /pet watch ${pet.name} at different times of day.`);
  if (missing > 0) lines.push(`🔒 ${missing} more habit${missing === 1 ? '' : 's'} still to discover.`);
  if (discovered.length) {
    rows.push(new ActionRowBuilder().addComponents(
      discovered.slice(0, 4).map(a => btn(`petcmd:habit:${ownerId}:${a.id}`, `👀 ${a.habit}`)),
    ));
  }
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle(`🌿 ${pet.name}'s habits`).setDescription(lines.join('\n'));
  return { embeds: [embed], components: [...rows, ...petButtons(ownerId)], ephemeral: true };
}
function journalPayload(ctx, ownerId) {
  const { pet } = petOf(ctx, ownerId);
  if (!pet) return { content: '🐾 No pet yet - /profile pet adopt picks your critter.', ephemeral: true };
  const w = ensureWatch(pet);
  const entries = w.journal.slice(-10).reverse();
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle(`📖 ${pet.name}'s journal`)
    .setDescription(entries.length
      ? entries.map(e => `**${fmtWhen(e.at)}** · ${e.text}`).join('\n')
      : `No sightings yet - /pet watch ${pet.name} to start the journal.`);
  return { embeds: [embed], components: petButtons(ownerId), ephemeral: true };
}
function callPayload(ctx, ownerId, interaction) {
  const { rec, pet } = petOf(ctx, ownerId);
  if (!pet) return { content: '🐾 No pet yet - /profile pet adopt picks your critter.', ephemeral: true };
  const act = activityFor(pet.species, timeOfDay());
  const mood = moodOf(ctx, rec, pet, interaction);
  const file = portrait(pet, mood);
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle(`📣 You call ${pet.name}...`)
    .setDescription(fill(act.call, pet.name))
    .setThumbnail(`attachment://${petsLib.petSpriteFile(pet.species, mood)}`);
  return { embeds: [embed], files: [file], components: petButtons(ownerId), ephemeral: true };
}

async function carePayload(ctx, ownerId, careId) {
  const { pet } = petOf(ctx, ownerId);
  if (!pet) return { content: '🐾 No pet yet - /profile pet adopt picks your critter.', ephemeral: true };
  const care = CARE[careId];
  applyCare(pet, careId);
  ctx.store.save();
  const gif = await careGif(pet, careId);
  const file = new AttachmentBuilder(gif, { name: `pet-${careId}.gif` });
  const sp = petsLib.speciesById(pet.species);
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle(`${care.label} ${pet.name} the ${sp ? sp.name : pet.species}`)
    .setDescription(`${fill(care.captions[pet.species] || care.captions.gator, pet.name)}\n${careLine(pet)}`)
    .setImage(`attachment://pet-${careId}.gif`);
  return { embeds: [embed], files: [file], components: petButtons(ownerId), ephemeral: true };
}

/* ---------------- pinned pets panel (set Pets channel ONLY) ---------------- */
const PANEL_ACTIONS = [
  ['list', '🐾 My Pets'], ['view', '🪪 Pet Card'], ['watch', '👀 Watch'],
  ['habits', '🌿 Habits'], ['journal', '📖 Journal'], ['call', '📣 Call'],
  ['visit', '🏡 Visit a Pet'],
  ['feed', '🍖 Feed'], ['wash', '🫧 Wash'], ['play', '🎾 Play'], ['sleep', '🌙 Sleep'],
];
function panelPayload() {
  const embed = new EmbedBuilder().setColor(0x2e6b46)
    .setTitle('🐊🐾 THE SWAMP PETS')
    .setDescription([
      'Your swamp critters live here. Tap a button - everything replies **privately, only to you**.',
      '👀 **Watch** your pet live, discover its 🌿 **habits**, read its 📖 **journal**, 📣 **call** it, 🏡 **visit** a member\'s pet - and care for yours: 🍖 **Feed** it from its bowl, 🫧 **Wash** it, 🎾 **Play**, 🌙 tuck it in to **Sleep**.',
      'No pet yet? Adopt one with /profile pet adopt.',
    ].join('\n'))
    .setFooter({ text: 'THE SWAMP 18+ · Pets follow Halifax time - dawn, day, dusk and night habits to discover' });
  const rows = [];
  for (let i = 0; i < PANEL_ACTIONS.length; i += 4) {
    rows.push(new ActionRowBuilder().addComponents(PANEL_ACTIONS.slice(i, i + 4).map(([id, label]) =>
      btn(`petcmd:panel:${id}`, label, id === 'watch' ? ButtonStyle.Primary : ButtonStyle.Secondary))));
  }
  return { embeds: [embed], components: rows };
}
function panelState(ctx) {
  if (!ctx.store.data.petPanel) ctx.store.data.petPanel = { panelMessageId: null, panelChannelId: null };
  return ctx.store.data.petPanel;
}
async function handlePetPanelCommand(ctx, interaction) {
  const eph = (content) => interaction.reply({ content, ephemeral: true });
  if (!ctx.isAdmin && !ctx.isMod) return eph('Admins only - the pets panel is crown business.');
  const channelId = ctx.config && ctx.config.petChannelId;
  if (!channelId) return eph('No Pets channel set yet - /setup panel → Pets page picks it. Nothing was posted anywhere.');
  const s = panelState(ctx);
  if (s.panelMessageId && s.panelChannelId === channelId) {
    const { msg: old } = await panelPost.fetchPanelMessage(interaction.guild, channelId, s.panelMessageId, 'pets-panel');
    if (old) {
      const r = await panelPost.editPanel(old, panelPayload(), 'pets-panel');
      if (r.msg) return eph('Pets panel already posted - refreshed in place, no duplicate.');
      if (!r.gone) return eph(`Could not refresh the pets panel: ${r.error}`);
    }
  }
  const posted = await panelPost.postPanel(interaction.guild, channelId, panelPayload(), 'pets-panel');
  if (!posted.msg) return eph(`Could not post in the set Pets channel: ${posted.error}`);
  s.panelMessageId = posted.msg.id;
  s.panelChannelId = posted.msg.channelId || channelId;
  ctx.store.save();
  try { await posted.msg.pin(); } catch { /* best effort */ }
  return eph('🐾 Pets panel posted + pinned in the set Pets channel.');
}

/* ---------------- handlers ---------------- */
function nameMismatch(ctx, userId, name) {
  if (!name) return null;
  const { pet } = petOf(ctx, userId);
  if (!pet) return '🐾 No pet yet - /profile pet adopt picks your critter.';
  if (pet.name.toLowerCase() !== name.trim().toLowerCase()) {
    return `🐾 Your pet is **${pet.name}** - try /pet watch name:${pet.name}`;
  }
  return null;
}
async function handlePetCommand(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  const userId = interaction.user.id;
  if (sub === 'panel') { await handlePetPanelCommand(ctx, interaction); return; }
  if (sub === 'visit') {
    const target = interaction.options.getUser('member', true);
    await interaction.reply(galleryPayload(ctx, target.id, `<@${target.id}>`, interaction));
    return;
  }
  if (sub === 'list') { await interaction.reply(galleryPayload(ctx, userId, 'You', interaction)); return; }
  const bad = nameMismatch(ctx, userId, interaction.options.getString('name'));
  if (bad) { await interaction.reply({ content: bad, ephemeral: true }); return; }
  if (sub === 'view') await interaction.reply(viewPayload(ctx, userId, interaction));
  else if (sub === 'habits') await interaction.reply(habitsPayload(ctx, userId));
  else if (sub === 'journal') await interaction.reply(journalPayload(ctx, userId));
  else if (sub === 'call') await interaction.reply(callPayload(ctx, userId, interaction));
  else if (sub === 'watch' || CARE_IDS.includes(sub)) {
    await interaction.deferReply({ ephemeral: true });
    await interaction.editReply(sub === 'watch'
      ? await watchPayload(ctx, userId, interaction)
      : await carePayload(ctx, userId, sub));
  }
}
async function handlePetComponent(ctx, interaction) {
  const parts = String(interaction.customId || '').split(':');
  if (parts[0] !== 'petcmd') return false;
  const [, action, ownerId, arg] = parts;
  if (action === 'panel') {
    const me = interaction.user.id;
    if (ownerId === 'visit') {
      const row = new ActionRowBuilder().addComponents(new UserSelectMenuBuilder()
        .setCustomId('petcmd:panelvisit').setPlaceholder('Whose pet do you want to visit?'));
      await interaction.reply({ content: '🏡 Pick a member to visit their pet gallery:', components: [row], ephemeral: true });
    } else if (ownerId === 'watch' || CARE_IDS.includes(ownerId)) {
      await interaction.deferReply({ ephemeral: true });
      await interaction.editReply(ownerId === 'watch'
        ? await watchPayload(ctx, me, interaction)
        : await carePayload(ctx, me, ownerId));
    } else if (ownerId === 'list') await interaction.reply(galleryPayload(ctx, me, 'You', interaction));
    else if (ownerId === 'view') await interaction.reply(viewPayload(ctx, me, interaction));
    else if (ownerId === 'habits') await interaction.reply(habitsPayload(ctx, me));
    else if (ownerId === 'journal') await interaction.reply(journalPayload(ctx, me));
    else if (ownerId === 'call') await interaction.reply(callPayload(ctx, me, interaction));
    else return false;
    return true;
  }
  if (action === 'panelvisit') {
    const targetId = (interaction.values && interaction.values[0]) || null;
    if (!targetId) { await interaction.reply({ content: 'Pick a member first.', ephemeral: true }); return true; }
    await interaction.reply(galleryPayload(ctx, targetId, `<@${targetId}>`, interaction));
    return true;
  }
  if (action === 'care') {
    if (!CARE_IDS.includes(arg)) return false;
    if (interaction.user.id !== ownerId) {
      await interaction.reply({ content: '🐾 Only the owner can feed, wash, play with or tuck in their own pet.', ephemeral: true });
      return true;
    }
    await interaction.deferReply({ ephemeral: true });
    await interaction.editReply(await carePayload(ctx, ownerId, arg));
  } else if (action === 'watch' || action === 'habit' || action === 'visitpick') {
    await interaction.deferReply({ ephemeral: true });
    await interaction.editReply(await watchPayload(ctx, ownerId, interaction, action === 'habit' ? arg : null));
  } else if (action === 'habits') await interaction.reply(habitsPayload(ctx, ownerId));
  else if (action === 'journal') await interaction.reply(journalPayload(ctx, ownerId));
  else if (action === 'call') await interaction.reply(callPayload(ctx, ownerId, interaction));
  else if (action === 'view') await interaction.reply(viewPayload(ctx, ownerId, interaction));
  else return false;
  return true;
}
async function handlePetAutocomplete(ctx, interaction) {
  const { pet } = petOf(ctx, interaction.user.id);
  const focused = String(interaction.options.getFocused() || '').toLowerCase();
  const choices = pet ? [{ name: pet.name, value: pet.name }] : [];
  await interaction.respond(choices.filter(c => c.name.toLowerCase().includes(focused)).slice(0, 25));
}

module.exports = {
  ACTIVITIES, JOURNAL_CAP, timeOfDay, activityFor, seenWord,
  ensureWatch, recordSighting, watchGif, CARE, CARE_IDS, careStats, careLine, applyCare, careGif, carePayload, careButtons,
  handlePetCommand, handlePetComponent, handlePetAutocomplete, panelPayload, handlePetPanelCommand, PANEL_ACTIONS,
};
