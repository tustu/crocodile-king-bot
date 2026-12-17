'use strict';
/** Panel posting helper. New channels are often missing from
 *  guild.channels.cache, so ALWAYS fetch by id first and only fall
 *  back to cache. Never swallow the real Discord error: log it and
 *  hand back a human reason for the ephemeral reply. */
function describeError(e) {
  if (!e) return 'unknown error';
  const code = e.code;
  const msg = e.message || String(e);
  if (code === 50001 || /missing access/i.test(msg))
    return `missing access (Discord ${code || ''} ${msg}) - the King cannot see that channel; check its permission overwrites for his role`.replace('  ', ' ');
  if (code === 50013 || /missing permissions/i.test(msg))
    return `missing permissions (Discord ${code || ''} ${msg}) - give the King Send Messages, Embed Links, Attach Files and Pin Messages in that channel`.replace('  ', ' ');
  if (code === 10003 || /unknown channel/i.test(msg))
    return `unknown channel (Discord ${code || ''} ${msg}) - the picked channel was deleted or belongs to another server; re-pick it in /setup panel`.replace('  ', ' ');
  if (code === 50035 || /invalid form body|invalid.*payload/i.test(msg))
    return `invalid payload (Discord ${code || ''} ${msg})`.replace('  ', ' ');
  return code ? `Discord ${code}: ${msg}` : msg;
}
/** Every component custom_id in a payload (builders or plain JSON,
 *  nested rows included). Discord rejects a message whose components
 *  share a custom_id (50035 COMPONENT_CUSTOM_ID_DUPLICATED) - the
 *  store panel shipped bm:browse twice that way. Link buttons carry
 *  no custom_id and are skipped. A modal builder's own id counts too. */
