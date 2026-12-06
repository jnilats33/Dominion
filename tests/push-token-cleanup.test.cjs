const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../functions/index.js'),'utf8');
const start=source.indexOf('async function removeInvalidPushToken(');
const end=source.indexOf('async function notifyRole(',start);
assert.ok(start>=0&&end>start);
function harness(initial){
 let value=initial;
 const fn=vm.runInNewContext(source.slice(start,end)+';removeInvalidPushToken',{ROOM:'production',getDatabase:()=>({ref:path=>{assert.equal(path,'pushDevices/production/Daisy/device');return {transaction:async update=>{const next=update(value);if(next!==undefined)value=next;return {committed:next!==undefined};}};}})});
 return {fn,get value(){return value;}};
}
test('invalid current token is removed atomically',async()=>{const h=harness({token:'old'});assert.equal((await h.fn('Daisy','device','old')).committed,true);assert.equal(h.value,null);});
test('renewed token survives stale FCM response',async()=>{const h=harness({token:'new'});assert.equal((await h.fn('Daisy','device','old')).committed,false);assert.equal(h.value.token,'new');});
test('already absent device is not recreated',async()=>{const h=harness(null);assert.equal((await h.fn('Daisy','device','old')).committed,false);assert.equal(h.value,null);});
