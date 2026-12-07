(function(root){
'use strict';
const neutralAreas=new Set(['dashboard','aufgaben','kalender','planung','einkauf','settings','einstellungen']);
function visibleItem(item,enabled){return !enabled||item?.discreet===false;}
function visibleArea(area,enabled){return !enabled||neutralAreas.has(area);}
function visibleAttachments(task,enabled){return visibleItem(task,enabled)?Object.values(task?.attachments||{}).filter(m=>m&&visibleItem(m,enabled)):[];}
function createState(storage,role){
 if(!['Master','Daisy'].includes(role))throw Error('Ungültige Rolle.');
 const key='dominion.discretion.v1.'+role;
 function enabled(){try{return storage.getItem(key)!=='off';}catch{return true;}}
 function enable(){storage.setItem(key,'on');}
 // Exit must be authorized by the separate PIN controller before calling this.
 function authorizedExit(){storage.setItem(key,'off');}
 return Object.freeze({enabled,enable,authorizedExit});
}
const api=Object.freeze({visibleItem,visibleArea,visibleAttachments,createState});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DominionDiscretion=api;
})(typeof globalThis!=='undefined'?globalThis:this);
