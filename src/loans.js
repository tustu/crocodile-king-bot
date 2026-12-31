'use strict';
/**
 * Swampology community loans (owner 2026-12-30).
 * Website is authoritative: plans/terms/balances/eligibility/approvals/
 * interest/deadlines/repayments all come from
 *   GET  {SWAMP_BUCKS_API_BASE}/api/swamp-bucks/loans?discordId=<id>
 *   POST {SWAMP_BUCKS_API_BASE}/api/swamp-bucks/loans
 * with the existing x-swamp-bucks-secret header (SWAMP_BUCKS_SECRET).
 * No new currency/wallet/linking: same linked Discord accounts and the
 * same Swamp Bucks balance as src/bucksbridge.js. The bot keeps NO loan
 * balances locally - only a dedupe log of activity-repayment keys so a
 * redelivered count/bump/quest event can never repay twice (the POST
 * transactionKey is the second, website-side lock).
 * Commands reply ephemeral, usable in any channel, post nowhere, DM no one.
 */
const crypto = require('crypto');
const { config } = require('./config');

const DISCORD_PLANS = [
  { id: 'counting', name: 'Counting Loan' },
  { id: 'bump', name: 'Bump Loan' },
  { id: 'quest', name: 'Quest Loan' },
  { id: 'store', name: 'Store Loan', purpose: 'store' },
  { id: 'mystery-box', name: 'Mystery Box Loan', purpose: 'mystery-box' },
  { id: 'clan', name: 'Clan Loan' },
];
const ACTIVITY_REPAY = { count: 1, bump: 10, quest: 25 };
const TIMEOUT_MS = 6000;

function createLoans(opts = {}) {
  const base = String(opts.base || config.bucksApiBase || 'https://swampology.com').replace(/\/+$/, '');
  const secret = String(opts.secret !== undefined ? opts.secret : (config.bucksSecret || ''));
  const fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  const enabled = !!(base && secret && fetchImpl);

  async function call(init = {}, query = '') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetchImpl(`${base}/api/swamp-bucks/loans${query}`, {
        ...init, signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-swamp-bucks-secret': secret, ...(init.headers || {}) },
      });
      let body = null;
      try { body = await res.json(); } catch { /* non-JSON */ }
      return { ok: res.ok, status: res.status, body };
    } finally { clearTimeout(timer); }
  }

  async function getLoans(discordId) {
    if (!enabled) return { ok: false, status: 0, reason: 'bridge off' };
    try { return await call({ method: 'GET' }, `?discordId=${encodeURIComponent(discordId)}`); }
    catch (e) { return { ok: false, status: 0, reason: e.message }; }
  }

  /** One loan action. transactionKey + idempotencyKey carry the same
   *  retry-safe key so whichever name the website dedupes on, a retry
   *  of the same interaction/event can never double-apply. */
  async function postAction(discordId, action, fields = {}, key) {
    if (!enabled) return { ok: false, status: 0, reason: 'bridge off' };
    const transactionKey = key || `loan_${discordId}_${action}_${crypto.randomUUID()}`;
    try {
      return await call({
        method: 'POST',
        body: JSON.stringify({ discordId, action, ...fields, transactionKey, idempotencyKey: transactionKey }),
      });
    } catch (e) { return { ok: false, status: 0, reason: e.message }; }
  }

  return { enabled, base, getLoans, postAction };
}
const loans = createLoans();

