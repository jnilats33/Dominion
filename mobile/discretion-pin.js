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
 async function setup(pin){
  if(configured())throw Error('PIN bereits eingerichtet.');
  if(!/^\d{6,12}$/.test(pin))throw Error('PIN muss 6 bis 12 Ziffern enthalten.');
  const salt=cryptoApi.getRandomValues(new Uint8Array(16)),hash=await derive(pin,salt);
  if(configured())throw Error('PIN bereits eingerichtet.');
  storage.setItem(key,JSON.stringify({salt:hex(salt),hash}));
 }
 let busy=false;
 async function verify(pin){
  if(busy||!/^\d{6,12}$/.test(pin))return false;
  busy=true;
  try{
   const record=JSON.parse(storage.getItem(key)||'null');
   if(!record||! /^[0-9a-f]{32}$/.test(record.salt)||! /^[0-9a-f]{64}$/.test(record.hash))return false;
   const hash=await derive(pin,Uint8Array.from(record.salt.match(/../g),x=>parseInt(x,16)));
   let diff=0;for(let i=0;i<64;i++)diff|=hash.charCodeAt(i)^record.hash.charCodeAt(i);
   return diff===0;
  }catch{return false;}finally{busy=false;}
 }
 return Object.freeze({configured,setup,verify});
}
if(typeof module!=='undefined'&&module.exports)module.exports=createPin;else root.createDominionDiscretionPin=createPin;
})(typeof globalThis!=='undefined'?globalThis:this);
