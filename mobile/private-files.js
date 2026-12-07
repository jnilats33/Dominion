(function(root){
'use strict';
function createPrivateFiles({storage,policy,channel,session}){
 if(!['test','production'].includes(channel))throw Error('Ungültiger Kanal.');
 function current(){
  const s=session();
  if(!s?.uid||!['Master','Daisy'].includes(s.role))throw Error('Anmeldung erforderlich.');
  return s;
 }
 function check(s){const next=current();if(next.uid!==s.uid||next.role!==s.role)throw Error('Anmeldung geändert.');}
 async function upload(file,kind,discreet=true){
  const s=current(),meta=policy.validate(file,kind),id=crypto.randomUUID();
  const path=policy.path(channel,kind,id);
  await storage.ref(path).put(file,{contentType:meta.type,customMetadata:{ownerUid:s.uid}});
  check(s);
  return {...meta,id,kind,createdBy:s.role,createdAt:Date.now(),discreet:discreet!==false};
 }
 async function download(meta){
  const s=current(),path=policy.path(channel,meta.kind,meta.id);
  const blob=await storage.ref(path).getBlob(policy.MAX_BYTES);
  check(s);
  return blob;
 }
 return Object.freeze({upload,download});
}
if(typeof module!=='undefined'&&module.exports)module.exports=createPrivateFiles;
else root.createDominionPrivateFiles=createPrivateFiles;
})(typeof globalThis!=='undefined'?globalThis:this);
