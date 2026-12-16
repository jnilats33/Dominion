/* Pure rule-tree operations. Existing IDs and itemNumbers remain stable. */
(function(root){
'use strict';
function normalize(input){
 const rows=Object.values(input||{}).filter(Boolean).map(x=>({...x,parentId:x.parentId||null}));
 const ids=new Set(rows.map(x=>x.id));
 if(ids.size!==rows.length||rows.some(x=>typeof x.id!=='string'||!x.id))throw Error('Invalid rule IDs');
 const map=new Map(rows.map(x=>[x.id,x]));
 for(const r of rows){let p=r.parentId,seen=new Set([r.id]);while(p){if(!map.has(p)||seen.has(p))throw Error('Invalid rule hierarchy');seen.add(p);p=map.get(p).parentId;}}
 return rows;
}
function tree(input){
 const rows=normalize(input),out=[];
 function visit(parent,prefix,depth){rows.filter(x=>x.parentId===parent).forEach((r,i)=>{const number=prefix+(i+1);out.push({...r,number,depth});visit(r.id,number+'.',depth+1);});}
 visit(null,'',0);return out;
}
function locked(rows,id){const map=new Map(rows.map(x=>[x.id,x]));let r=map.get(id);if(!r)return true;if(r.masterLocked||r.branchLocked)return true;while(r.parentId){r=map.get(r.parentId);if(r.branchLocked)return true;}return false;}
function branchLocked(rows,id){const map=new Map(rows.map(x=>[x.id,x]));let r=map.get(id);while(r){if(r.branchLocked)return true;r=map.get(r.parentId);}return false;}
function descendants(rows,id){const set=new Set([id]);let changed=true;while(changed){changed=false;for(const r of rows)if(set.has(r.parentId)&&!set.has(r.id)){set.add(r.id);changed=true;}}return set;}
function move(input,id,parentId,beforeId,role,canEdit){
 const rows=normalize(input),r=rows.find(x=>x.id===id),branch=descendants(rows,id);
 if(!r||branch.has(parentId)||parentId&&!rows.some(x=>x.id===parentId))throw Error('Invalid destination');
 if(role!=='Master'&&([...branch].some(x=>locked(rows,x)||!canEdit(rows.find(y=>y.id===x)))||parentId&&branchLocked(rows,parentId)))throw Error('Rule locked or permission denied');
 const rest=rows.filter(x=>x.id!==id);
 const i=beforeId==null?rest.length:rest.findIndex(x=>x.id===beforeId&&x.parentId===(parentId||null));
 if(i<0)throw Error('Invalid sibling');
 rest.splice(i,0,{...r,parentId:parentId||null});return normalize(rest);
}
function deletionAllowed(input,id,mode,canDelete,canEdit){
 const rows=normalize(input),target=rows.find(x=>x.id===id);
 if(!target||!['branch','promote'].includes(mode))return false;
 if(mode==='branch')return rows.filter(x=>descendants(rows,id).has(x.id)).every(canDelete);
 return canDelete(target)&&rows.filter(x=>x.parentId===id).every(canEdit);
}
function remove(input,id,mode,role,canDelete,canEdit){
 const rows=normalize(input),target=rows.find(x=>x.id===id);
 if(!target||!['branch','promote'].includes(mode))throw Error('Invalid deletion');
 const branch=descendants(rows,id);
 if(role!=='Master'&&(!deletionAllowed(rows,id,mode,canDelete,canEdit)||rows.some(x=>branch.has(x.id)&&locked(rows,x.id))))throw Error('Rule locked or permission denied');
 if(mode==='branch')return rows.filter(x=>!branch.has(x.id));
 const children=rows.filter(x=>x.parentId===id).map(x=>({...x,parentId:target.parentId}));
 return normalize(rows.flatMap(x=>x.id===id?children:x.parentId===id?[]:[x]));
}
const api={normalize,tree,locked,branchLocked,descendants,move,remove,deletionAllowed};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DominionRuleTree=api;
})(typeof globalThis!=='undefined'?globalThis:this);
