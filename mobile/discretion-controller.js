(function(root){
'use strict';
function createController({storage,role,policy,pinFactory,onChange}){
 const state=policy.createState(storage,role),pin=pinFactory(storage,role);
 let pending=false;
 async function enter(){state.enable();await onChange(true);}
 async function exit(value){
  if(pending)return false;
  pending=true;
  try{if(!await pin.verify(value))return false;state.authorizedExit();await onChange(false);return true;}
  finally{pending=false;}
 }
 async function setup(value,confirmation){
  if(value!==confirmation)throw Error('PIN-Eingaben stimmen nicht überein.');
  await pin.setup(value);
 }
 return Object.freeze({enabled:state.enabled,configured:pin.configured,remaining:pin.remaining,enter,exit,setup});
}
if(typeof module!=='undefined'&&module.exports)module.exports=createController;else root.createDominionDiscretionController=createController;
})(typeof globalThis!=='undefined'?globalThis:this);
