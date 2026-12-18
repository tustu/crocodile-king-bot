'use strict';
/** Slash definitions for THE SWAMP Rewards & Drops (src/rewards.js).
 *  Kept apart from deploy-commands.js so the collectible system reads
 *  as one piece; buildCommands() spreads these in. */
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { QUEENS, DOLLS, BOX_DESIGNS, REWARD_ITEMS, REWARD_ROLES, RARITIES } = require('./rewards');

const staff = (c) => c.setDefaultMemberPermissions(
  PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild);
const queenChoices = QUEENS.map(c => ({ name: c.name, value: c.key }));
const dollChoices = DOLLS.map(c => ({ name: c.name, value: c.key }));
const boxChoices = BOX_DESIGNS.map(b => ({ name: b.name, value: b.id }));
const itemChoices = REWARD_ITEMS.map(i => ({ name: i.name, value: i.id }));
const roleChoices = REWARD_ROLES.map(r => ({ name: r.name, value: r.key }));

function cardGroup(name, description, optName, choices, label) {
  return new SlashCommandBuilder().setName(name).setDescription(description)
    .addSubcommand(s => s.setName('showcase').setDescription(`Display the entire ${label} collection`))
    .addSubcommand(s => s.setName('collection').setDescription(`Display your collected ${label} cards`))
    .addSubcommand(s => s.setName('missing').setDescription(`Display locked and missing ${label} cards`))
    .addSubcommand(s => s.setName('inspect').setDescription(`View a specific ${optName}'s full card`)
      .addStringOption(o => o.setName(optName).setDescription(`Which ${optName}`).setRequired(true).addChoices(...choices)))
    .addSubcommand(s => s.setName('rare').setDescription(`Display rare ${label} cards`))
    .addSubcommand(s => s.setName('download').setDescription(`Receive the individual image file for an owned ${optName} card`)
      .addStringOption(o => o.setName(optName).setDescription(`Which ${optName}`).setRequired(true).addChoices(...choices)))
    .addSubcommand(s => s.setName('favourite').setDescription(`Select your favourite ${optName}`)
      .addStringOption(o => o.setName(optName).setDescription(`Which ${optName}`).setRequired(true).addChoices(...choices)))
    .addSubcommand(s => s.setName('progress').setDescription(`Show your ${label} collection completion`));
}

