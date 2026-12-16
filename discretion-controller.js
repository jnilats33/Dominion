(function(root){
'use strict';
function createController({storage,role,policy,pinFactory,onChange,authorizeRecovery}){
 const state=policy.createState(storage,role),pin=pinFactory(storage,role);
 let pending=false;
 async function enter(valid=()=>true){
  if(!valid()||!pin.configured())return false;
  state.enable();await onChange(true);return true;
 }
 async function exit(value,valid=()=>true){
  if(pending||!valid())return false;
  pending=true;
  try{if(!await pin.verify(value)||!valid())return false;state.authorizedExit();await onChange(false);return true;}
  finally{pending=false;}
 }
 async function setup(value,confirmation,valid=()=>true){
  if(value!==confirmation)throw Error('PIN-Eingaben stimmen nicht überein.');
  if(!valid())throw Error('Sitzung geändert.');
  await pin.setup(value,valid);
 }
 async function recover(password,value,confirmation,valid){
  if(!valid()||!state.enabled()||!authorizeRecovery||value!==confirmation||pending)return false;
  pending=true;
  try{
   if(!await authorizeRecovery(password)||!valid())return false;
   await pin.replace(value,valid);
   return true;
  }finally{pending=false;}
 }
 return Object.freeze({enabled:state.enabled,configured:pin.configured,remaining:pin.remaining,enter,exit,setup,recover});
}
if(typeof module!=='undefined'&&module.exports)module.exports=createController;else root.createDominionDiscretionController=createController;
})(typeof globalThis!=='undefined'?globalThis:this);
