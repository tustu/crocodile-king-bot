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
test('saved rewards id unknown: resolves exact rewards channel, saved config untouched',async()=>{
 const sent=[]; const msg={id:'w2',author:{id:'bot'},embeds:[{title:"👑 Women's Collection"}],pinned:false,
  pin:async()=>{msg.pinned=true;},edit:async()=>msg,delete:async()=>{}};
 const mk=(id,name)=>({id,name,send:async()=>{sent.push(id);return msg;},messages:{fetchPinned:async()=>[],fetch:async()=>[]}});
 const rewardsCh=mk('real-rewards','🏅rewards'), womensCh=mk('womens','womens-collection'), bumpCh=mk('bump','bump-rewards');
 const all=[rewardsCh,womensCh,bumpCh];
 const guild={id:'g',members:{me:{id:'bot'}},channels:{
  cache:{get:id=>all.find(c=>c.id===id)||null,values:()=>all.values()},
  fetch:async id=>{ if(!id) return new Map(all.map(c=>[c.id,c])); const e=new Error('Unknown Channel'); e.code=10003; throw e; }}};
 let patch=null;
 const ctx={config:{rewardsChannelId:'1582244595666784347',bumpRewardsChannelId:'1582864366007615568',guildId:'g'},
  client:{user:{id:'bot'}},store:{data:{rewards:{showcase:{}}},save(){},setConfig:p=>{patch=p;throw new Error('must not change saved config');}}};
 const r=await rewards.ensureRewardsCollections(ctx,guild,'womensMessageId');
 assert.equal(r.complete,true,r.reason); assert.deepEqual(sent,['real-rewards']);
 assert.equal(patch,null,'saved config not patched');
 assert.equal(ctx.config.rewardsChannelId,'1582244595666784347','saved rewards pick unchanged');
 assert.equal(ctx.config.bumpRewardsChannelId,'1582864366007615568','bump pick untouched');
});
test('no exact rewards channel: posts nowhere, error names reward channels seen',async()=>{
 const mk=(id,name)=>({id,name,send:async()=>{throw new Error('must not post');},messages:{fetchPinned:async()=>[],fetch:async()=>[]}});
 const all=[mk('womens','womens-collection'),mk('bump','🏅bump-rewards')];
 const guild={id:'g',members:{me:{id:'bot'}},channels:{
  cache:{get:id=>all.find(c=>c.id===id)||null,values:()=>all.values()},
  fetch:async id=>{ if(!id) return new Map(all.map(c=>[c.id,c])); const e=new Error('Unknown Channel'); e.code=10003; throw e; }}};
 const ctx={config:{rewardsChannelId:'gone',bumpRewardsChannelId:'bump',guildId:'g'},
  client:{user:{id:'bot'}},store:{data:{rewards:{showcase:{}}},save(){},setConfig:()=>{throw new Error('must not patch');}}};
 const r=await rewards.ensureRewardsCollections(ctx,guild,'womensMessageId');
 assert.equal(r.complete,false); assert.match(r.reason,/womens-collection|bump-rewards/);
 assert.equal(ctx.config.rewardsChannelId,'gone');
});
