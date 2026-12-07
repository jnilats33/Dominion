(function(root){
'use strict';
const MAX_BYTES=20*1024*1024;
const types=Object.freeze({
 pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',
 doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 txt:'text/plain',csv:'text/csv'
});
function validate(file,kind){
 if(!file||!Number.isSafeInteger(file.size)||file.size<=0||file.size>MAX_BYTES)throw Error('Datei muss zwischen 1 Byte und 20 MB groß sein.');
 const name=String(file.name||'').trim();
 if(!name||name.length>255||/[\\/\x00-\x1f]/.test(name))throw Error('Ungültiger Dateiname.');
 const ext=name.split('.').pop().toLowerCase();
 const type=types[ext];
 if(!type||(kind==='profile'&&!type.startsWith('image/')))throw Error('Dateiformat nicht unterstützt.');
 if(file.type&&file.type!=='application/octet-stream'&&file.type!==type)throw Error('Dateityp stimmt nicht mit der Endung überein.');
 return {name,size:file.size,type};
}
function path(channel,kind,id){
 if(!['test','production'].includes(channel)||!['attachment','profile'].includes(kind)||typeof id!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(id))throw Error('Ungültiger Speicherpfad.');
 return 'private/'+channel+'/'+kind+'/'+id;
}
const policy=Object.freeze({MAX_BYTES,validate,path});
if(typeof module!=='undefined'&&module.exports)module.exports=policy;
else root.DominionFilePolicy=policy;
})(typeof globalThis!=='undefined'?globalThis:this);
