const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const policy=require('../mobile/discretion.js');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('function canChangeEntry(');
const end=html.indexOf('// Local, role-specific read receipts',start);
assert.ok(start>=0&&end>start);
function permissions(role,mode,permissions={}){
 const ctx={currentRole:role,discretionEnabled:()=>mode,appState:{permissions}};
 vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);return ctx;
}
test('only explicit false is neutral; legacy records remain visible normally',()=>{
 for(const item of [{},{discreet:true},{discreet:null},{discreet:0},{discreet:'false'}]){
  assert.equal(policy.visibleItem(item,true),false);assert.equal(policy.visibleItem(item,false),true);
 }
 assert.equal(policy.visibleItem({discreet:false},true),true);
});
test('neutral navigation allowlist and normal compatibility',()=>{
 for(const area of ['dashboard','aufgaben','kalender','planung','einkauf','settings','einstellungen'])assert.equal(policy.visibleArea(area,true),true);
 for(const area of ['chat','regeln','mgmt','strafen','belohnungen','unknown']){assert.equal(policy.visibleArea(area,true),false);assert.equal(policy.visibleArea(area,false),true);}
});
test('sensitive entries blocked even for Master',()=>{
 const c=permissions('Master',true);
 for(const category of ['aufgaben','kalender','einkauf'])for(const action of ['edit','delete']){
  assert.equal(c.canChangeEntry(category,action,{discreet:true}),false);
  assert.equal(c.canChangeEntry(category,action,{}),false);
  assert.equal(c.canChangeEntry(category,action,{discreet:false}),true);
 }
 assert.equal(c.hasPermission('regeln','visible'),false);
});
test('neutral entries do not grant Daisy additional rights',()=>{
 const c=permissions('Daisy',true,{aufgaben:{visible:true,editOwn:true,editOthers:false,deleteOwn:false}});
 assert.equal(c.canChangeEntry('aufgaben','edit',{discreet:false,createdBy:'Daisy'}),true);
 assert.equal(c.canChangeEntry('aufgaben','edit',{discreet:false,createdBy:'Master'}),false);
 assert.equal(c.canChangeEntry('aufgaben','edit',{discreet:false}),false);
 assert.equal(c.canChangeEntry('aufgaben','delete',{discreet:false,createdBy:'Daisy'}),false);
 assert.equal(c.canChangeEntry('aufgaben','edit',{discreet:false,createdBy:'Daisy',masterLocked:true}),false);
});
test('normal mode retains legacy entry permissions and logout denies changes',()=>{
 assert.equal(permissions('Master',false).canChangeEntry('aufgaben','edit',{}),true);
 const c=permissions(null,false);assert.equal(c.canChangeEntry('aufgaben','edit',{}),false);assert.equal(c.hasPermission('aufgaben','visible'),false);
});
