const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('functions/index.js','utf8');
const sandbox={};
vm.createContext(sandbox);
vm.runInContext(source.slice(source.indexOf('const reminderZone ='),source.indexOf('function reminderCandidates'))+'\n'+source.slice(source.indexOf('function applyExpiredTaskPenalties'),source.indexOf('exports.sendProductionReminders'))+'\nthis.apply=applyExpiredTaskPenalties;',sandbox);
const now=Date.parse('2026-07-01T10:01:00Z'),start=now-120000;
function room(overrides={}){return {mgmt:{aufgaben:[{id:'a',title:'Test',assignee:'Daisy',taskKind:'reward',status:'open',deadline:'2026-07-01T12:00',minusPoints:5,...overrides}]}};}
test('missing activation prevents writes',()=>assert.equal(sandbox.apply(room(),now,undefined),undefined));
test('historical deadlines are not charged',()=>assert.equal(sandbox.apply(room({deadline:'2026-07-01T11:00'}),now,start),undefined));
test('Berlin summer deadline with empty ledger',()=>{const r=sandbox.apply(room(),now,start);assert.equal(r.rewardLedger[0].amount,-5);assert.equal(r.mgmt.aufgaben[0].status,'overdue');assert.equal(sandbox.apply(r,now,start),undefined);});
test('personal and closed tasks excluded',()=>{for(const o of [{taskKind:'personal'},{status:'done'},{status:'withdrawn'}])assert.equal(sandbox.apply(room(o),now,start),undefined);});
test('future extended deadline excluded',()=>assert.equal(sandbox.apply(room({deadline:'2026-07-01T13:00'}),now,start),undefined));
test('zero points changes status only',()=>{const r=sandbox.apply(room({minusPoints:0}),now,start);assert.equal(r.rewardLedger.length,0);assert.equal(r.mgmt.aufgaben[0].status,'overdue');});