/* ---------- defensive formatting of the website's answer ---------- */
const num = v => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : null);
const arr = v => (Array.isArray(v) ? v : []);
function planLine(p) {
  const name = p.name || p.title || p.id || p.planId || 'Loan';
  const bits = [];
  const amt = num(p.amount ?? p.principal ?? p.maxAmount ?? p.bucks);
  if (amt !== null) bits.push(`${amt.toLocaleString()} SB`);
  if (p.interestRate !== undefined) bits.push(`${p.interestRate}% interest`);
  else if (p.interest !== undefined) bits.push(`${p.interest} interest`);
  const days = num(p.termDays ?? p.days ?? p.durationDays);
  if (days !== null) bits.push(`${days} days`);
  if (p.eligible === false) bits.push('not eligible yet');
  else if (p.eligible === true) bits.push('eligible ✅');
  if (p.purpose) bits.push(`purpose: ${p.purpose}`);
  return `• **${name}**${bits.length ? ` — ${bits.join(' · ')}` : ''}`;
}
function loanLine(l) {
  const name = l.planName || l.name || l.planId || l.plan || 'Loan';
  const bits = [];
  const owed = num(l.balance ?? l.remaining ?? l.amountOwed ?? l.outstanding ?? l.owed);
  if (owed !== null) bits.push(`owes **${owed.toLocaleString()} SB**`);
  if (l.status) bits.push(String(l.status));
  const due = l.dueAt || l.deadline || l.dueDate;
  if (due) bits.push(`due ${typeof due === 'number' ? `<t:${Math.floor(due / (due > 1e12 ? 1000 : 1))}:D>` : due}`);
  if (l.id || l.loanId) bits.push(`id \`${l.id || l.loanId}\``);
  return `• **${name}**${bits.length ? ` — ${bits.join(' · ')}` : ''}`;
}
function formatState(body, heading) {
  if (!body || typeof body !== 'object') return null;
  const lines = [heading];
  const bal = num(body.bucks ?? body.balance);
  if (bal !== null) lines.push(`💰 Swamp Bucks balance: **${bal.toLocaleString()}** (website + Discord, same book)`);
  const plans = arr(body.plans || body.loanPlans);
  if (plans.length) lines.push('', '**Loan plans** (terms set by Swampology.com):', ...plans.map(planLine));
  const active = arr(body.loans || body.activeLoans);
  lines.push('', active.length ? '**Your loans:**' : 'No active loans on the website book.');
  if (active.length) lines.push(...active.map(loanLine));
  const offers = arr(body.offers || body.pendingOffers);
  if (offers.length) lines.push('', '**Pending offers:**', ...offers.map(o =>
    `• ${o.fromName || o.fromDiscordId || 'Member'} offers **${(num(o.amount) ?? 0).toLocaleString()} SB**${o.id || o.offerId ? ` — id \`${o.id || o.offerId}\`` : ''} (/loan accept or /loan decline)`));
  if (body.message) lines.push('', String(body.message));
  return lines.join('\n').slice(0, 1900);
}
function errorText(r, what) {
  if (!r || r.status === 0) return `🏦 The Swamp Bank on Swampology.com could not be reached for ${what}. Nothing was changed - try again in a bit.`;
  if (r.status === 401 || r.status === 403) return '🏦 The bank refused the King\'s key. Nothing was changed - staff need to check the Swamp Bucks link secret matches on both sides.';
  if (r.status === 404) return '🏦 No linked Swampology account found for you yet. Run **/link**, redeem the code on your Swampology profile, then try again. Nothing was changed.';
  const msg = r.body && (r.body.error || r.body.message);
  return `🏦 The bank said no to ${what}${msg ? `: ${msg}` : ` (HTTP ${r.status})`}. Nothing was changed on the King's side.`;
}

/* ---------- commands (ephemeral, any channel, post nowhere) ---------- */
async function handleLoanCommand(ctx, interaction, client = loans) {
  const discordId = interaction.user.id;
  const cmd = interaction.commandName;
  const sub = cmd === 'loans' ? 'list'
    : cmd === 'clan' ? 'clan'
    : interaction.options.getSubcommand();
  await interaction.deferReply({ ephemeral: true });
  const key = `loan_${discordId}_${sub}_${interaction.id}`; // retry of this tap dedupes
  const done = async (r, okHeading) => {
    if (!r.ok) return interaction.editReply(errorText(r, 'that'));
    // Loan moved the website balance: refresh the Discord mirror now
    // so both books agree immediately, not at the next command.
    try {
      if (ctx && ctx.bucksBridge && ctx.store && ctx.store.user) {
        await ctx.bucksBridge.syncRecord(ctx.store.user(discordId));
        ctx.store.save();
      }
    } catch { /* next command syncs; website book is authoritative */ }
    const text = formatState(r.body, okHeading)
      || (r.body && r.body.message) || `${okHeading}\nDone - the website book has it. /loan status shows the current balance.`;
    return interaction.editReply(String(text).slice(0, 1900));
  };
  if (sub === 'list' || sub === 'status') {
    const r = await client.getLoans(discordId);
    if (!r.ok) return interaction.editReply(errorText(r, sub === 'list' ? 'the loan plans' : 'your loan status'));
    const fallbackPlans = DISCORD_PLANS.map(p => `• **${p.name}**`).join('\n');
    return interaction.editReply(formatState(r.body, sub === 'list' ? '🏦 **Swamp Bank loans**' : '🏦 **Your loans**')
      || `🏦 **Swamp Bank loans**\n${fallbackPlans}\nTerms and eligibility live on Swampology.com banking.`);
  }
  const o = interaction.options;
  switch (sub) {
    case 'apply': {
      const plan = o.getString('plan', true);
      const amount = o.getInteger('amount');
      return done(await client.postAction(discordId, 'apply',
        { planId: plan, plan, ...(amount ? { amount } : {}), source: 'discord' }, key),
        `🏦 **${(DISCORD_PLANS.find(p => p.id === plan) || {}).name || plan}** application sent to Swampology.com.`);
    }
    case 'clan': {
      const amount = o.getInteger('amount');
      return done(await client.postAction(discordId, 'apply',
        { planId: 'clan', plan: 'clan', clan: true, ...(amount ? { amount } : {}), source: 'discord' }, key),
        '🏦 **Clan Loan** application sent to Swampology.com.');
    }
    case 'repay': {
      const amount = o.getInteger('amount', true);
      const loanId = o.getString('loan');
      return done(await client.postAction(discordId, 'repay',
        { amount, ...(loanId ? { loanId } : {}), source: 'discord' }, key),
        `🏦 Repayment of **${amount.toLocaleString()} SB** sent.`);
    }
    case 'offer': {
      const target = o.getUser('member', true);
      const amount = o.getInteger('amount', true);
      if (target.id === discordId || target.bot)
        return interaction.editReply('🏦 Pick another member of THE SWAMP to offer a loan to.');
      return done(await client.postAction(discordId, 'offer',
        { toDiscordId: target.id, amount, source: 'discord' }, key),
        `🏦 Loan offer of **${amount.toLocaleString()} SB** sent to <@${target.id}>. They accept or decline with /loan accept or /loan decline - no DM sent.`);
    }
    case 'accept':
    case 'decline':
    case 'cancel': {
      const id = o.getString('id');
      return done(await client.postAction(discordId, sub,
        { ...(id ? { offerId: id, loanId: id } : {}), source: 'discord' }, key),
        `🏦 Loan ${sub} sent to Swampology.com.`);
    }
    default:
      return interaction.editReply('🏦 Unknown loan action.');
  }
}

/* ---------- verified-activity repayment (count/bump/quest) ---------- */
function dedupeLog(store) {
  if (!store.data.loanActivity) store.data.loanActivity = { seen: [] };
  const s = store.data.loanActivity;
  if (!Array.isArray(s.seen)) s.seen = [];
  return s;
}
/** Repay `amount` SB toward the member's loan for a verified activity.
 *  eventKey must uniquely name the event (message id / quest day):
 *  local dedupe log + website transactionKey both block duplicates.
 *  Silent always: no post, no DM. Website decides if a loan is active. */
async function activityRepay(ctx, discordId, kind, eventKey, client = loans) {
  const amount = ACTIVITY_REPAY[kind];
  if (!amount || !discordId || !eventKey || !client.enabled) return { ok: false, skipped: true };
  const key = `loan-activity:${kind}:${discordId}:${eventKey}`;
  const s = ctx && ctx.store ? dedupeLog(ctx.store) : null;
  if (s && s.seen.includes(key)) return { ok: false, duplicate: true };
  if (s) { s.seen.push(key); if (s.seen.length > 2000) s.seen.splice(0, s.seen.length - 2000); ctx.store.save(); }
  const r = await client.postAction(discordId, 'activity-repay',
    { amount, activity: kind, source: 'discord' }, key);
  if (r.ok) {
    // Repayment moved the website balance: refresh the Discord mirror.
    try {
      if (ctx && ctx.bucksBridge && ctx.store && ctx.store.user) {
        await ctx.bucksBridge.syncRecord(ctx.store.user(discordId));
        ctx.store.save();
      }
    } catch { /* next command syncs */ }
  }
  return { ok: r.ok, status: r.status, amount };
}

/* ---------- purpose restrictions (Store / Mystery Box loans) ---------- */
/** May this purchase proceed? Restricted loan funds may only be spent
 *  on their purpose: if the member holds restricted funds for another
 *  purpose and their unrestricted balance cannot cover the price, the
 *  purchase is refused. Fails OPEN on bank/API trouble (never break
 *  the store over a loan check) and when no restricted loan exists. */
async function purposeCheck(discordId, purchasePurpose, price, balance, client = loans) {
  if (!client.enabled) return { ok: true };
  const r = await client.getLoans(discordId);
  if (!r.ok || !r.body) return { ok: true };
  let restrictedOther = 0;
  for (const l of arr(r.body.loans || r.body.activeLoans)) {
    const purpose = l.purpose || (DISCORD_PLANS.find(p => p.id === (l.planId || l.plan)) || {}).purpose;
    if (!purpose || purpose === purchasePurpose) continue;
    if (l.status && !/active|open|approved/i.test(String(l.status))) continue;
    const restricted = num(l.restrictedAmount ?? l.purposeAmount ?? l.remainingPurpose ?? l.balance ?? l.remaining);
    if (restricted) restrictedOther += Math.max(0, restricted);
  }
  if (!restrictedOther) return { ok: true };
  const unrestricted = Math.max(0, Math.floor(balance || 0) - restrictedOther);
  if (unrestricted >= price) return { ok: true };
  return {
    ok: false,
    reason: `🏦 Part of your balance is a purpose loan (Store / Mystery Box funds stay on their purpose). Unrestricted: **${unrestricted.toLocaleString()} SB**, this costs **${price.toLocaleString()} SB**. Repay with /loan repay or spend the loan on its purpose.`,
  };
}

module.exports = {
  DISCORD_PLANS, ACTIVITY_REPAY, createLoans, loans,
  formatState, errorText, handleLoanCommand, activityRepay, purposeCheck,
};
