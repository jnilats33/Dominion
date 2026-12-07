const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const t=require('../rule-tree.js');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function extract(name,next){const start=html.indexOf('    function '+name+'(');const end=html.indexOf(next,start);assert.ok(start>=0&&end>start);return html.slice(start,end);}
const ctx=vm.createContext({DominionRuleTree:t});
vm.runInContext(extract('recordRuleChange','    var ruleMovePending')+extract('ruleMoveApprovalBaseline','    async function proposeRuleMove'),ctx);
const rows=()=>t.normalize([{id:'a',title:'A'},{id:'b',parentId:'a',title:'B',createdBy:'Daisy'},{id:'c',title:'C'}]);
const baseline=(r,p={visible:true,editOwn:true})=>JSON.stringify(ctx.ruleMoveApprovalBaseline(r,'b','c',p));
test('description changes do not invalidate move baseline',()=>{const r=rows(),before=baseline(r);r[1].desc='new';assert.equal(baseline(r),before);});
test('ancestor lock invalidates baseline',()=>{const r=rows(),before=baseline(r);r[0].branchLocked=true;assert.notEqual(baseline(r),before);});
test('destination lock invalidates baseline',()=>{const r=rows(),before=baseline(r);r[2].branchLocked=true;assert.notEqual(baseline(r),before);});
test('permission changes invalidate baseline',()=>assert.notEqual(baseline(rows()),baseline(rows(),{visible:true,editOwn:false})));
test('history records before and after text without ledger changes',()=>{const r=rows(),next=rows(),room={rewardLedger:[{id:'item:b',amount:5}]};next[1].desc='new';const ledger=JSON.stringify(room.rewardLedger);ctx.recordRuleChange(room,r,next,'Master','Regel bearbeitet',1,'b');assert.equal(room.ruleHistory[0].changes[0].before.desc,'');assert.equal(room.ruleHistory[0].changes[0].after.desc,'new');assert.equal(JSON.stringify(room.rewardLedger),ledger);});
test('deletion history retains old properties and ledger',()=>{const r=rows(),room={rewardLedger:[{id:'item:b',amount:5}]};const ledger=JSON.stringify(room.rewardLedger);ctx.recordRuleChange(room,r,t.remove(r,'b','branch','Master'),'Master','Regel gelöscht',2,'b');assert.equal(room.ruleHistory[0].changes.find(x=>x.id==='b').before.title,'B');assert.equal(JSON.stringify(room.rewardLedger),ledger);});
test('approval history avoids duplicate activity event',()=>{const r=rows(),room={activityFeed:[]};ctx.recordRuleChange(room,r,t.move(r,'b','c',null,'Master'),'Master','Antrag freigegeben',3,'b');assert.equal(room.ruleHistory.length,1);assert.equal(room.activityFeed.length,0);});
test('no-op does not create history',()=>{const r=rows(),room={};ctx.recordRuleChange(room,r,r,'Master','noop',4,'b');assert.equal(room.ruleHistory,undefined);});

test('missing permission values survive Firebase null removal',()=>{const b=JSON.parse(baseline(rows()));assert.deepEqual(b.permissions,[true,'unset',true,'unset','unset']);assert.ok(b.permissions.every(x=>x!==null));});

function receiptHarness(a,mode=false){
  const storage=new Map(), messages=[];
  let server=[structuredClone(a)], writes=0;
  const sandbox=vm.createContext({discretionEnabled:()=>mode,currentRole:'Daisy',appState:{mgmtApplications:[structuredClone(a)]},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    location:{hostname:'jnilats33.github.io',pathname:'/Dominion/'},firebaseRoomPathPending:'room',DEFAULT_ROOM_CODE:'room',
    productionRoomLoaded:true,productionSyncConflict:false,testAuthUser:{},testAuthRole:'Daisy',isApplyingRemoteUpdate:false,
    showToast:m=>messages.push(m),renderDashboard(){},renderMgmtApplications(){},
    firebaseDbRef:{child(key){assert.equal(key,'mgmtApplications');return {transaction(update,done){const next=update(structuredClone(server));if(next!==undefined){server=next;writes++;}done(null,next!==undefined,{val:()=>structuredClone(server)});}}}}});
  vm.runInContext(html.match(/function isProductionClient\(\)\{[^\n]+\}/)[0],sandbox);
  sandbox.window={};
  vm.runInContext(extract('applicationAuthor','    function ruleUnreadEvents')+extract('mgmtDecisionReadKey','    function renderDashboard()'),sandbox);
  return {sandbox,messages,get server(){return server;},get writes(){return writes;}};
}
for(const action of ['edit','move','delete']){
  test('Daisy can acknowledge '+action+' proposal for Master rule',async()=>{
    const a={id:'p',category:'regeln',action,submittedBy:'Daisy',item:{createdBy:'Master'},status:'approved',decidedAt:1};
    const h=receiptHarness(a);
    assert.equal(h.sandbox.isMgmtDecisionUnread(a),true);
    await h.sandbox.acknowledgeMgmtDecision('p');
    assert.equal(h.writes,1);
    assert.ok(h.server[0].readByDaisyAt>=1);
    assert.equal(h.sandbox.isMgmtDecisionUnread(a),false);
  });
}
test('legacy applications retain author fallback and can be acknowledged',async()=>{
  const a={id:'p',item:{createdBy:'Daisy'},status:'rejected',decidedAt:1};
  const h=receiptHarness(a);
  assert.equal(h.sandbox.isMgmtDecisionUnread(a),true);
  await h.sandbox.acknowledgeMgmtDecision('p');
  assert.equal(h.writes,1);
});
test('already acknowledged decisions do not create another unread badge or write',async()=>{
  const a={id:'p',submittedBy:'Daisy',item:{createdBy:'Master'},status:'approved',decidedAt:1,readByDaisyAt:2};
  const h=receiptHarness(a);
  assert.equal(h.sandbox.isMgmtDecisionUnread(a),false);
  await h.sandbox.acknowledgeMgmtDecision('p');
  assert.equal(h.writes,0);
});

test('protected mode does not acknowledge sensitive rule decisions',async()=>{const a={id:'p',submittedBy:'Daisy',category:'regeln',status:'approved',decidedAt:1};const h=receiptHarness(a,true);assert.equal(h.sandbox.isMgmtDecisionUnread(a),false);await h.sandbox.acknowledgeMgmtDecision('p');assert.equal(h.writes,0);});
