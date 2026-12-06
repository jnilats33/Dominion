const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../index.js'),'utf8');
const start=source.indexOf('const reminderZone =');
const end=source.indexOf('exports.sendProductionReminders',start);
assert.ok(start>=0&&end>start,'Reminder source boundaries');
const {reminderCandidates,reminderTime}=vm.runInNewContext(source.slice(start,end)+'\n;({reminderCandidates,reminderTime})',{createHash,ROLES:new Set(['Master','Daisy'])});
const at=Date.parse('2026-12-06T20:00:00Z');
function candidates(status,offset,now=at,extra={}){
 return reminderCandidates({mgmt:{aufgaben:[{id:'test',status,deadline:'2026-12-06T21:00',assignee:'Daisy',reminders:{enabled:true,recipient:'assignee',offsets:[offset],configuredAt:at-86400000,...extra}}]}},now);
}
test('open task at deadline',()=>assert.equal(candidates('open',0).length,1));
test('overdue task at deadline',()=>assert.equal(candidates('overdue',0).length,1));
test('completed task excluded',()=>assert.equal(candidates('done',0).length,0));
test('advance reminder while open',()=>assert.equal(candidates('open',5,at-300000).length,1));
test('overdue advance reminder excluded',()=>assert.equal(candidates('overdue',5,at-300000).length,0));
test('future reminder excluded',()=>assert.equal(candidates('open',0,at-1).length,0));
test('expired window excluded',()=>assert.equal(candidates('open',0,at+120000).length,0));
test('configuration after due excluded',()=>assert.equal(candidates('open',0,at+1000,{configuredAt:at+1}).length,0));
test('disabled reminder excluded',()=>assert.equal(candidates('open',0,at,{enabled:false}).length,0));
test('stable deduplication key across overdue transition',()=>assert.equal(candidates('open',0)[0].key,candidates('overdue',0)[0].key));
test('both recipients have distinct keys',()=>{const r=candidates('open',0,at,{recipient:'both'});assert.equal(r.length,2);assert.notEqual(r[0].key,r[1].key);});
test('Berlin winter time',()=>assert.equal(reminderTime('2026-12-06T21:00'),at));
test('nonexistent spring time rejected',()=>assert.ok(Number.isNaN(reminderTime('2026-03-29T02:30'))));
test('autumn overlap chooses earlier occurrence',()=>assert.equal(reminderTime('2026-10-25T02:30'),Date.parse('2026-10-25T00:30:00Z')));

test('missing configuration timestamp excluded',()=>assert.equal(candidates('open',0,at,{configuredAt:undefined}).length,0));
test('invalid configuration timestamp excluded',()=>{for(const configuredAt of [null,0,-1,'123',NaN,at+1])assert.equal(candidates('open',0,at,{configuredAt}).length,0);});
