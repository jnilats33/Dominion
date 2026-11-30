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
