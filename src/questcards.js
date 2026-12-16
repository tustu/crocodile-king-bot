'use strict';
/** Owner quest/claim cards (2026-12-16): exact sent art in assets/quests/,
 *  attached to matching command replies. ADD only - existing text, embeds
 *  and buttons are preserved; the card rides as an extra embed image. */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');

const CARDS = {
  'quest-show': 'Quest Show', 'quest-claim': 'Quest Claim',
  'side-quests-claim': 'Side Quests Claim', 'side-quests-start': 'Side Quests Start',
  'side-quest-drops': 'Side Quest Drops', 'sponsor-quests': 'Sponsor Quests',
  'quest-keys': 'Quest Keys', 'give-member-xp': 'Give Member XP',
  'quests-report': 'Quests Report', 'sponsor-quest-drops': 'Sponsor Quest Drops',
  'daily-claim': 'Daily Claim', 'monthly-claim': 'Monthly Claim',
  'weekly-claim': 'Weekly Claim', 'streaks': 'Streaks',
  'booster-claim': 'Booster Claim', 'mystery-box-claim': 'Mystery Box Claim',
  'seasonal-claim': 'Seasonal Claim', 'drop-claim': 'Drop Claim',
};
const DIR = path.join(__dirname, '..', 'assets', 'quests');
function cardFile(key) {
  const p = path.join(DIR, `${key}.jpg`);
  return CARDS[key] && fs.existsSync(p) ? p : null;
}
/** payload string|object -> same payload + card embed/file appended. */
function withCard(payload, key) {
  const p = cardFile(key);
  if (!p) return payload;
  const name = `${key}.jpg`;
  const embed = new EmbedBuilder().setColor(0x8b0000).setImage(`attachment://${name}`);
  const file = new AttachmentBuilder(p, { name });
  if (typeof payload === 'string') return { content: payload, embeds: [embed], files: [file] };
  return {
    ...payload,
    embeds: [...(payload.embeds || []), embed],
    files: [...(payload.files || []), file],
  };
}
module.exports = { CARDS, cardFile, withCard };