function buildRewardsCommands() {
  return [
    new SlashCommandBuilder().setName('rewards').setDescription('THE SWAMP rewards board')
      .addSubcommand(s => s.setName('panel').setDescription('Admin: post + pin the rewards board in the Rewards channel')),
    new SlashCommandBuilder().setName('mysterybox').setDescription('Mystery Boxes: win the Mystery Box Holder role, a Swamp Queen and a Voodoo Doll card')
      .addSubcommand(s => s.setName('claim').setDescription('Claim an available mystery box'))
      .addSubcommand(s => s.setName('reveal').setDescription('Play the shaking firecracker reveal on a box you own - two cards, box stays sealed'))
      .addSubcommand(s => s.setName('collection').setDescription('Display all your collected mystery boxes'))
      .addSubcommand(s => s.setName('showcase').setDescription('Display every available box design'))
      .addSubcommand(s => s.setName('rarity').setDescription('Show the rarity levels and drop chances'))
      .addSubcommand(s => s.setName('history').setDescription('Show your previously won boxes and rewards'))
      .addSubcommand(s => s.setName('winners').setDescription('Display recent mystery box winners'))
      .addSubcommand(s => s.setName('remaining').setDescription('Show how many limited edition boxes remain'))
      .addSubcommand(s => s.setName('inspect').setDescription('View a specific box collectible')
        .addStringOption(o => o.setName('box').setDescription('Which box design').addChoices(...boxChoices))),
    cardGroup('queens', 'Swamp Queens collectible cards - all 13 to collect', 'queen', queenChoices, 'Swamp Queens'),
    cardGroup('voodoodolls', 'Voodoo Doll collectible cards - all 13 to collect', 'doll', dollChoices, 'Voodoo Dolls'),
    new SlashCommandBuilder().setName('menscollection').setDescription("Men's Collection: Swamp Kings, men's voodoo dolls and Swamp Relics")
      .addSubcommand(s => s.setName('showcase').setDescription("Display the entire men's collection"))
      .addSubcommand(s => s.setName('collection').setDescription("Display your collected men's collectibles"))
      .addSubcommand(s => s.setName('missing').setDescription("Display locked and missing men's collectibles"))
      .addSubcommand(s => s.setName('inspect').setDescription('View a specific King, doll or Relic')
        .addStringOption(o => o.setName('item').setDescription('e.g. king:lucky, mendoll:gator-doll, relic:glass-rig').setRequired(true)))
      .addSubcommand(s => s.setName('carousel').setDescription('Open the 3D card carousel for the Swamp Kings')),
    new SlashCommandBuilder().setName('menstickers').setDescription("Men's Stickers collectible set")
      .addSubcommand(s => s.setName('showcase').setDescription("Display the entire men's sticker set"))
      .addSubcommand(s => s.setName('collection').setDescription('Display your collected stickers'))
      .addSubcommand(s => s.setName('missing').setDescription('Display locked and missing stickers'))
      .addSubcommand(s => s.setName('inspect').setDescription('View a specific sticker')
        .addStringOption(o => o.setName('item').setDescription('e.g. sticker:bud or Lucky').setRequired(true)))
      .addSubcommand(s => s.setName('carousel').setDescription('Open the 3D card carousel for the stickers')),
    new SlashCommandBuilder().setName('carousel').setDescription('3D Card Carousel: flip collectibles, play signature sounds')
      .addSubcommand(s => s.setName('open').setDescription('Open the carousel for a collection')
        .addStringOption(o => o.setName('collection').setDescription('Which collection').setRequired(true)
          .addChoices(
            { name: 'Swamp Queens', value: 'queens' }, { name: 'Voodoo Dolls', value: 'dolls' },
            { name: 'Swamp Kings', value: 'kings' }, { name: "Men's Voodoo Dolls", value: 'mendolls' },
            { name: 'Swamp Relics', value: 'relics' }, { name: "Men's Stickers", value: 'stickers' },
            { name: 'Swamp Organs', value: 'organs' }, { name: 'Lighter Collection', value: 'lighters' }))),
    new SlashCommandBuilder().setName('collection').setDescription('Your personal collectible showcase - queens, dolls, boxes, completion')
      .addSubcommand(s => s.setName('view').setDescription('Generate your personal visual collection showcase'))
      .addSubcommand(s => s.setName('member').setDescription("View another member's public collection")
        .addUserOption(o => o.setName('user').setDescription('Whose collection').setRequired(true)))
      .addSubcommand(s => s.setName('complete').setDescription('Display your completed collections'))
      .addSubcommand(s => s.setName('missing').setDescription('Display all missing collectibles'))
      .addSubcommand(s => s.setName('duplicates').setDescription('Display duplicate items available for trading'))
      .addSubcommand(s => s.setName('rare').setDescription('Display your rarest collectibles'))
      .addSubcommand(s => s.setName('stats').setDescription('Display total items, rarities and completion'))
      .addSubcommand(s => s.setName('leaderboard').setDescription("Rank the server's collectors"))
      .addSubcommand(s => s.setName('inventory').setDescription('View every owned reward'))
      .addSubcommand(s => s.setName('privacy').setDescription('Choose whether your collection is public or private')
        .addBooleanOption(o => o.setName('public').setDescription('True = public, false = private'))),
    new SlashCommandBuilder().setName('trade').setDescription('Trade collectible cards and boxes - both members confirm')
      .addSubcommand(s => s.setName('offer').setDescription('Offer a collectible to another member')
        .addUserOption(o => o.setName('user').setDescription('Who you are offering to').setRequired(true))
        .addStringOption(o => o.setName('item').setDescription('What you offer, e.g. queen:kb, doll:nyx, box:royal').setRequired(true))
        .addStringOption(o => o.setName('want').setDescription('What you want back, e.g. doll:nyx (blank = gift-style offer)')))
      .addSubcommand(s => s.setName('accept').setDescription('Accept a pending trade')
        .addStringOption(o => o.setName('trade').setDescription('Trade ID (blank = your latest offer)')))
      .addSubcommand(s => s.setName('decline').setDescription('Decline a trade')
        .addStringOption(o => o.setName('trade').setDescription('Trade ID (blank = your latest offer)')))
      .addSubcommand(s => s.setName('cancel').setDescription('Cancel your pending offer')
        .addStringOption(o => o.setName('trade').setDescription('Trade ID (blank = your latest offer)')))
      .addSubcommand(s => s.setName('browse').setDescription('View collectibles available for trade'))
      .addSubcommand(s => s.setName('wishlist').setDescription('Display your wanted collectibles'))
      .addSubcommand(s => s.setName('history').setDescription('Display your completed trades')),
    new SlashCommandBuilder().setName('gift').setDescription('Gift an owned collectible to another member')
      .addSubcommand(s => s.setName('card').setDescription('Gift an owned collectible card')
        .addUserOption(o => o.setName('user').setDescription('Who receives it').setRequired(true))
        .addStringOption(o => o.setName('item').setDescription('The card, e.g. queen:kb or doll:nyx').setRequired(true)))
      .addSubcommand(s => s.setName('box').setDescription('Gift an owned mystery box collectible')
        .addUserOption(o => o.setName('user').setDescription('Who receives it').setRequired(true))
        .addStringOption(o => o.setName('item').setDescription('Box design').setRequired(true).addChoices(...boxChoices))),
    new SlashCommandBuilder().setName('wishlist').setDescription('Your collectible wishlist')
      .addSubcommand(s => s.setName('add').setDescription('Add a collectible to your wishlist')
        .addStringOption(o => o.setName('item').setDescription('The card, e.g. queen:kb').setRequired(true)))
      .addSubcommand(s => s.setName('remove').setDescription('Remove a wanted collectible')
        .addStringOption(o => o.setName('item').setDescription('The card, e.g. queen:kb').setRequired(true)))
      .addSubcommand(s => s.setName('view').setDescription('Display your wishlist')),
    new SlashCommandBuilder().setName('weekly').setDescription('Your free weekly reward')
      .addSubcommand(s => s.setName('claim').setDescription('Claim your weekly reward')),
    new SlashCommandBuilder().setName('drop').setDescription('Free community reward drops')
      .addSubcommand(s => s.setName('claim').setDescription('Claim an active community drop'))
      .addSubcommand(s => s.setName('active').setDescription('Display currently available drops'))
      .addSubcommand(s => s.setName('countdown').setDescription('Show when the next scheduled drop begins'))
      .addSubcommand(s => s.setName('history').setDescription('View your previous drops and rewards'))
      .addSubcommand(s => s.setName('winners').setDescription('Display recent drop winners')),
    new SlashCommandBuilder().setName('reward').setDescription('Reward items you hold: VIP access, custom artwork, role colours')
      .addSubcommand(s => s.setName('redeem').setDescription('Redeem an earned reward')
        .addStringOption(o => o.setName('item').setDescription('Reward to redeem').setRequired(true).addChoices(...itemChoices))
        .addStringOption(o => o.setName('details').setDescription('For custom art: colours, username, characters, themes')))
      .addSubcommand(s => s.setName('history').setDescription('Display all previously earned rewards'))
      .addSubcommand(s => s.setName('showcase').setDescription('Display every available reward'))
      .addSubcommand(s => s.setName('download').setDescription('Receive the image for an owned reward')
        .addStringOption(o => o.setName('item').setDescription('Reward name').setRequired(true))),
    new SlashCommandBuilder().setName('booster').setDescription("Lucky & KB's Royal Booster Vault - booster rewards")
      .addSubcommand(s => s.setName('vault').setDescription("Display Lucky and KB's exclusive reward vault"))
      .addSubcommand(s => s.setName('claim').setDescription('Claim your weekly booster reward'))
      .addSubcommand(s => s.setName('perks').setDescription('Display available booster benefits'))
      .addSubcommand(s => s.setName('collection').setDescription('Display exclusive booster collectibles'))
      .addSubcommand(s => s.setName('mysterybox').setDescription('Claim your monthly booster mystery box'))
      .addSubcommand(s => s.setName('status').setDescription('Check your booster status'))
      .addSubcommand(s => s.setName('voicechannel').setDescription('Request your personal voice channel'))
      .addSubcommand(s => s.setName('permissions').setDescription('Request approved personal VC permissions')
        .addStringOption(o => o.setName('details').setDescription('What permissions you need')))
      .addSubcommand(s => s.setName('customise').setDescription('Request custom artwork or role rewards')
        .addStringOption(o => o.setName('details').setDescription('What you want made')))
      .addSubcommand(s => s.setName('walloffame').setDescription('Display recognized server boosters'))
      .addSubcommand(s => s.setName('anniversary').setDescription('Display your boosting milestone')),
    new SlashCommandBuilder().setName('artwork').setDescription('Exclusive collectible artwork rewards')
      .addSubcommand(s => s.setName('showcase').setDescription('Display available digital artwork'))
      .addSubcommand(s => s.setName('collection').setDescription('Display your owned artwork'))
      .addSubcommand(s => s.setName('download').setDescription('Receive an owned artwork file')
        .addStringOption(o => o.setName('item').setDescription('Artwork name').setRequired(true))),
    new SlashCommandBuilder().setName('pfp').setDescription('Custom profile picture rewards')
      .addSubcommand(s => s.setName('claim').setDescription('Redeem a custom profile picture reward')
        .addStringOption(o => o.setName('details').setDescription('Colours, username, characters, themes')))
      .addSubcommand(s => s.setName('animated').setDescription('Redeem an animated PFP reward')
        .addStringOption(o => o.setName('details').setDescription('Colours, username, characters, themes'))),
    new SlashCommandBuilder().setName('banner').setDescription('Custom Discord banner rewards')
      .addSubcommand(s => s.setName('claim').setDescription('Redeem a custom Discord banner')
        .addStringOption(o => o.setName('details').setDescription('Colours, username, characters, themes')))
      .addSubcommand(s => s.setName('animated').setDescription('Redeem an animated GIF banner')
        .addStringOption(o => o.setName('details').setDescription('Colours, username, characters, themes'))),
    new SlashCommandBuilder().setName('sticker').setDescription('Custom sticker rewards')
      .addSubcommand(s => s.setName('collection').setDescription('Display your collected stickers'))
      .addSubcommand(s => s.setName('download').setDescription('Receive an individual sticker')
        .addStringOption(o => o.setName('item').setDescription('Sticker name').setRequired(true)))
      .addSubcommand(s => s.setName('claim').setDescription('Redeem a custom sticker reward')
        .addStringOption(o => o.setName('details').setDescription('Colours, characters, themes'))),
    new SlashCommandBuilder().setName('emoji').setDescription('Custom emoji rewards')
      .addSubcommand(s => s.setName('collection').setDescription('Display your collected emojis'))
      .addSubcommand(s => s.setName('download').setDescription('Receive an individual emoji')
        .addStringOption(o => o.setName('item').setDescription('Emoji name').setRequired(true)))
      .addSubcommand(s => s.setName('claim').setDescription('Redeem a custom emoji reward')
        .addStringOption(o => o.setName('details').setDescription('Colours, characters, themes'))),
    new SlashCommandBuilder().setName('customdoll').setDescription('Personalized voodoo doll character rewards')
      .addSubcommand(s => s.setName('claim').setDescription('Redeem a personalized voodoo doll design')
        .addStringOption(o => o.setName('details').setDescription('Colours, username, characters, themes')))
      .addSubcommand(s => s.setName('status').setDescription('Check your custom artwork request')),
    new SlashCommandBuilder().setName('roles').setDescription('Exclusive reward roles and custom colours')
      .addSubcommand(s => s.setName('showcase').setDescription('Display all obtainable reward roles'))
      .addSubcommand(s => s.setName('owned').setDescription('Display your earned roles'))
      .addSubcommand(s => s.setName('redeem').setDescription('Redeem an eligible role reward')
        .addStringOption(o => o.setName('role').setDescription('Role to redeem').setRequired(true).addChoices(...roleChoices)))
      .addSubcommand(s => s.setName('colour').setDescription('Request your eligible custom role colour')
        .addStringOption(o => o.setName('hex').setDescription('Hex colour, e.g. #ab47bc').setRequired(true))),
    new SlashCommandBuilder().setName('titles').setDescription('Exclusive achievement titles')
      .addSubcommand(s => s.setName('showcase').setDescription('Display available achievement titles'))
      .addSubcommand(s => s.setName('owned').setDescription('Display your unlocked titles'))
      .addSubcommand(s => s.setName('equip').setDescription('Select your active title')
        .addStringOption(o => o.setName('title').setDescription('Exact title name').setRequired(true)))
      .addSubcommand(s => s.setName('unequip').setDescription('Remove your selected title')),
    new SlashCommandBuilder().setName('achievements').setDescription('Your achievements')
      .addSubcommand(s => s.setName('view').setDescription('Display your achievements'))
      .addSubcommand(s => s.setName('missing').setDescription('Display locked achievements'))
      .addSubcommand(s => s.setName('leaderboard').setDescription('Display achievement rankings')),
    new SlashCommandBuilder().setName('vip').setDescription('Temporary VIP voice channel access')
      .addSubcommand(s => s.setName('claim').setDescription('Redeem temporary VIP access'))
      .addSubcommand(s => s.setName('status').setDescription('Check remaining VIP access time'))
      .addSubcommand(s => s.setName('perks').setDescription('Display available VIP privileges'))
      .addSubcommand(s => s.setName('lounge').setDescription('Display accessible VIP voice channels'))
      .addSubcommand(s => s.setName('history').setDescription('Display previous VIP rewards')),
    new SlashCommandBuilder().setName('host').setDescription('Volunteer Swamp Hosts - Raven, Lilith, Venom and Ember host rewards')
      .addSubcommand(s => s.setName('apply').setDescription('Volunteer to become an event host')
        .addStringOption(o => o.setName('note').setDescription('Anything staff should know')))
      .addSubcommand(s => s.setName('schedule').setDescription('Display events needing hosts'))
      .addSubcommand(s => s.setName('volunteer').setDescription('Volunteer for a specific event')
        .addStringOption(o => o.setName('event').setDescription('Event name').setRequired(true)))
      .addSubcommand(s => s.setName('cancel').setDescription('Withdraw from hosting an event')
        .addStringOption(o => o.setName('event').setDescription('Event name').setRequired(true)))
      .addSubcommand(s => s.setName('profile').setDescription('Display your host statistics'))
      .addSubcommand(s => s.setName('rewards').setDescription('Display eligible host rewards'))
      .addSubcommand(s => s.setName('claim').setDescription('Claim an earned host reward'))
      .addSubcommand(s => s.setName('leaderboard').setDescription('Display active community hosts'))
      .addSubcommand(s => s.setName('history').setDescription('Display previously hosted events'))
      .addSubcommand(s => s.setName('walloffame').setDescription('Recognize dedicated volunteer hosts'))
      .addSubcommand(s => s.setName('start').setDescription('Start an approved event')
        .addStringOption(o => o.setName('event').setDescription('Event name').setRequired(true)))
      .addSubcommand(s => s.setName('finish').setDescription('Complete an event and record participation')
        .addStringOption(o => o.setName('event').setDescription('Event name').setRequired(true))),
    new SlashCommandBuilder().setName('season').setDescription('Seasonal collections and mystery boxes')
      .addSubcommand(s => s.setName('showcase').setDescription('Display the current seasonal collection'))
      .addSubcommand(s => s.setName('claim').setDescription('Claim an available seasonal reward'))
      .addSubcommand(s => s.setName('collection').setDescription('Display your owned seasonal items'))
      .addSubcommand(s => s.setName('countdown').setDescription('Display when the season ends'))
      .addSubcommand(s => s.setName('limited').setDescription('Display limited edition collectibles'))
      .addSubcommand(s => s.setName('archive').setDescription('Display retired seasonal collections')),
    new SlashCommandBuilder().setName('christmas').setDescription('Christmas rewards and mystery boxes')
      .addSubcommand(s => s.setName('showcase').setDescription('Display all Christmas rewards'))
      .addSubcommand(s => s.setName('collection').setDescription('Display your owned Christmas collectibles'))
      .addSubcommand(s => s.setName('mysterybox').setDescription('Claim an available Christmas mystery box')),
    new SlashCommandBuilder().setName('gingerbread').setDescription('Gingerbread voodoo collectibles')
      .addSubcommand(s => s.setName('collection').setDescription('Display gingerbread voodoo collectibles')),
    new SlashCommandBuilder().setName('bunny').setDescription('Voodoo rabbit collectibles')
      .addSubcommand(s => s.setName('collection').setDescription('Display voodoo rabbit collectibles')),
    staff(new SlashCommandBuilder().setName('rewardadmin').setDescription('Staff: reward admin - grant, revoke, stock, rarity, audit, backup')
      .addSubcommand(s => s.setName('setup').setDescription('Adopt the 15 reward roles + counting/rewards channels by exact name'))
      .addSubcommand(s => s.setName('grant').setDescription('Manually award a reward')
        .addUserOption(o => o.setName('user').setDescription('Member to award').setRequired(true))
        .addStringOption(o => o.setName('reward').setDescription('bucks:100, box:royal, item:vip-24h, role:midnight-royalty, queen:kb').setRequired(true)))
      .addSubcommand(s => s.setName('revoke').setDescription('Remove an incorrectly awarded reward')
        .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true))
        .addStringOption(o => o.setName('reward').setDescription('queen:kb, item:vip-24h or role:midnight-royalty').setRequired(true)))
      .addSubcommand(s => s.setName('create').setDescription('Register a new reward')
        .addStringOption(o => o.setName('name').setDescription('Reward name').setRequired(true))
        .addStringOption(o => o.setName('kind').setDescription('Kind, e.g. artwork, gingerbread, bunny, christmas'))
        .addStringOption(o => o.setName('rarity').setDescription('Rarity').addChoices(...RARITIES.map(r => ({ name: r.name, value: r.id })))))
      .addSubcommand(s => s.setName('edit').setDescription('Edit an existing reward')
        .addStringOption(o => o.setName('name').setDescription('Reward name').setRequired(true))
        .addStringOption(o => o.setName('kind').setDescription('Kind'))
        .addStringOption(o => o.setName('rarity').setDescription('Rarity').addChoices(...RARITIES.map(r => ({ name: r.name, value: r.id })))))
      .addSubcommand(s => s.setName('stock').setDescription('Set limited edition quantities')
        .addStringOption(o => o.setName('design').setDescription('Box design').setRequired(true).addChoices(...boxChoices))
        .addIntegerOption(o => o.setName('amount').setDescription('How many remain').setRequired(true)))
      .addSubcommand(s => s.setName('rarity').setDescription('Configure rarity and drop probabilities')
        .addIntegerOption(o => o.setName('common').setDescription('Common %'))
        .addIntegerOption(o => o.setName('rare').setDescription('Rare %'))
        .addIntegerOption(o => o.setName('epic').setDescription('Epic %'))
        .addIntegerOption(o => o.setName('legendary').setDescription('Legendary %'))
        .addIntegerOption(o => o.setName('mythical').setDescription('Mythical %')))
      .addSubcommand(s => s.setName('upload').setDescription('Register a new collectible image or GIF')
        .addStringOption(o => o.setName('name').setDescription('Collectible name').setRequired(true))
        .addAttachmentOption(o => o.setName('file').setDescription('The image or GIF file').setRequired(true)))
      .addSubcommand(s => s.setName('audit').setDescription('Display reward activity logs'))
      .addSubcommand(s => s.setName('backup').setDescription('Export reward inventory data'))
      .addSubcommand(s => s.setName('restore').setDescription('Restore inventory data from a backup')
        .addAttachmentOption(o => o.setName('file').setDescription('Backup JSON file').setRequired(true)))
      .addSubcommand(s => s.setName('counting').setDescription('Counting channel settings: Bucks per count, milestones')
        .addIntegerOption(o => o.setName('bucks').setDescription('Swamp Bucks per correct count'))
        .addIntegerOption(o => o.setName('milestone').setDescription('Milestone every N counts'))
        .addIntegerOption(o => o.setName('milestonebucks').setDescription('Milestone Bucks bonus'))
        .addIntegerOption(o => o.setName('current').setDescription('Set the current count')))),
    staff(new SlashCommandBuilder().setName('dropadmin').setDescription('Staff: community drop admin')
      .addSubcommand(s => s.setName('start').setDescription('Launch a community reward drop')
        .addStringOption(o => o.setName('reward').setDescription('bucks:100, box:royal, item:vip-24h, role:midnight-royalty, card:queen-kb').setRequired(true))
        .addIntegerOption(o => o.setName('stock').setDescription('How many can claim (default 1)')))
      .addSubcommand(s => s.setName('schedule').setDescription('Schedule an automatic reward drop')
        .addStringOption(o => o.setName('reward').setDescription('Reward spec').setRequired(true))
        .addIntegerOption(o => o.setName('minutes').setDescription('Minutes from now').setRequired(true))
        .addIntegerOption(o => o.setName('stock').setDescription('How many can claim (default 1)')))
      .addSubcommand(s => s.setName('end').setDescription('End an active drop'))
      .addSubcommand(s => s.setName('cancel').setDescription('Cancel scheduled drops'))),
    staff(new SlashCommandBuilder().setName('boxadmin').setDescription('Staff: mystery box admin')
      .addSubcommand(s => s.setName('spawn').setDescription('Release a mystery box into the rewards channel')
        .addStringOption(o => o.setName('design').setDescription('Box design').addChoices(...boxChoices))
        .addIntegerOption(o => o.setName('stock').setDescription('How many can claim (default 1)')))
      .addSubcommand(s => s.setName('schedule').setDescription('Schedule mystery box drops')
        .addIntegerOption(o => o.setName('minutes').setDescription('Minutes from now').setRequired(true))
        .addStringOption(o => o.setName('design').setDescription('Box design').addChoices(...boxChoices))
        .addIntegerOption(o => o.setName('stock').setDescription('How many can claim (default 1)')))
      .addSubcommand(s => s.setName('odds').setDescription('Show box drop probabilities'))
      .addSubcommand(s => s.setName('test').setDescription('Test the animated reveal without awarding items')
        .addStringOption(o => o.setName('design').setDescription('Box design').addChoices(...boxChoices)))
      .addSubcommand(s => s.setName('role').setDescription('Configure the automatic Mystery Box Holder role')
        .addRoleOption(o => o.setName('role').setDescription('The Mystery Box Holder role').setRequired(true)))),
    staff(new SlashCommandBuilder().setName('hostadmin').setDescription('Staff: Swamp Host admin')
      .addSubcommand(s => s.setName('approve').setDescription('Approve a volunteer host')
        .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))
      .addSubcommand(s => s.setName('remove').setDescription('Remove host privileges')
        .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))
      .addSubcommand(s => s.setName('reward').setDescription('Reward a volunteer host')
        .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))),
    staff(new SlashCommandBuilder().setName('eventadmin').setDescription('Staff: community event admin')
      .addSubcommand(s => s.setName('create').setDescription('Create an event')
        .addStringOption(o => o.setName('name').setDescription('Event name').setRequired(true))
        .addStringOption(o => o.setName('when').setDescription('When, e.g. Friday 9 PM Atlantic'))
        .addUserOption(o => o.setName('host').setDescription('Event host')))
      .addSubcommand(s => s.setName('assign').setDescription('Assign an approved host')
        .addStringOption(o => o.setName('event').setDescription('Event name').setRequired(true))
        .addUserOption(o => o.setName('host').setDescription('Event host').setRequired(true)))
      .addSubcommand(s => s.setName('cancel').setDescription('Cancel an event')
        .addStringOption(o => o.setName('event').setDescription('Event name').setRequired(true)))),
    staff(new SlashCommandBuilder().setName('showcase').setDescription('Staff: collection showcase posts')
      .addSubcommand(s => s.setName('publish').setDescription('Post + pin the queens and dolls showcases in the rewards channel')
        .addChannelOption(o => o.setName('channel').setDescription('Channel (default: rewards channel)')))
      .addSubcommand(s => s.setName('refresh').setDescription('Re-post the showcase messages')
        .addChannelOption(o => o.setName('channel').setDescription('Channel (default: rewards channel)')))
      .addSubcommand(s => s.setName('configure').setDescription('Show showcase wiring and buttons'))
      .addSubcommand(s => s.setName('games').setDescription('Post + pin THE SWAMP: HIGH LIFE and the pub game in the mini games channel')
        .addChannelOption(o => o.setName('channel').setDescription('Channel (default: mini games channel from /setup)')))),
    new SlashCommandBuilder().setName('counting').setDescription('Counting channel: extra Swamp Bucks + the Voodoo VIP role')
      .addSubcommand(s => s.setName('stats').setDescription('Your personal counting statistics'))
      .addSubcommand(s => s.setName('leaderboard').setDescription('Top counters'))
      .addSubcommand(s => s.setName('next').setDescription('Next reward milestone'))
      .addSubcommand(s => s.setName('rewards').setDescription('Available milestone rewards'))
      .addSubcommand(s => s.setName('record').setDescription('Server counting record'))
      .addSubcommand(s => s.setName('history').setDescription('Previously earned counting rewards'))
      .addSubcommand(s => s.setName('rules').setDescription('Display counting rules')),
    new SlashCommandBuilder().setName('swamphelp').setDescription('Display the complete rewards command directory'),
    new SlashCommandBuilder().setName('swamprewards').setDescription('Open the main rewards menu'),
    new SlashCommandBuilder().setName('swampprofile').setDescription('Display your Discord reward profile'),
    new SlashCommandBuilder().setName('swampstats').setDescription('Display your overall statistics'),
    new SlashCommandBuilder().setName('swampnotifications').setDescription('Manage reward and event notifications')
      .addBooleanOption(o => o.setName('on').setDescription('True = on, false = off')),
    new SlashCommandBuilder().setName('swampsupport').setDescription('Report a missing reward or collectible problem')
      .addStringOption(o => o.setName('issue').setDescription('What went wrong').setRequired(true)),
  ];
}

module.exports = { buildRewardsCommands };
