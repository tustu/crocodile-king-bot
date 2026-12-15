'use strict';
/** Server bump shout-out: when DISBOARD confirms a bump, the King
 *  thanks the bumper in the croc throne (king channel) ONLY, pinging
 *  them there and nowhere else. No DM, no other channel. */
const DISBOARD_ID = '302050872383242240';

/** Pure: who bumped, from a DISBOARD confirmation message, or null. */
function bumperFromMessage(message) {
  if (!message || !message.author || message.author.id !== DISBOARD_ID) return null;
  const embeds = message.embeds || [];
  const text = [message.content || '', ...embeds.map(e => `${e.title || ''} ${e.description || ''}`)].join(' ');
  if (!/bump done/i.test(text)) return null;
  const meta = message.interactionMetadata || message.interaction || null;
  const user = meta && (meta.user || null);
  if (user && user.id) return user.id;
  const mention = text.match(/<@!?(\d+)>/);
  return mention ? mention[1] : null;
}

async function handleBumpMessage(ctx, message) {
  const bumperId = bumperFromMessage(message);
  if (!bumperId) return false;
  const channelId = ctx.config && ctx.config.kingChannelId;
  if (!channelId) return true; // no croc throne set: stay silent everywhere
  const channel = await ctx.fetchChannel(channelId).catch(() => null);
  if (!channel || !channel.send) return true;
  await channel.send({
    content: `🐊👑💨 <@${bumperId}> just BUMPED the swamp so hard the gators felt it in their tails! The Crocodile King tips his crown from the croc throne — fresh meat... er, fresh members incoming. 🌿🍻`,
    allowedMentions: { users: [bumperId] },
  }).catch(() => {});
  return true;
}

module.exports = { DISBOARD_ID, bumperFromMessage, handleBumpMessage };
