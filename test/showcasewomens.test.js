const test=require('node:test'); const assert=require('node:assert');
const rewards=require('../src/rewards');
test('/showcasewomens registered, 94 commands, staff-gated',()=>{
 const {buildCommands}=require('../src/deploy-commands'); const cmds=buildCommands();
 assert.equal(cmds.length,94); const sc=cmds.find(c=>c.name==='showcasewomens');
 assert.ok(sc); assert.ok(sc.default_member_permissions);
});
test('womens only: posts exactly one pinned, duplicate-safe, rewards channel strict',async()=>{
 const sent=[]; let pinned=false;
 const msg={id:'w1',author:{id:'bot'},embeds:[{title:"👑 Women's Collection"}],pinned:false,
  pin:async()=>{pinned=true;msg.pinned=true;},edit:async p=>msg,delete:async()=>{}};
 const channel={id:'rew',send:async p=>{sent.push(msg);return msg;},messages:{fetchPinned:async()=>[],fetch:async()=>sent,
  send:async p=>{sent.push(msg);return msg;}}};
 const guild={id:'g',members:{me:{id:'bot'}},channels:{cache:{get:id=>id==='rew'?channel:null},fetch:async id=>id==='rew'?channel:null}};
 const ctx={config:{rewardsChannelId:'rew',guildId:'g'},client:{user:{id:'bot'}},store:{data:{rewards:{showcase:{}}},save(){}}};
 // panelPost may resolve differently; if ensure fails due mock shape, surface reason
 const r1=await rewards.ensureRewardsCollections(ctx,guild,'womensMessageId');
 assert.equal(r1.complete,true,r1.reason); assert.equal(sent.length,1); assert.equal(pinned,true);
 const r2=await rewards.ensureRewardsCollections(ctx,guild,'womensMessageId');
 assert.equal(r2.complete,true,r2.reason); assert.equal(sent.length,1);
});
