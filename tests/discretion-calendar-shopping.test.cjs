const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function slice(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i);return html.slice(i,j);}
function shopping(mode,allow=true){
 const items=[{id:'n',done:true,discreet:false},{id:'s',done:true,discreet:true},{id:'l',done:true},{id:'o',done:false,discreet:false}];
 const c={appState:{einkauf:items},currentRole:'Master',discretionEnabled:()=>mode,canChangeEntry:()=>allow,logActivity(){},persistState(){},refreshAllUI(){},showToast(){}};
 vm.createContext(c);vm.runInContext(slice('function shoppingItemVisible(item)','document.addEventListener')+slice('function clearCompletedShopping()','function renderStrafbuch()'),c);return c;
}
test('shopping bulk cleanup preserves hidden and unfinished entries',()=>{const c=shopping(true);c.clearCompletedShopping();assert.equal(c.appState.einkauf.map(i=>i.id).join(','),'s,l,o');});
test('normal shopping cleanup retains only unfinished entries',()=>{const c=shopping(false);c.clearCompletedShopping();assert.equal(c.appState.einkauf.map(i=>i.id).join(','),'o');});
test('denied bulk deletion leaves all entries intact',()=>{const c=shopping(true,false);c.clearCompletedShopping();assert.equal(c.appState.einkauf.length,4);});
function calendar(mode,role='all',allowed=true){
 const rows=[{id:'n',discreet:false,owner:'Daisy'},{id:'s',discreet:true,owner:'Daisy'},{id:'l',owner:'Master'},{id:'m',discreet:false,owner:'Master'}];
 const c={appState:{kalender:rows,mgmt:{aufgaben:rows.map(x=>({...x,assignee:x.owner,deadline:'2027-01-01',status:'open'}))}},currentRole:'Daisy',calFilterRole:role,discretionEnabled:()=>mode,getEventOwnerRole:x=>x.owner,hasPermission:()=>allowed,taskStatus:x=>x.status};
 vm.createContext(c);vm.runInContext(slice('const roleFilteredEvents =','// Render Visual Month Grid')+';globalThis.result=[roleFilteredEvents,calendarTasks];',c);return c.result.map(a=>a.map(x=>x.id).join(',')).join('|');
}
test('calendar hides sensitive and legacy events and deadlines',()=>assert.equal(calendar(true),'n,m|n,m'));
test('calendar role filter combines with discretion filter',()=>assert.equal(calendar(true,'Daisy'),'n|n'));
test('normal calendar retains legacy events and deadlines',()=>assert.equal(calendar(false),'n,s,l,m|n,s,l,m'));
test('calendar respects denied task visibility',()=>assert.equal(calendar(true,'all',false),'n,m|'));
