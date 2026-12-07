const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const policy=require('../mobile/discretion.js');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const neutral={id:'neutral-file-123456',name:'neutral.pdf',discreet:false,size:1024};
const secret={id:'secret-file-1234567',name:'secret.pdf',discreet:true,size:1024};
const legacy={id:'legacy-file-1234567',name:'legacy.pdf',size:1024};
const task={id:'task1',discreet:false,attachments:[neutral,secret,legacy]};
test('neutral task shows only explicitly neutral attachments',()=>{
 assert.deepEqual(policy.visibleAttachments(task,true),[neutral]);
 assert.deepEqual(policy.visibleAttachments(task,false),task.attachments);
});
test('sensitive or legacy task hides even neutral attachments',()=>{
 for(const t of [{...task,discreet:true},{attachments:[neutral]}])assert.deepEqual(policy.visibleAttachments(t,true),[]);
});
test('object-shaped attachment collections and missing attachments',()=>{
 assert.deepEqual(policy.visibleAttachments({...task,attachments:{a:neutral,b:secret}},true),[neutral]);
 assert.deepEqual(policy.visibleAttachments({discreet:false},true),[]);
});
test('actual draft loader preserves hidden attachments without mutating original',()=>{
 const start=html.indexOf('function loadTaskAttachments(task)');
 const end=html.indexOf('function renderTaskAttachmentDraft()',start);
 assert.ok(start>=0&&end>start);
 const ctx={taskAttachmentGeneration:0,taskAttachmentDraft:[],window:{createDominionPrivateFiles:true},document:{getElementById:()=>({classList:{toggle(){}},value:''})},renderTaskAttachmentDraft(){}};
 vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);ctx.loadTaskAttachments(task);
 assert.equal(ctx.taskAttachmentDraft.length,3);
 ctx.taskAttachmentDraft[0].name='changed';assert.equal(neutral.name,'neutral.pdf');
 assert.equal(ctx.taskAttachmentDraft[1].name,secret.name);
});
test('actual asynchronous access guard rejects changed session, mode, permissions or metadata',()=>{
 const start=html.indexOf('const stillAllowed=()=>{',html.indexOf('function taskAttachmentCards'));
 const end=html.indexOf('button.disabled=true;',start);
 assert.ok(start>=0&&end>start);
 const ctx={epoch:1,discretionSessionEpoch:1,role:'Master',currentRole:'Master',mode:true,discretionEnabled:()=>ctx.currentMode,currentMode:true,hasPermission:()=>ctx.allowed,allowed:true,task,meta:neutral,appState:{mgmt:{aufgaben:[task]}}};
 vm.createContext(ctx);vm.runInContext(html.slice(start,end)+';globalThis.check=stillAllowed;',ctx);
 assert.equal(ctx.check(),true);
 ctx.discretionSessionEpoch=2;assert.equal(ctx.check(),false);ctx.discretionSessionEpoch=1;
 ctx.currentMode=false;assert.equal(ctx.check(),false);ctx.currentMode=true;
 ctx.allowed=false;assert.equal(ctx.check(),false);ctx.allowed=true;
 ctx.appState.mgmt.aufgaben=[{...task,attachments:[{...neutral,discreet:true}]}];assert.equal(ctx.check(),false);
 ctx.appState.mgmt.aufgaben=[];assert.equal(ctx.check(),false);
});
