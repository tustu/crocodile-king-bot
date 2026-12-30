'use strict';
/** Slash command definitions - the single source: buildCommands().
 *  The bot auto-registers these on boot (src/index.js) whenever GUILD_ID
 *  is set, so hosted deploys (Hugging Face) need no manual step. This CLI
 *  still works for manual registration:
 *    node src/deploy-commands.js
 *  Needs DISCORD_TOKEN, CLIENT_ID and GUILD_ID in .env (guild commands = instant). */
const { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { config } = require('./config');
const { FACTIONS } = require('./factions');
const { LOOT_TABLE } = require('./loot');
const { SHOP_ITEMS, SELLABLE, SELL_PRICES } = require('./shop');
const { FRAMES } = require('./avatarframe');
const { BACKGROUNDS } = require('./backgrounds');
const { MOODS, PROFILE_BACKGROUNDS, LEVEL_FRAMES } = require('./profilecard');
const { PET_SPECIES, HABITAT_THEMES } = require('./pets');
const { buildRewardsCommands } = require('./rewards-commands');
const { SQUARES: QUILT_SQUARES, THREADS: QUILT_THREADS } = require('./quilt');

const admin = (c) => c.setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
const setupPerms = (c) => c.setDefaultMemberPermissions(PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild);

function buildCommands() {
  return [
  setupPerms(new SlashCommandBuilder().setName('setup').setDescription('Admin: wire the Crocodile King into this server - from inside the server')
    .addSubcommand(s => s.setName('panel').setDescription('Dropdown panel: pick this server\'s existing roles + channels (saves instantly)'))
    .addSubcommand(s => s.setName('show').setDescription('The whole wiring at a glance, plus what is still missing'))
    .addSubcommand(s => s.setName('create').setDescription('The King builds ONLY the missing pieces (roles/channels), defaults + right permissions'))
    .addSubcommand(s => s.setName('reset').setDescription('Clear the stored wiring back to the env seed (member books NOT touched)'))),
  new SlashCommandBuilder().setName('profile').setDescription('Your swamp profile card: bio, banner, style, pet, showcase, guestbook')
    .addSubcommand(s => s.setName('view').setDescription('Show a member\'s visual swamp card')
      .addUserOption(o => o.setName('member').setDescription('Whose card (default: you)')))
    .addSubcommand(s => s.setName('bio').setDescription('Write your short bio / status (160 characters max)')
      .addStringOption(o => o.setName('text').setDescription('Your bio').setRequired(true).setMaxLength(160)))
    .addSubcommand(s => s.setName('banner').setDescription('Pick an owned background theme, or set a custom banner image URL')
      .addStringOption(o => o.setName('theme').setDescription('An owned background theme')
        .addChoices(...BACKGROUNDS.map(b => ({ name: b.name, value: b.id }))))
      .addStringOption(o => o.setName('url').setDescription('Custom banner image URL (.png/.jpg/.gif/.webp)'))
      .addBooleanOption(o => o.setName('clear').setDescription('Clear the custom banner back to your equipped theme')))
    .addSubcommand(s => s.setName('privacy').setDescription('Hide or show parts of your card to other members (your own view always shows all)')
      .addBooleanOption(o => o.setName('rank').setDescription('Show your level + XP to others'))
      .addBooleanOption(o => o.setName('inventory').setDescription('Show your loot bag to others'))
      .addBooleanOption(o => o.setName('activity').setDescription('Show your streak + messages to others'))
      .addBooleanOption(o => o.setName('balance').setDescription('Show your Swamp Bucks to others')))
    .addSubcommand(s => s.setName('style').setDescription('Card style: swamp trading card or swamp passport')
      .addStringOption(o => o.setName('style').setDescription('Card style').setRequired(true)
        .addChoices({ name: 'Swamp Trading Card', value: 'trading' }, { name: 'Swamp Passport', value: 'passport' })))
    .addSubcommand(s => s.setName('color').setDescription('Your favorite color - the card accent')
      .addStringOption(o => o.setName('hex').setDescription('A hex color, e.g. #ff7043').setRequired(true)))
    .addSubcommand(s => s.setName('timezone').setDescription('Your timezone - the card lighting shifts with your local hour')
      .addStringOption(o => o.setName('zone').setDescription('IANA name, e.g. America/Halifax').setRequired(true)))
    .addSubcommand(s => s.setName('showcase').setDescription('Pin your best to the card - up to 4 slots')
      .addStringOption(o => o.setName('action').setDescription('What to do').setRequired(true)
        .addChoices({ name: 'Add a pin', value: 'add' }, { name: 'Remove a pin', value: 'remove' }, { name: 'List pins', value: 'list' }))
      .addStringOption(o => o.setName('kind').setDescription('What kind of pin')
        .addChoices({ name: 'Achievement title', value: 'achievement' }, { name: 'Title', value: 'title' }, { name: 'Loot item', value: 'loot' }, { name: 'Emoji', value: 'emoji' }, { name: 'Score', value: 'score' }))
      .addStringOption(o => o.setName('value').setDescription('The title, loot name, emoji or score to pin').setMaxLength(40))
      .addIntegerOption(o => o.setName('slot').setDescription('Slot number to remove (1-4)')))
    .addSubcommand(s => s.setName('pet').setDescription('Your swamp pixel pet - adopt, feed, rename, pick its habitat')
      .addStringOption(o => o.setName('action').setDescription('What to do').setRequired(true)
        .addChoices({ name: 'Adopt a pet', value: 'adopt' }, { name: 'Feed your pet', value: 'feed' }, { name: 'Rename your pet', value: 'rename' }, { name: 'Pet habitat strip', value: 'habitat' }, { name: 'Pet info', value: 'info' }))
      .addStringOption(o => o.setName('species').setDescription('Which critter to adopt')
        .addChoices(...PET_SPECIES.map(p => ({ name: `${p.emoji} ${p.name}`, value: p.id }))))
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setMaxLength(20))
      .addStringOption(o => o.setName('habitat').setDescription('Habitat strip theme')
        .addChoices(...HABITAT_THEMES.map(h => ({ name: h.name, value: h.id })))))
    .addSubcommand(s => s.setName('background').setDescription('Royal card background: clan, seasonal, or shop (Swamp Bucks)')
      .addStringOption(o => o.setName('theme').setDescription('Background').setRequired(true)
        .addChoices(...PROFILE_BACKGROUNDS.map(b => ({ name: `${b.name}${b.price ? ` - ${b.price} Bucks` : ''}`, value: b.id })))))
    .addSubcommand(s => s.setName('frame').setDescription('Equip an ornate avatar frame unlocked by level')
      .addStringOption(o => o.setName('frame').setDescription('Frame').setRequired(true)
        .addChoices(...LEVEL_FRAMES.map(f => ({ name: `${f.name} (Level ${f.minLevel}+)`, value: f.id })))))
    .addSubcommand(s => s.setName('featured').setDescription('Trophy shelf: pin up to 3 collectibles on your card')
      .addIntegerOption(o => o.setName('slot').setDescription('Slot 1-3').setRequired(true))
      .addStringOption(o => o.setName('item').setDescription('Collectible name you own (blank clears)')))
    .addSubcommand(s => s.setName('signature').setDescription('Your animated signature line on the card')
      .addStringOption(o => o.setName('text').setDescription('Signature').setRequired(true).setMaxLength(40)))
    .addSubcommand(s => s.setName('animated').setDescription('Animated GIF card (fireflies, fog, shimmer) on or off')
      .addBooleanOption(o => o.setName('on').setDescription('Animated?').setRequired(true)))
    .addSubcommand(s => s.setName('bond').setDescription('Marriage / best-friend badge (they accept on their card)')
      .addStringOption(o => o.setName('type').setDescription('Bond type').setRequired(true)
        .addChoices({ name: 'Married', value: 'married' }, { name: 'Best friend', value: 'best-friend' }))
      .addUserOption(o => o.setName('member').setDescription('Who').setRequired(true)))
    .addSubcommand(s => s.setName('wall').setDescription('Your guestbook wall - list notes, or remove one (owner or mod)')
      .addStringOption(o => o.setName('action').setDescription('What to do').setRequired(true)
        .addChoices({ name: 'List notes', value: 'list' }, { name: 'Remove a note', value: 'remove' }))
      .addIntegerOption(o => o.setName('note').setDescription('Note number to remove'))),
  new SlashCommandBuilder().setName('moodpick').setDescription('Pick your swamp mood - sets your card aura and your pet\'s mood')
    .addStringOption(o => o.setName('mood').setDescription('Your mood').setRequired(true)
      .addChoices(...MOODS.map(m => ({ name: `${m.name} - ${m.blurb}`, value: m.id })), { name: 'Clear my mood', value: 'clear' })),
  new SlashCommandBuilder().setName('rank').setDescription('Same card as /profile view - your level, XP and title')
    .addUserOption(o => o.setName('member').setDescription('Whose rank (default: you)')),
  new SlashCommandBuilder().setName('leaderboard').setDescription('Top 10 members of THE SWAMP by XP'),
  new SlashCommandBuilder().setName('bonus').setDescription('Show a member\'s current XP bonus breakdown')
    .addUserOption(o => o.setName('member').setDescription('Whose bonuses (default: you)')),
  new SlashCommandBuilder().setName('daily').setDescription('Claim your daily XP + Swamp Bucks and build your streak')
    .addSubcommand(s => s.setName('claim').setDescription('Claim your free daily reward (resets midnight Atlantic)'))
    .addSubcommand(s => s.setName('streak').setDescription('View your consecutive daily claims')),
  new SlashCommandBuilder().setName('link').setDescription('Link your Discord to your Swampology profile so your Swamp Bucks match on both')
    .addStringOption(o => o.setName('game').setDescription('Or link a mini game to your Discord account')
      .addChoices({ name: 'THE SWAMP MINT', value: 'theswampmint' })),
  // NOTE: no builder-level admin gate on /swampbingo - start/status check
  // Administrator / mod in the handler, because /swampbingo play is a
  // MEMBER action (same shape as /event).
  new SlashCommandBuilder().setName('swampbingo').setDescription('Swamp Bingo: play on Swampology.com, and link wins to the Chomp & Daub role')
    .addSubcommand(s => s.setName('start').setDescription('Admin: switch Swamp Bingo linking on, create the Chomp & Daub role')
      .addChannelOption(o => o.setName('channel').setDescription('Where win announcements go (default: this channel)'))
      .addStringOption(o => o.setName('url').setDescription('Swamp Bingo page URL (default: swampology.com/swamp-bingo)')))
    .addSubcommand(s => s.setName('play').setDescription('Bring up Swamp Bingo to play on Swampology.com'))
    .addSubcommand(s => s.setName('status').setDescription('Mods: is Swamp Bingo linking on, and what is it wired to?')),
  new SlashCommandBuilder().setName('prize').setDescription('See prize keys waiting for you - the reply shows only to you'),
  new SlashCommandBuilder().setName('quest').setDescription('Daily quest of THE SWAMP')
    .addSubcommand(s => s.setName('show').setDescription('Show today\'s quest and your progress'))
    .addSubcommand(s => s.setName('claim').setDescription('Claim today\'s quest reward when finished'))
    .addSubcommand(s => s.setName('panel').setDescription('Admin: post + pin the quest board in the Quests channel')),
  new SlashCommandBuilder().setName('faction').setDescription('The three banners of THE SWAMP - join one, see the war standings')
    .addSubcommand(s => s.setName('join').setDescription('Join a faction (first join free; switching costs 50 Bucks, 7-day cooldown)')
      .addStringOption(o => o.setName('faction').setDescription('Your banner').setRequired(true)
        .addChoices(...FACTIONS.map(f => ({ name: f.name, value: f.id })))))
    .addSubcommand(s => s.setName('standings').setDescription('This week\'s faction XP pools + all-time'))
    .addSubcommand(s => s.setName('info').setDescription('The three factions, and which banner you fly')),
  new SlashCommandBuilder().setName('inventory').setDescription('Show a member\'s loot bag')
    .addUserOption(o => o.setName('member').setDescription('Whose bag (default: you)')),
  new SlashCommandBuilder().setName('raid').setDescription('Spend a Raid Pass from your inventory to summon a server-wide event here'),
  new SlashCommandBuilder().setName('title').setDescription('Your cosmetic titles - generated at Level 5, unlocked by deeds')
    .addSubcommand(s => s.setName('show').setDescription('Your active title, generated title and the achievement list'))
    .addSubcommand(s => s.setName('set').setDescription('Switch your active cosmetic title to one you own')
      .addStringOption(o => o.setName('title').setDescription('Exact title name from /title show').setRequired(true)))
    .addSubcommand(s => s.setName('generate').setDescription('Re-roll your generated title (once per level, Level 5+)')),
  new SlashCommandBuilder().setName('sidequest').setDescription('Side quests composed on the fly by the King\'s quest generator')
    .addSubcommand(s => s.setName('get').setDescription('Get a fresh generated side quest (one at a time)'))
    .addSubcommand(s => s.setName('show').setDescription('Your active side quest and progress'))
    .addSubcommand(s => s.setName('claim').setDescription('Claim a finished side quest: XP, Bucks, Rep, maybe loot'))
    .addSubcommand(s => s.setName('drop').setDescription('Drop your active side quest, no penalty')),
  new SlashCommandBuilder().setName('store').setDescription('THE SWAMP BLACK MARKET - spend Swamp Bucks, sell loot back (virtual goods only)')
    .addSubcommand(s => s.setName('panel').setDescription('Mods: post/refresh the permanent Black Market storefront in the set Swamp Store channel'))
    .addSubcommand(s => s.setName('open').setDescription('Open your personal storefront: paged board, buttons, your balance'))
    .addSubcommand(s => s.setName('code-create').setDescription('Staff: create a redeem code for the Black Market')
      .addStringOption(o => o.setName('code').setDescription('The code members type').setRequired(true))
      .addIntegerOption(o => o.setName('bucks').setDescription('Swamp Bucks it grants').setRequired(true).setMinValue(1))
      .addIntegerOption(o => o.setName('max-uses').setDescription('Max redemptions (blank = unlimited)').setMinValue(1)))
    .addSubcommand(s => s.setName('code-list').setDescription('Staff: list redeem codes and use counts'))
    .addSubcommand(s => s.setName('post').setDescription('Mods: post the persistent storefront board in this channel (then pin it)'))
    .addSubcommand(s => s.setName('show').setDescription('The shop board: shelf, prices, decorations, sell-back prices, your balance'))
    .addSubcommand(s => s.setName('buy').setDescription('Buy one item from the shelf with Swamp Bucks')
      .addStringOption(o => o.setName('item').setDescription('What you are buying').setRequired(true)
        .addChoices(...SHOP_ITEMS.map(i => ({ name: `${i.name} - ${i.price} Bucks`, value: i.id })))))
    .addSubcommand(s => s.setName('sell').setDescription('Sell one loot item back to the King for Swamp Bucks')
      .addStringOption(o => o.setName('item').setDescription('Loot you are selling').setRequired(true)
        .addChoices(...SELLABLE.map(n => ({ name: `${n} - sells for ${SELL_PRICES[n]} Bucks`, value: n }))))),
  new SlashCommandBuilder().setName('avatarframe').setDescription('Your avatar frame wardrobe - bought in /store, worn on your picture')
    .addSubcommand(s => s.setName('list').setDescription('Frames you own, frames you do not, and how wearing one works'))
    .addSubcommand(s => s.setName('apply').setDescription('Build your current Discord avatar inside an owned frame and get the PNG (free, forever)')
      .addStringOption(o => o.setName('frame').setDescription('Frame to wear').setRequired(true)
        .addChoices(...FRAMES.map(f => ({ name: f.name, value: f.id }))))),
  new SlashCommandBuilder().setName('trivia').setDescription('Swamp trivia - answer right in chat, earn XP (costs 1 action point)'),
  new SlashCommandBuilder().setName('gator').setDescription('Gator Ate My Answer - guess the word the gator swallowed (costs 1 action point)'),
  // NOTE: no builder-level admin gate on /event - start/stop check Administrator
  // in the handler (as they always did), because /event lure is a MEMBER action.
  new SlashCommandBuilder().setName('event').setDescription('Swamp events (2x XP while live) - start/stop are admin, lure is for lure holders')
    .addSubcommand(s => s.setName('start').setDescription('Admin: spawn a chest/boss event in this channel')
      .addStringOption(o => o.setName('kind').setDescription('Event kind, e.g. swamp boss, treasure chest')))
    .addSubcommand(s => s.setName('stop').setDescription('Admin: end the live event in this channel'))
    .addSubcommand(s => s.setName('lure').setDescription('Spend an Event Lure (from /store) to call a random event into this channel'))
    .addSubcommand(s => s.setName('calendar').setDescription('Display the weekly event calendar (Atlantic)'))
    .addSubcommand(s => s.setName('today').setDescription("Display today's event"))
    .addSubcommand(s => s.setName('upcoming').setDescription('Display upcoming events'))
    .addSubcommand(s => s.setName('join').setDescription('Register for an event')
      .addStringOption(o => o.setName('event').setDescription('Event name (default: today)')))
    .addSubcommand(s => s.setName('leave').setDescription('Withdraw from an event')
      .addStringOption(o => o.setName('event').setDescription('Event name (default: today)')))
    .addSubcommand(s => s.setName('checkin').setDescription('Record participation in an active event')
      .addStringOption(o => o.setName('event').setDescription('Event name (default: today)')))
    .addSubcommand(s => s.setName('rewards').setDescription('Display event rewards'))
    .addSubcommand(s => s.setName('claim').setDescription('Claim an earned event reward')
      .addStringOption(o => o.setName('event').setDescription('Event name (default: today)')))
    .addSubcommand(s => s.setName('leaderboard').setDescription('Display event participation rankings'))
    .addSubcommand(s => s.setName('hosts').setDescription('Display assigned event hosts'))
    .addSubcommand(s => s.setName('suggest').setDescription('Suggest a new community event')
      .addStringOption(o => o.setName('idea').setDescription('Your event idea').setRequired(true)))
    .addSubcommand(s => s.setName('vote').setDescription('Vote on upcoming activities')
      .addStringOption(o => o.setName('suggestion').setDescription('Suggestion ID (blank = latest)'))),
  admin(new SlashCommandBuilder().setName('sponsorquest').setDescription('Admin: Sponsored quests - always labelled Sponsored')
    .addSubcommand(s => s.setName('create').setDescription('Create and announce a Sponsored quest')
      .addStringOption(o => o.setName('title').setDescription('Quest title').setRequired(true))
      .addStringOption(o => o.setName('sponsor').setDescription('Sponsor name').setRequired(true))
      .addStringOption(o => o.setName('description').setDescription('What members do'))
      .addIntegerOption(o => o.setName('rewardxp').setDescription('Reward XP (default 100)'))
      .addIntegerOption(o => o.setName('rewardbucks').setDescription('Reward Swamp Bucks (default 25)'))
      .addStringOption(o => o.setName('role_id').setDescription('Optional Discord role ID granted to winners')))
    .addSubcommand(s => s.setName('addkey').setDescription('Store a sponsor prize key (never printed; the winner claims it with /prize)')
      .addStringOption(o => o.setName('key').setDescription('The prize key / code').setRequired(true)))
    .addSubcommand(s => s.setName('complete').setDescription('Award a member: XP, Bucks, Rep, winner role + prize key held for /prize if set')
      .addUserOption(o => o.setName('member').setDescription('Member to award').setRequired(true)))
    .addSubcommand(s => s.setName('report').setDescription('Monthly sponsor report - counts only, no private info'))),
  new SlashCommandBuilder().setName('unverified').setDescription('Mods: list unverified members and how long they have waited'),
  admin(new SlashCommandBuilder().setName('givexp').setDescription('Admin: give a member XP (multiplier applies)')
    .addUserOption(o => o.setName('member').setDescription('Member to award').setRequired(true))
    .addIntegerOption(o => o.setName('amount').setDescription('Base XP amount').setRequired(true))),
  admin(new SlashCommandBuilder().setName('giveitem').setDescription('Admin: grant a loot item (including Raid Pass) to a member')
    .addUserOption(o => o.setName('member').setDescription('Member to grant').setRequired(true))
    .addStringOption(o => o.setName('item').setDescription('Loot item').setRequired(true)
      .addChoices(...LOOT_TABLE.map(i => ({ name: i.name, value: i.name }))))
    .addIntegerOption(o => o.setName('count').setDescription('How many (default 1)'))),
  admin(new SlashCommandBuilder().setName('givepass').setDescription('Admin: grant or extend a timed VIP Pass (x1.5 XP, +1 loot roll, 8 action points/day)')
    .addUserOption(o => o.setName('member').setDescription('Member to grant').setRequired(true))
    .addIntegerOption(o => o.setName('days').setDescription('Pass length in days (default 30)'))),
  admin(new SlashCommandBuilder().setName('hostsay').setDescription('Admin: Crocodile King posts a message in character')
    .addStringOption(o => o.setName('message').setDescription('What he says').setRequired(true))),
  admin(new SlashCommandBuilder().setName('welcomepost').setDescription('Admin: Crocodile King posts the big welcome message in the welcome channel and pins it')),
  new SlashCommandBuilder().setName('highlifeplay').setDescription('Play THE SWAMP: HIGH LIFE - your Bayou Bucks are your Swamp Bucks'),
  new SlashCommandBuilder().setName('playbayouaftertaste').setDescription('Play The Bayou Aftertaste mushroom shop - your Bayou Bucks are your Swamp Bucks'),
  new SlashCommandBuilder().setName('playtheswampmint').setDescription('Play THE SWAMP MINT clicker + Bayou Arcade - bills exchange into server Swamp Bucks'),
  new SlashCommandBuilder().setName('pubgameplay').setDescription('Play The Drowned Gator swamp pub game (18+) - your pub Bucks are your Swamp Bucks'),
  new SlashCommandBuilder().setName('boosterwall').setDescription('Royalty Wall: every active booster earns a plaque')
    .addSubcommand(s => s.setName('setup').setDescription('Admin: set the booster-wall channel and build the wall')
      .addChannelOption(o => o.setName('channel').setDescription('The booster-wall channel (default: this channel)')))
    .addSubcommand(s => s.setName('refresh').setDescription('Admin: refresh the active boosters on the wall'))
    .addSubcommand(s => s.setName('style').setDescription('Boosters: choose your plaque design (1-8)')
      .addIntegerOption(o => o.setName('style').setDescription('Plaque design').setRequired(true).setMinValue(1).setMaxValue(8)))
    .addSubcommand(s => s.setName('preview').setDescription('Boosters: preview your personalised plaque (private)')
      .addIntegerOption(o => o.setName('style').setDescription('Plaque design to preview (default: yours)').setMinValue(1).setMaxValue(8)))
    .addSubcommand(s => s.setName('rebuild').setDescription('Admin: rebuild the entire wall')),
  new SlashCommandBuilder().setName('clan').setDescription('Clan Rivalries: King\'s Court vs Cypress Clan vs Glowshroom Circle')
    .addSubcommand(s => s.setName('panel').setDescription('Admin: post + pin the clan command centre in the Clans channel'))
    .addSubcommand(s => s.setName('standings').setDescription('Clan standings (fair per-member scoring)'))
    .addSubcommand(s => s.setName('daily').setDescription('Play today\'s rotating clan game'))
    .addSubcommand(s => s.setName('steal').setDescription('Steal the crown from the holding clan'))
    .addSubcommand(s => s.setName('curse').setDescription('Curse a rival clan'))
    .addSubcommand(s => s.setName('counter').setDescription('Counter a curse on your clan'))
    .addSubcommand(s => s.setName('hunt').setDescription('Hunt for exclusive clan collectibles'))
    .addSubcommand(s => s.setName('hatch').setDescription('Hatch a baby gator for your clan'))
    .addSubcommand(s => s.setName('feed').setDescription('Feed your hatchling'))
    .addSubcommand(s => s.setName('race').setDescription('Race your hatchling against rival clans'))
    .addSubcommand(s => s.setName('rob').setDescription('Rob a rival clan treasury (virtual)'))
    .addSubcommand(s => s.setName('protect').setDescription('Protect the crown / clan treasure'))
    .addSubcommand(s => s.setName('trade').setDescription('Trade clan collectibles'))
    .addSubcommand(s => s.setName('wager').setDescription('Wager virtual clan tokens')
      .addIntegerOption(o => o.setName('amount').setDescription('Tokens to wager (1-100)').setMinValue(1).setMaxValue(100)))
    .addSubcommand(s => s.setName('sabotage').setDescription('Sabotage a rival clan bonus'))
    .addSubcommand(s => s.setName('revenge').setDescription('Challenge a clan that attacked yours'))
    .addSubcommand(s => s.setName('streak').setDescription('Your daily clan participation streak'))
    .addSubcommand(s => s.setName('trophy').setDescription('Clan trophies and wall of fame'))
    .addSubcommand(s => s.setName('loan').setDescription('Apply for the Clan Loan from the Swamp Bank (Swampology.com)')
      .addIntegerOption(o => o.setName('amount').setDescription('Swamp Bucks amount (optional - bank terms apply)').setMinValue(1))),
  new SlashCommandBuilder().setName('throne').setDescription('The Croc Throne: exclusive royal lounge, separate from clan')
    .addSubcommand(s => s.setName('panel').setDescription('Admin: post + pin the lounge in the Croc Throne channel'))
    .addSubcommand(s => s.setName('seat').setDescription('Take a seat: your avatar on the throne'))
    .addSubcommand(s => s.setName('portrait').setDescription('Generate your personalized Royal Portrait'))
    .addSubcommand(s => s.setName('guestbook').setDescription('Read the royal guestbook'))
    .addSubcommand(s => s.setName('roles').setDescription('Admin: post + pin the Croc Throne role picker'))
    .addSubcommand(s => s.setName('mensroles').setDescription('Admin: post + pin the Croc Throne men’s role picker')),
  new SlashCommandBuilder().setName('quilt').setDescription('Stitched in the Swamp: the community quilt - add your art patch')
    .addSubcommand(s => s.setName('start').setDescription('Admin: post + pin a 4x4 community quilt in this channel'))
    .addSubcommand(s => s.setName('add').setDescription('Stitch your artwork into an open quilt square')
      .addAttachmentOption(o => o.setName('image').setDescription('Your artwork (PNG, JPG or WebP)').setRequired(true))
      .addStringOption(o => o.setName('square').setDescription('Open square, A1 to D4').setRequired(true)
        .addChoices(...QUILT_SQUARES.map(sq => ({ name: sq, value: sq }))))
      .addStringOption(o => o.setName('thread').setDescription('Thread colour for your stitches')
        .addChoices(...QUILT_THREADS.map(([id, label]) => ({ name: label, value: id })))))
    .addSubcommand(s => s.setName('view').setDescription('See the quilt up close (full-size flat or finished draped)')
      .addStringOption(o => o.setName('style').setDescription('Which view')
        .addChoices({ name: 'Full-size flat', value: 'flat' }, { name: 'Draped on the sofa (when complete)', value: 'draped' })))
    .addSubcommand(s => s.setName('remove').setDescription('Admin: unpick a patch from a square')
      .addStringOption(o => o.setName('square').setDescription('Square to clear').setRequired(true)
        .addChoices(...QUILT_SQUARES.map(sq => ({ name: sq, value: sq })))))
    .addSubcommand(s => s.setName('reset').setDescription('Admin: start a fresh quilt in this channel')),
  admin(new SlashCommandBuilder().setName('kinggift').setDescription('Admin: Swamp Bucks gifts from the King, claimed automatically by username')
    .addSubcommand(s => s.setName('add').setDescription('Queue a gift for a Discord username - lands when they are next active')
      .addStringOption(o => o.setName('username').setDescription('Discord username (not display name)').setRequired(true))
      .addIntegerOption(o => o.setName('amount').setDescription('Swamp Bucks amount').setRequired(true).setMinValue(1).setMaxValue(1000000))
      .addStringOption(o => o.setName('reason').setDescription('Reason shown in the announcement')))
    .addSubcommand(s => s.setName('list').setDescription('Pending and claimed King gifts'))),
  new SlashCommandBuilder().setName('pet').setDescription('Your swamp pet: gallery, watch, habits, journal, call, feed, wash, play, sleep, visit')
    .addSubcommand(s => s.setName('list').setDescription('Gallery of your pets with portrait, name and current activity'))
    .addSubcommand(s => s.setName('view').setDescription('Your pet profile card: portrait, species, mood, last sighting')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('watch').setDescription('Watch your pet live - looping GIF of what it is doing now')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('habits').setDescription('Habits your pet has shown you - tap one to watch it again')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('journal').setDescription('Dated sightings of your pet')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('call').setDescription('Call your pet and see how it answers')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('feed').setDescription('Feed your pet from its food bowl - watch it eat')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('wash').setDescription('Wash your pet - bubbles, then a water shower')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('play').setDescription('Fetch: your pet races the track for raw meat')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('sleep').setDescription('Your pet curls up in its pet bed to sleep')
      .addStringOption(o => o.setName('name').setDescription('Your pet\'s name').setAutocomplete(true)))
    .addSubcommand(s => s.setName('panel').setDescription('Admin: post + pin the pets panel in the set Pets channel'))
    .addSubcommand(s => s.setName('visit').setDescription('Visit a member\'s pet gallery and watch their pet')
      .addUserOption(o => o.setName('member').setDescription('Whose pets to visit').setRequired(true))),
  setupPerms(new SlashCommandBuilder().setName('goldengator').setDescription('Admin: Golden Gator Awards ballot + results')
    .addSubcommand(s => s.setName('panel').setDescription('Post front page, flyer + ballot panel in croc-throne'))
    .addSubcommand(s => s.setName('results').setDescription('Private vote tally'))),
  setupPerms(new SlashCommandBuilder().setName('swampart').setDescription('Admin: Swamp Art Challenge voting panel + results')
    .addSubcommand(s => s.setName('panel').setDescription('Post + pin the voting panel in swamp-art (votes open 1 week)'))
    .addSubcommand(s => s.setName('results').setDescription('Private vote tally'))),
  new SlashCommandBuilder().setName('loans').setDescription('Swamp Bank loan plans, terms and your eligibility (private)'),
  new SlashCommandBuilder().setName('loan').setDescription('Swamp Bank loans - same book on Swampology.com and Discord (private)')
    .addSubcommand(s => s.setName('apply').setDescription('Apply for a Discord loan')
      .addStringOption(o => o.setName('plan').setDescription('Loan plan').setRequired(true)
        .addChoices({ name: 'Counting Loan', value: 'counting' }, { name: 'Bump Loan', value: 'bump' }, { name: 'Quest Loan', value: 'quest' }, { name: 'Store Loan', value: 'store' }, { name: 'Mystery Box Loan', value: 'mystery-box' }, { name: 'Clan Loan', value: 'clan' }))
      .addIntegerOption(o => o.setName('amount').setDescription('Swamp Bucks amount (optional - bank terms apply)').setMinValue(1)))
    .addSubcommand(s => s.setName('status').setDescription('Your loan balances, deadlines and offers (private)'))
    .addSubcommand(s => s.setName('repay').setDescription('Repay Swamp Bucks toward your loan')
      .addIntegerOption(o => o.setName('amount').setDescription('Swamp Bucks to repay').setRequired(true).setMinValue(1))
      .addStringOption(o => o.setName('loan').setDescription('Loan id (optional - bank applies it)')))
    .addSubcommand(s => s.setName('offer').setDescription('Offer a loan of your Swamp Bucks to another member')
      .addUserOption(o => o.setName('member').setDescription('Member to offer to').setRequired(true))
      .addIntegerOption(o => o.setName('amount').setDescription('Swamp Bucks amount').setRequired(true).setMinValue(1)))
    .addSubcommand(s => s.setName('accept').setDescription('Accept a loan offer sent to you')
      .addStringOption(o => o.setName('id').setDescription('Offer id (from /loan status)')))
    .addSubcommand(s => s.setName('decline').setDescription('Decline a loan offer sent to you')
      .addStringOption(o => o.setName('id').setDescription('Offer id (from /loan status)')))
    .addSubcommand(s => s.setName('cancel').setDescription('Cancel your pending loan application or offer')
      .addStringOption(o => o.setName('id').setDescription('Loan/offer id (from /loan status)'))),
  new SlashCommandBuilder().setName('scratch').setDescription('Your Voodoo Scratch Tickets inventory'),
  new SlashCommandBuilder().setName('bumps').setDescription('Your bump count and next Bump Milestone'),
  setupPerms(new SlashCommandBuilder().setName('showcasebumprewards').setDescription('Admin: post + pin the bump rewards showcase in the rewards channel')),
  new SlashCommandBuilder().setName('sports').setDescription('Bayou Sports: NHL + NFL live scoreboards'),
  new SlashCommandBuilder().setName('nhl').setDescription('Bayou Sports: NHL scores today'),
  new SlashCommandBuilder().setName('nfl').setDescription('Bayou Sports: NFL scores today'),
  new SlashCommandBuilder().setName('games').setDescription("Bayou Sports: today's NHL + NFL schedule"),
  new SlashCommandBuilder().setName('standings').setDescription('Bayou Sports: NHL + NFL standings')
    .addStringOption(o => o.setName('league').setDescription('League (default both)')
      .addChoices({ name: 'NHL', value: 'nhl' }, { name: 'NFL', value: 'nfl' })),
  setupPerms(new SlashCommandBuilder().setName('setswamproles').setDescription("Admin: post + pin the Swamp Roles panels in the king's commands channel")),
  ...buildRewardsCommands(),
  ].map(c => c.toJSON());
}

/** The current command set, built once - the same JSON the CLI registers
 *  and the bot auto-registers on boot (src/index.js). */
const commands = buildCommands();

async function main() {
  if (!config.token || !config.clientId || !config.guildId) {
    console.error('Missing DISCORD_TOKEN, CLIENT_ID or GUILD_ID in .env - cannot register commands.');
    process.exit(1);
  }
  const rest = new REST({ version: '10' }).setToken(config.token);
  const body = buildCommands();
  console.log(`Registering ${body.length} commands to guild ${config.guildId}...`);
  await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body });
  console.log('Done. Commands:', body.map(c => '/' + c.name).join(', '));
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { commands, buildCommands };
