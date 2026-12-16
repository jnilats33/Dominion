(function(root){
'use strict';
const identity=typeof module==='object'&&module.exports?require('../role-identity.js'):root.DominionRoleIdentity;
const neutralAreas=new Set(['dashboard','aufgaben','kalender','planung','einkauf','settings','einstellungen']);
// Unclassified legacy tasks remain protected; only an explicit neutral choice is public in discretion mode.
function taskClassification(task){return task?.discreet===false?'neutral':'discreet';}
function taskClassificationValues(choice){
 if(choice!=='neutral'&&choice!=='discreet')throw Error('Ungültige Aufgabenklassifizierung.');
 return Object.freeze({discreet:choice==='discreet'});
}
function visibleItem(item,enabled){return !enabled||item?.discreet===false;}
// Read-only projection: never use this list as the persistence source.
function visibleTasks(tasks,enabled){return Array.isArray(tasks)?tasks.filter(task=>task && visibleItem(task,enabled)):[];}
function visibleArea(area,enabled){return !enabled||neutralAreas.has(area);}
function visibleAttachments(task,enabled){return visibleItem(task,enabled)?Object.values(task?.attachments||{}).filter(m=>m&&visibleItem(m,enabled)):[];}
// Preserve the authoritative attachment map, never rebuild it from visibleAttachments.
function appendAttachments(task,references){
 const existing=task?.attachments;
 if(existing!=null&&(typeof existing!=='object'||Array.isArray(existing)))throw Error('Ungültiger Anhangsbestand.');
 const result=Object.assign(Object.create(null),existing||{});
 for(const meta of references){
  if(!meta||meta.kind!=='attachment'||typeof meta.id!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(meta.id)||Object.prototype.hasOwnProperty.call(result,meta.id))throw Error('Ungültige oder doppelte Dateireferenz.');
  result[meta.id]={...meta};
 }
 return result;
}
function createState(storage,role){
 if((!identity || role==null || identity.legacyRole(role)!==role))throw Error('Ungültige Rolle.');
 const key='dominion.discretion.v1.'+role;
 function enabled(){try{return storage.getItem(key)!=='off';}catch{return true;}}
 function enable(){storage.setItem(key,'on');}
 // Exit must be authorized by the separate PIN controller before calling this.
 function authorizedExit(){storage.setItem(key,'off');}
 return Object.freeze({enabled,enable,authorizedExit});
}
const api=Object.freeze({visibleItem,visibleTasks,visibleArea,visibleAttachments,appendAttachments,createState,taskClassification,taskClassificationValues});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DominionDiscretion=api;
})(typeof globalThis!=='undefined'?globalThis:this);
