(function(root){
'use strict';
function createPin(storage,role,cryptoApi=globalThis.crypto){
 if(!['Master','Daisy'].includes(role))throw Error('Ungültige Rolle.');
 const key='dominion.discretion.pin.v1.'+role;
 const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
 async function derive(pin,salt){
  const k=await cryptoApi.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
  return hex(new Uint8Array(await cryptoApi.subtle.deriveBits({name:'PBKDF2',salt,iterations:310000,hash:'SHA-256'},k,256)));
 }
 function configured(){return storage.getItem(key)!==null;}
 async function storePin(pin,valid,replacing){
  if(!replacing&&configured())throw Error('PIN bereits eingerichtet.');
  if(!/^\d{6,12}$/.test(pin))throw Error('PIN muss 6 bis 12 Ziffern enthalten.');
  const salt=cryptoApi.getRandomValues(new Uint8Array(16)),hash=await derive(pin,salt);
  if(!valid())throw Error('Sitzung geändert.');
  if(!replacing&&configured())throw Error('PIN bereits eingerichtet.');
  storage.setItem(key,JSON.stringify({salt:hex(salt),hash}));
  if(replacing)storage.removeItem(attemptKey);
 }
 const setup=(pin,valid=()=>true)=>storePin(pin,valid,false);
 const replace=(pin,valid)=>storePin(pin,valid,true);
 const attemptKey=key+'.attempts';
 function attempts(){try{return JSON.parse(storage.getItem(attemptKey)||'{}')||{};}catch{return {};}}
 function remaining(){return Math.max(0,(Number(attempts().until)||0)-Date.now());}
 let busy=false;
 async function verify(pin){
  if(busy||remaining()>0||typeof pin!=='string')return false;
  busy=true;
  try{
   const record=JSON.parse(storage.getItem(key)||'null');
   if(!record||! /^[0-9a-f]{32}$/.test(record.salt)||! /^[0-9a-f]{64}$/.test(record.hash))return false;
   if(/^\d{6,12}$/.test(pin)){
    const hash=await derive(pin,Uint8Array.from(record.salt.match(/../g),x=>parseInt(x,16)));
    let diff=0;for(let i=0;i<64;i++)diff|=hash.charCodeAt(i)^record.hash.charCodeAt(i);
    if(diff===0){storage.setItem(attemptKey,'{}');return true;}
   }
   const count=(Number(attempts().count)||0)+1;
   storage.setItem(attemptKey,JSON.stringify({count,until:count>=5?Date.now()+Math.min(300000,30000*Math.pow(2,Math.min(count-5,4))):0}));
   return false;
  }catch{return false;}finally{busy=false;}
 }
 return Object.freeze({configured,setup,replace,verify,remaining});
}
if(typeof module!=='undefined'&&module.exports)module.exports=createPin;else root.createDominionDiscretionPin=createPin;
})(typeof globalThis!=='undefined'?globalThis:this);
