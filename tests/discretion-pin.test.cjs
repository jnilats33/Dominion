const test=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const createPin=require('../mobile/discretion-pin.js');
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};}
test('valid PIN accepted, wrong PIN rejected, plaintext not stored',async()=>{
 const s=storage(),p=createPin(s,'Master',webcrypto);
 await p.setup('123456');assert.equal(await p.verify('123456'),true);assert.equal(await p.verify('654321'),false);
 assert.equal(JSON.stringify(JSON.parse(s.getItem('dominion.discretion.pin.v1.Master'))).includes('"123456"'),false);
});
test('roles isolated and unconfigured PIN rejected',async()=>{
 const s=storage(),a=createPin(s,'Master',webcrypto),b=createPin(s,'Daisy',webcrypto);
 await a.setup('123456');assert.equal(b.configured(),false);assert.equal(await b.verify('123456'),false);
});
test('short PIN and replacement without authorization rejected',async()=>{
 const p=createPin(storage(),'Master',webcrypto);await assert.rejects(p.setup('1234'));await p.setup('123456');await assert.rejects(p.setup('654321'));
});
test('corrupt verifier fails closed',async()=>{
 const s=storage();s.setItem('dominion.discretion.pin.v1.Master','invalid');assert.equal(await createPin(s,'Master',webcrypto).verify('123456'),false);
});

const policy=require('../mobile/discretion.js');
const controller=require('../mobile/discretion-controller.js');
function make(s,role,onChange=()=>{}){return controller({storage:s,role,policy,pinFactory:(s,r)=>createPin(s,r,webcrypto),onChange});}
test('controller defaults protected and persists role-specific authorized exit',async()=>{
 const s=storage(),a=make(s,'Master'),b=make(s,'Daisy');
 assert.equal(a.enabled(),true);await a.setup('123456','123456');
 assert.equal(await a.exit('654321'),false);assert.equal(a.enabled(),true);
 assert.equal(await a.exit('123456'),true);assert.equal(make(s,'Master').enabled(),false);
 assert.equal(b.enabled(),true);await a.enter();assert.equal(make(s,'Master').enabled(),true);
});
test('mismatched setup leaves PIN unconfigured',async()=>{
 const a=make(storage(),'Daisy');await assert.rejects(a.setup('123456','654321'));assert.equal(a.configured(),false);
});
test('concurrent exit is rejected and callback runs once',async()=>{
 const events=[],a=make(storage(),'Master',v=>events.push(v));await a.setup('123456','123456');
 const first=a.exit('123456');assert.equal(await a.exit('123456'),false);assert.equal(await first,true);assert.deepEqual(events,[false]);
});
test('five wrong attempts lock correct PIN across controller recreation',async()=>{
 const s=storage(),a=make(s,'Master');await a.setup('123456','123456');
 for(let i=0;i<5;i++)assert.equal(await a.exit('654321'),false);
 const b=make(s,'Master');assert.ok(b.remaining()>0);assert.equal(await b.exit('123456'),false);assert.equal(b.enabled(),true);
});