function collectCustomIds(payload) {
  const out = [];
  const walk = (c) => {
    if (!c || typeof c !== 'object') return;
    const d = c.data || c;
    const id = d.custom_id || d.customId;
    if (id) out.push(String(id));
    for (const child of c.components || d.components || []) walk(child);
  };
  if (payload && payload.data && (payload.data.custom_id || payload.data.customId))
    out.push(String(payload.data.custom_id || payload.data.customId));
  for (const row of (payload && payload.components) || []) walk(row);
  return out;
}
function duplicateCustomIds(payload) {
  const counts = new Map();
  for (const id of collectCustomIds(payload)) counts.set(id, (counts.get(id) || 0) + 1);
  return [...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
}
/** Discord payload limits; returns list of problems (empty = ok). */
function validatePayload(payload) {
  const problems = [];
  if (!payload || typeof payload !== 'object') return ['payload is not an object'];
  if (payload.content && String(payload.content).length > 2000) problems.push(`content ${String(payload.content).length}/2000 chars`);
  const embeds = payload.embeds || [];
  if (embeds.length > 10) problems.push(`${embeds.length}/10 embeds`);
  let total = 0;
  for (const e of embeds) {
    const d = (e && e.data) || e || {};
    if (d.title && d.title.length > 256) problems.push(`embed title ${d.title.length}/256`);
    if (d.description && d.description.length > 4096) problems.push(`embed description ${d.description.length}/4096`);
    if (d.footer && d.footer.text && d.footer.text.length > 2048) problems.push('embed footer over 2048');
    if (d.fields && d.fields.length > 25) problems.push(`${d.fields.length}/25 embed fields`);
    for (const f of d.fields || []) {
      if (f.name && f.name.length > 256) problems.push(`embed field name ${f.name.length}/256`);
      if (f.value && f.value.length > 1024) problems.push(`embed field value ${f.value.length}/1024`);
    }
    if (d.author && d.author.name && d.author.name.length > 256) problems.push('embed author over 256');
    total += (d.title || '').length + (d.description || '').length
      + ((d.footer && d.footer.text) || '').length
      + ((d.author && d.author.name) || '').length
      + (d.fields || []).reduce((n, f) => n + (f.name || '').length + (f.value || '').length, 0);
  }
  if (total > 6000) problems.push(`embeds total ${total}/6000 chars`);
  const rows = payload.components || [];
  if (rows.length > 5) problems.push(`${rows.length}/5 component rows`);
  for (const r of rows) {
    const comps = (r && r.components) || [];
    if (comps.length > 5) problems.push(`${comps.length}/5 components in a row`);
    for (const c of comps) {
      const d = (c && c.data) || c || {};
      if (d.label && d.label.length > 80) problems.push(`button label ${d.label.length}/80`);
      if (d.custom_id && d.custom_id.length > 100) problems.push('custom_id over 100');
      if (d.placeholder && d.placeholder.length > 150) problems.push(`select placeholder ${d.placeholder.length}/150`);
      if (d.options && d.options.length > 25) problems.push(`${d.options.length}/25 select options`);
      for (const o of d.options || []) {
        if (o.label && o.label.length > 100) problems.push(`select option label ${o.label.length}/100`);
        if (o.value && String(o.value).length > 100) problems.push('select option value over 100');
        if (o.description && o.description.length > 100) problems.push(`select option description ${o.description.length}/100`);
      }
    }
  }
  if ((payload.files || []).length > 10) problems.push(`${payload.files.length}/10 files`);
  for (const id of duplicateCustomIds(payload))
    problems.push(`duplicate custom_id "${id}"`);
  return problems;
}
/** Fetch-first channel resolve. Returns {channel, error}. */
async function resolveChannel(guild, channelId, label = 'panel') {
  if (!guild || !channelId) return { channel: null, error: 'no channel set' };
  let fetchError = null;
  if (guild.channels && typeof guild.channels.fetch === 'function') {
    try {
      const ch = await guild.channels.fetch(channelId);
      if (ch) return { channel: ch, error: null };
    } catch (e) { fetchError = e; }
  }
  const cached = guild.channels && guild.channels.cache && typeof guild.channels.cache.get === 'function'
    ? guild.channels.cache.get(channelId) : null;
  if (cached) {
    if (fetchError) console.warn(`[panelpost] ${label}: fetch ${channelId} failed (${describeError(fetchError)}), using cache`);
    return { channel: cached, error: null };
  }
  const error = describeError(fetchError || new Error('channel not in cache and fetch unavailable'));
  console.warn(`[panelpost] ${label}: could not resolve channel ${channelId}: ${error}`);
  return { channel: null, error };
}
/** Post to set channel. Returns {msg, channel, error}. */
async function postPanel(guild, channelId, payload, label = 'panel') {
  const problems = validatePayload(payload);
  if (problems.length) {
    const error = `invalid payload: ${problems.join('; ')}`;
    console.warn(`[panelpost] ${label}: ${error}`);
    return { msg: null, channel: null, error };
  }
  const { channel, error } = await resolveChannel(guild, channelId, label);
  if (!channel) return { msg: null, channel: null, error };
  if (typeof channel.send !== 'function')
    return { msg: null, channel, error: 'picked channel is not a text channel the King can post in - re-pick it in /setup panel' };
  try {
    const msg = await channel.send(payload);
    return { msg, channel, error: null };
  } catch (e) {
    const reason = describeError(e);
    console.warn(`[panelpost] ${label}: send to ${channelId} failed: ${reason}`);
    return { msg: null, channel, error: reason };
  }
}
/** Fetch existing panel message for edit-in-place; {msg,error}. */
async function fetchPanelMessage(guild, channelId, messageId, label = 'panel') {
  const { channel, error } = await resolveChannel(guild, channelId, label);
  if (!channel) return { msg: null, channel: null, error };
  if (!channel.messages || typeof channel.messages.fetch !== 'function')
    return { msg: null, channel, error: 'channel has no message history' };
  try { return { msg: await channel.messages.fetch(messageId), channel, error: null }; }
  catch (e) { return { msg: null, channel, error: describeError(e) }; }
}
/** Edit an existing panel in place. Returns {msg,error,gone}.
 *  gone=true only when the old message/channel no longer exists
 *  (10008/10003) - then reposting is right. Any other edit failure
 *  must NOT fall through to a fresh post: that duplicates the panel
 *  in the channel. Caller surfaces `error` ephemerally instead. */
async function editPanel(old, payload, label = 'panel') {
  const problems = validatePayload(payload);
  if (problems.length) {
    const error = `invalid payload: ${problems.join('; ')}`;
    console.warn(`[panelpost] ${label}: ${error}`);
    return { msg: null, error, gone: false };
  }
  try { return { msg: await old.edit(payload), error: null, gone: false }; }
  catch (e) {
    const gone = e && (e.code === 10008 || e.code === 10003);
    const error = describeError(e);
    console.warn(`[panelpost] ${label} edit failed: ${error}${gone ? ' (gone - reposting)' : ''}`);
    return { msg: null, error, gone };
  }
}
module.exports = { describeError, validatePayload, collectCustomIds, duplicateCustomIds, resolveChannel, postPanel, fetchPanelMessage, editPanel };
