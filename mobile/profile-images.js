(function(root){
'use strict';
function normalize(value){
 const images=Object.values(value?.images||{}).filter(m=>m&&m.kind==='profile'&&/^[a-zA-Z0-9_-]{16,100}$/.test(m.id)&&['image/jpeg','image/png','image/webp'].includes(m.type));
 return {images,activeId:images.some(m=>m.id===value?.activeId)?value.activeId:null};
}
function select(value,discretion){
 const state=normalize(value);
 const active=state.images.find(m=>m.id===state.activeId);
 if(!discretion)return active||null;
 return active?.discreet===false?active:state.images.find(m=>m.discreet===false)||null;
}
function add(value,meta){
 const state=normalize(value);
 if(!normalize({images:[meta]}).images.length)throw Error('Ungültiges Profilbild.');
 return {images:[...state.images.filter(m=>m.id!==meta.id),meta],activeId:meta.id};
}
function remove(value,id){
 const state=normalize(value),images=state.images.filter(m=>m.id!==id);
 return {images,activeId:state.activeId===id?null:state.activeId};
}
const api=Object.freeze({normalize,select,add,remove});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DominionProfileImages=api;
})(typeof globalThis!=='undefined'?globalThis:this);
