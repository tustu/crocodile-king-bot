'use strict';
/** One named role for one named member (owner order 2027-01-02):
 *  role '🐊Swamp Department of Ass Affairs' for @callmelabz
 *  (638277564455976960). Idempotent ensure run at boot, after a
 *  books import, and on the 60s tick: creates the role only if no
 *  role with that exact name exists, adds it only if the member
 *  does not already have it. No posts anywhere, no DMs, no store
 *  writes, existing roles untouched. */

const ROLE_NAME = '🐊Swamp Department of Ass Affairs';
const MEMBER_ID = '638277564455976960';

let inFlight = null;

async function ensureNamedRole(ctx) {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const client = ctx && ctx.client;
    if (!client || !client.guilds) return { ok: false, reason: 'no client' };
    const guildId = ctx.config && ctx.config.guildId;
    const guild = (guildId && client.guilds.cache.get(guildId))
      || client.guilds.cache.first();
    if (!guild) return { ok: false, reason: 'no guild' };

    let role = guild.roles.cache.find(r => r.name === ROLE_NAME) || null;
    if (!role && typeof guild.roles.fetch === 'function') {
      const fetched = await guild.roles.fetch().catch(() => null);
      if (fetched) role = fetched.find(r => r.name === ROLE_NAME) || null;
    }
    let created = false;
    if (!role) {
      role = await guild.roles.create({
        name: ROLE_NAME,
        reason: 'Owner order: 🐊Swamp Department of Ass Affairs role',
      });
      created = true;
    }

    const member = (guild.members.cache && guild.members.cache.get(MEMBER_ID))
      || await guild.members.fetch(MEMBER_ID).catch(() => null);
    if (!member) return { ok: false, reason: 'member not found', roleId: role.id, created };

    let added = false;
    if (!member.roles.cache.has(role.id)) {
      await member.roles.add(role, 'Owner order: 🐊Swamp Department of Ass Affairs');
      added = true;
    }
    if (created || added)
      console.log(`[named-role] '${ROLE_NAME}' ${created ? 'created, ' : ''}${added ? 'given to' : 'already held by'} ${MEMBER_ID}`);
    return { ok: true, roleId: role.id, created, added };
  })();
  try { return await inFlight; } finally { inFlight = null; }
}

module.exports = { ROLE_NAME, MEMBER_ID, ensureNamedRole };
