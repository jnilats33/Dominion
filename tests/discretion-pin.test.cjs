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
