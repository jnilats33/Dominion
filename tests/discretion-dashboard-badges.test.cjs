const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function slice(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i);return html.slice(i,j);}
function harness(){
 const rows=[{id:'n',discreet:false,title:'Neutral',assignee:'Daisy',createdBy:'Master'},{id:'s',discreet:true,title:'Secret',assignee:'Daisy',createdBy:'Master'},{id:'l',assignee:'Daisy',createdBy:'Master'}];
 const store=new Map();
 const c={mode:true,currentRole:'Daisy',appState:{mgmt:{aufgaben:rows},kalender:[],einkauf:[],chat:[{id:'c',sender:'Master'}]},discretionEnabled:()=>c.mode,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},MENU_BADGE_KEY:'test',menuNewHighlights:{},badgeDeferredTab:null,console};
 vm.createContext(c);vm.runInContext(slice('function dashboardEntryVisible','function renderDashboard()')+slice('function neutralActivityTarget','function logActivity(')+slice('function badgeItems(','function applicationAuthor('),c);return c;
}
test('dashboard excludes sensitive and legacy records only in protected mode',()=>{const c=harness(),rows=c.appState.mgmt.aufgaben;assert.equal(rows.filter(c.dashboardEntryVisible).length,1);c.mode=false;assert.equal(rows.filter(c.dashboardEntryVisible).length,3);});
test('neutral activity uses current title instead of historical action',()=>{const c=harness();assert.equal(c.neutralActivityText({targetTab:'aufgaben',targetItemId:'n',action:'Secret history'}),'Aufgabe · Neutral');});
test('sensitive, deleted and unlinked activities have no neutral target',()=>{const c=harness();for(const id of ['s','l','missing',null])assert.equal(c.neutralActivityTarget({targetTab:'aufgaben',targetItemId:id}),null);});
test('reading neutral tasks preserves unread hidden tasks',()=>{const c=harness();c.badgeSave('aufgaben',[]);assert.equal(c.badgeNewIds('aufgaben').join(','),'n');c.badgeEnter('aufgaben');assert.equal(c.badgeNewIds('aufgaben').length,0);c.mode=false;assert.equal(c.badgeNewIds('aufgaben').join(','),'s,l');});
test('chat hidden and not acknowledged in protected mode',()=>{const c=harness();c.badgeSave('chat',[]);assert.equal(c.badgeNewIds('chat').length,0);c.badgeEnter('chat');c.mode=false;assert.equal(c.badgeNewIds('chat').join(','),'c');});
test('initial protected badge lookup does not baseline hidden records',()=>{const c=harness();assert.equal(c.badgeNewIds('aufgaben').join(','),'n');assert.equal(c.badgeSeen('aufgaben'),null);});
