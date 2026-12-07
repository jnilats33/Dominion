(function(root){
'use strict';
function createStore({database,channel,session,model}){
 if(!['test','production'].includes(channel))throw Error('Ungültiger Kanal.');
 function current(){const s=session();if(!s?.uid||!['Master','Daisy'].includes(s.role))throw Error('Anmeldung erforderlich.');return s;}
 function check(s){const n=current();if(n.uid!==s.uid||n.role!==s.role)throw Error('Anmeldung geändert.');}
 function ref(role){if(!['Master','Daisy'].includes(role))throw Error('Ungültige Rolle.');return database.ref('privateProfileImages').child(channel).child(role);}
 async function read(role){const s=current(),snap=await ref(role).once('value');check(s);return model.normalize(snap.val());}
 async function change(transform){
  const s=current();
  const result=await ref(s.role).transaction(value=>{check(s);return transform(model.normalize(value));},undefined,false);
  check(s);if(!result.committed)throw Error('Profilbildänderung nicht gespeichert.');
  return model.normalize(result.snapshot.val());
 }
 return Object.freeze({read,add:meta=>change(v=>model.add(v,meta)),remove:id=>change(v=>model.remove(v,id)),select:id=>change(v=>{if(!v.images.some(m=>m.id===id))throw Error('Bild nicht gefunden.');return {...v,activeId:id};}),classify:(id,discreet)=>change(v=>{if(!v.images.some(m=>m.id===id))throw Error('Bild nicht gefunden.');return {...v,images:v.images.map(m=>m.id===id?{...m,discreet:discreet!==false}:m)};})});
}
if(typeof module!=='undefined'&&module.exports)module.exports=createStore;else root.createDominionProfileImageStore=createStore;
})(typeof globalThis!=='undefined'?globalThis:this);
