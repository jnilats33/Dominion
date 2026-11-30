// Offline regression tests for the exact functions extracted from index.html.
// Run from repository root: node --test tests/sync-safety.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8');
const start = html.indexOf('    function saveSyncConflictDraft(');
const end = html.indexOf('    // Production chat v2:',start);
assert.ok(start >= 0 && end > start, 'Sync functions found');
const source = html.slice(start,end);
const draftStorage = new Map();
const localStorageMock = {getItem:key=>draftStorage.get(key)??null,setItem:(key,value)=>draftStorage.set(key,value)};
const documentMock = {getElementById(){return null;}};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const snapshot=value=>({val:()=>structuredClone(value??null)});
function harness(remote, local) {
  let state = structuredClone(remote);
  const notifications = [];
  const calls = [];
  const sandbox = {
    appState: structuredClone(local), lastRemoteState: structuredClone(remote), lastRemoteRawState: structuredClone(remote),
    firebaseDbRef: {child(key) {return {once:async()=>snapshot(state[key]),transaction(update, done) {
      calls.push(key);
      const result = update(structuredClone(state[key] ?? null));
      if (result === undefined) done(null,false);
      else {state[key] = structuredClone(result);done(null,true,snapshot(state[key]));}
    }};}},
    productionRoomLoaded:true, productionSyncConflict:false, isApplyingRemoteUpdate:false,
    saveStateLocalOnly(){}, sanitizeForFirebase:x=>JSON.parse(JSON.stringify(x)),
    updateSyncIndicator(){}, showToast:(message)=>notifications.push(message),
    console,document:documentMock,localStorage:localStorageMock,SYNC_CONFLICT_DRAFT_KEY:'dominion_sync_conflict_draft_v1'
  };
  vm.createContext(sandbox);
  vm.runInContext(source+'\nthis.runPersist = persistState; this.same = sameRemoteValue;',sandbox);
  return {sandbox,calls,notifications,get state(){return state;},mutateRemote(key,value){state[key]=value;}};
}
test('no changes: no transactions',async()=>{
  const h=harness({kalender:[{id:'a'}]}, {kalender:[{id:'a'}]});
  h.sandbox.runPersist();
  await settle();
  assert.deepEqual(h.calls,[]);
});
test('unrelated remote collection survives',async()=>{
  const h=harness({kalender:[{id:'a'}],einkauf:[{id:'x'}]}, {kalender:[{id:'a'},{id:'b'}],einkauf:[{id:'x'}]});
  h.sandbox.runPersist();
  await settle();
  assert.deepEqual(h.calls,['kalender']);
  assert.deepEqual(h.state.einkauf,[{id:'x'}]);
});
test('stale snapshot aborts rather than overwriting concurrent remote edit',async()=>{
  const h=harness({kalender:[{id:'a'}]}, {kalender:[{id:'a'},{id:'local'}]});
  h.mutateRemote('kalender',[{id:'a'},{id:'remote'}]);
  h.sandbox.runPersist();
  await settle();
  assert.deepEqual(h.state.kalender,[{id:'a'},{id:'remote'}]);
  assert.equal(h.notifications.length,1);
});
test('missing RTDB empty array and local empty array compare equal',async()=>{
  const h=harness({kalender:null},{kalender:[]});
  h.sandbox.runPersist();
  await settle();
  assert.deepEqual(h.calls,[]);
});
test('chat and token excluded from general sync',async()=>{
  const h=harness({kalender:[]},{kalender:[],chat:[{id:'c'}],chatV2:{c:{}},fcmToken:'secret'});
  h.sandbox.runPersist();
  await settle();
  assert.deepEqual(h.calls,[]);
});
test('disabled sync cannot write',async()=>{
  const h=harness({kalender:[]},{kalender:[{id:'new'}]});
  h.sandbox.productionRoomLoaded=false;
  h.sandbox.runPersist();
  await settle();
  assert.deepEqual(h.calls,[]);
});

test('two rapid writes from same baseline must not silently lose the second',async()=>{
  const h=harness({kalender:[{id:'a'}]},{kalender:[{id:'a'},{id:'first'}]});
  h.sandbox.runPersist();
  await settle();
  h.sandbox.appState.kalender.push({id:'second'});
  h.sandbox.runPersist();
  await settle();
  assert.deepEqual(h.state.kalender,[{id:'a'},{id:'first'},{id:'second'}]);
});

function delayedHarness(remote,local) {
  let state=structuredClone(remote);
  const pending=[], notifications=[];
  const sandbox={
    appState:structuredClone(local),lastRemoteState:structuredClone(remote),lastRemoteRawState:structuredClone(remote),
    firebaseDbRef:{child(key){return {once:async()=>snapshot(state[key]),transaction(update,done){pending.push({key,update,done});}}}},
    productionRoomLoaded:true,productionSyncConflict:false,isApplyingRemoteUpdate:false,
    saveStateLocalOnly(){},sanitizeForFirebase:x=>JSON.parse(JSON.stringify(x)),
    updateSyncIndicator(){},showToast:m=>notifications.push(m),console,document:documentMock,localStorage:localStorageMock,SYNC_CONFLICT_DRAFT_KEY:'dominion_sync_conflict_draft_v1'
  };
  vm.createContext(sandbox);
  vm.runInContext(source+'\nthis.runPersist=persistState;',sandbox);
  function flush(){
    const job=pending.shift();
    assert.ok(job,'pending transaction');
    const result=job.update(structuredClone(state[job.key]??null));
    if(result===undefined)job.done(null,false);
    else {state[job.key]=structuredClone(result);job.done(null,true,snapshot(state[job.key]));}
  }
  return {sandbox,pending,notifications,flush,get state(){return state;},mutateRemote(k,v){state[k]=v;}};
}
test('delayed transaction queues second local edit',async()=>{
  const h=delayedHarness({kalender:[{id:'a'}]},{kalender:[{id:'a'},{id:'first'}]});
  h.sandbox.runPersist();
  await settle();
  h.sandbox.appState.kalender.push({id:'second'});
  h.sandbox.runPersist();
  await settle();
  assert.equal(h.pending.length,1);
  h.flush();
  await settle();
  assert.equal(h.pending.length,1);
  h.flush();
  await settle();
  assert.deepEqual(h.state.kalender,[{id:'a'},{id:'first'},{id:'second'}]);
});
test('delayed external conflict does not retry and overwrite remote changes',async()=>{
  const h=delayedHarness({kalender:[{id:'a'}]},{kalender:[{id:'a'},{id:'local'}]});
  h.sandbox.runPersist();
  await settle();
  h.mutateRemote('kalender',[{id:'a'},{id:'remote'}]);
  h.flush();
  await settle();
  assert.deepEqual(h.state.kalender,[{id:'a'},{id:'remote'}]);
  assert.equal(h.pending.length,0);
  assert.equal(h.sandbox.productionRoomLoaded,false);
});

test('room listener must preserve unsaved local edits during pending transaction (source guard)',async()=>{
  const listenerStart=html.indexOf("firebaseDbRef.on('value'");
  const listenerEnd=html.indexOf('    function updateSyncIndicator(',listenerStart);
  assert.ok(listenerStart>=0 && listenerEnd>listenerStart);
  const listener=html.slice(listenerStart,listenerEnd);
  // An unconditional full-state replacement is unsafe while writes are pending.
  // This guard deliberately fails until the listener reconciles pending edits.
  assert.match(listener,/pendingCollectionWrites/, 'listener must account for pending writes');
});

function listenerHarness(remote,local) {
  let state=structuredClone(remote);
  const pending=[];
  const sandbox={
    appState:structuredClone(local),lastRemoteState:structuredClone(remote),lastRemoteRawState:structuredClone(remote),
    productionRoomLoaded:true,productionSyncConflict:false,isApplyingRemoteUpdate:false,
    firebaseDbRef:{child(key){return {once:async()=>snapshot(state[key]),transaction(update,done){pending.push({key,update,done});}}}},
    saveStateLocalOnly(){},sanitizeForFirebase:x=>JSON.parse(JSON.stringify(x)),
    updateSyncIndicator(){},showToast(){},refreshAllUI(){},localStorage:localStorageMock,SYNC_CONFLICT_DRAFT_KEY:'dominion_sync_conflict_draft_v1',
    mergeWithDefaults:x=>structuredClone(x),console,document:documentMock
  };
  const start=html.indexOf("firebaseDbRef.on('value', (snapshot) => {");
  const end=html.indexOf("}, (error) => {",start);
  assert.ok(start>=0&&end>start);
  const listenerBody=html.slice(start+"firebaseDbRef.on('value', (snapshot) => {".length,end);
  sandbox.listenerRef=sandbox.firebaseDbRef;
  vm.createContext(sandbox);
  vm.runInContext(source+'\nthis.runPersist=persistState;this.deliver=function(snapshot){'+listenerBody+'};',sandbox);
  const valid=data=>({mgmt:{aufgaben:[]},basics:{},permissions:{},...structuredClone(data)});
  return {sandbox,pending,deliver:data=>{state=valid(data);sandbox.deliver({val:()=>structuredClone(state)});}};
}
test('incoming unrelated snapshot retains uncommitted local calendar edit',async()=>{
  const remote={kalender:[{id:'a'}],einkauf:[]};
  const h=listenerHarness(remote,{...remote,kalender:[{id:'a'},{id:'local'}]});
  h.sandbox.runPersist();
  await settle();
  assert.equal(h.pending.length,1);
  h.deliver({...remote,einkauf:[{id:'other-device'}]});
  assert.deepEqual(h.sandbox.appState.kalender,[{id:'a'},{id:'local'}]);
  assert.deepEqual(h.sandbox.appState.einkauf,[{id:'other-device'}]);
});

test('same-collection remote edit during pending write must abort without overwrite',async()=>{
  const remote={kalender:[{id:'a'}]};
  const h=listenerHarness(remote,{...remote,kalender:[{id:'a'},{id:'local'}]});
  h.sandbox.runPersist();
  await settle();
  assert.equal(h.pending.length,1);
  h.deliver({kalender:[{id:'a'},{id:'daisy'}]});
  const job=h.pending.shift();
  const result=job.update([{id:'a'},{id:'daisy'}]);
  assert.equal(result,undefined);
  job.done(null,false);
  assert.equal(h.sandbox.productionRoomLoaded,false);
  assert.deepEqual(h.sandbox.appState.kalender,[{id:'a'},{id:'local'}]);
});
test('failed transaction disables subsequent writes until reconciliation',async()=>{
  const h=delayedHarness({kalender:[{id:'a'}]},{kalender:[{id:'a'},{id:'local'}]});
  h.sandbox.runPersist();
  await settle();
  h.mutateRemote('kalender',[{id:'a'},{id:'remote'}]);
  h.flush();
  await settle();
  h.sandbox.appState.kalender.push({id:'another'});
  h.sandbox.runPersist();
  await settle();
  assert.equal(h.pending.length,0);
  assert.equal(h.sandbox.productionRoomLoaded,false);
});

test('incoming snapshot cannot unlock writes after a transaction conflict',async()=>{
  const remote={kalender:[{id:'a'}]};
  const h=listenerHarness(remote,{...remote,kalender:[{id:'a'},{id:'local'}]});
  h.sandbox.runPersist();
  await settle();
  const job=h.pending.shift();
  assert.ok(job);
  assert.equal(job.update([{id:'a'},{id:'daisy'}]),undefined);
  job.done(null,false);
  assert.equal(h.sandbox.productionSyncConflict,true);
  h.deliver({kalender:[{id:'a'},{id:'daisy'}]});
  assert.equal(h.sandbox.productionRoomLoaded,false);
  h.sandbox.appState.kalender.push({id:'another'});
  h.sandbox.runPersist();
  await settle();
  assert.equal(h.pending.length,0);
});

test('conflict draft persists and prevents writes after reload',async()=>{
  draftStorage.clear();
  const h=delayedHarness({kalender:[{id:'a'}]},{kalender:[{id:'a'},{id:'unsaved'}]});
  h.sandbox.runPersist();
  await settle();
  h.mutateRemote('kalender',[{id:'a'},{id:'remote'}]);
  h.flush();
  await settle();
  const draft=JSON.parse(draftStorage.get('dominion_sync_conflict_draft_v1'));
  assert.deepEqual(draft.drafts.kalender,[{id:'a'},{id:'unsaved'}]);
  const fresh=delayedHarness({kalender:[{id:'a'},{id:'remote'}]},{kalender:[{id:'a'},{id:'remote'}]});
  vm.runInContext('restoreSyncConflictLock()',fresh.sandbox);
  assert.equal(fresh.sandbox.productionSyncConflict,true);
  assert.equal(fresh.sandbox.productionRoomLoaded,false);
  assert.deepEqual(JSON.parse(JSON.stringify(fresh.sandbox.appState.kalender)),[{id:'a'},{id:'unsaved'}]);
  fresh.sandbox.runPersist();
  await settle();
  assert.equal(fresh.pending.length,0);
  draftStorage.clear();
});

test('two independent conflicts preserve both recovery drafts',async()=>{
  draftStorage.clear();
  const remote={kalender:[{id:'a'}],einkauf:[{id:'x'}]};
  const local={kalender:[{id:'a'},{id:'local-k'}],einkauf:[{id:'x'},{id:'local-e'}]};
  const h=delayedHarness(remote,local);
  h.sandbox.runPersist();
  await settle();
  h.mutateRemote('kalender',[{id:'a'},{id:'remote-k'}]);
  h.mutateRemote('einkauf',[{id:'x'},{id:'remote-e'}]);
  assert.equal(h.pending.length,2,'both collection transactions must be pending');
  h.flush();
  await settle();
  h.flush();
  await settle();
  assert.equal(h.pending.length,0,'both transaction callbacks must complete');
  const draft=JSON.parse(draftStorage.get('dominion_sync_conflict_draft_v1'));
  assert.deepEqual(Object.keys(draft.drafts).sort(),['einkauf','kalender']);
  assert.deepEqual(draft.drafts.kalender,local.kalender);
  assert.deepEqual(draft.drafts.einkauf,local.einkauf);
  const fresh=delayedHarness(remote,remote);
  vm.runInContext('restoreSyncConflictLock()',fresh.sandbox);
  assert.equal(fresh.sandbox.productionRoomLoaded,false);
  assert.deepEqual(JSON.parse(JSON.stringify(fresh.sandbox.appState.einkauf)),local.einkauf);
  assert.deepEqual(JSON.parse(JSON.stringify(fresh.sandbox.appState.kalender)),local.kalender);
  draftStorage.clear();
});

test('remote snapshots cannot revert edits made after conflict draft',async()=>{
  draftStorage.clear();
  const remote={kalender:[{id:'a'}],einkauf:[{id:'x'}]};
  const h=listenerHarness(remote,{...remote,kalender:[{id:'a'},{id:'local'}]});
  h.sandbox.runPersist();
  await settle();
  const job=h.pending.shift();
  assert.equal(job.update([{id:'a'},{id:'remote'}]),undefined);
  job.done(null,false);
  h.sandbox.appState.kalender.push({id:'newer-local'});
  h.deliver({...remote,kalender:[{id:'a'},{id:'remote'}],einkauf:[{id:'x'},{id:'other-device'}]});
  assert.deepEqual(JSON.parse(JSON.stringify(h.sandbox.appState.kalender)),
    [{id:'a'},{id:'local'},{id:'newer-local'}]);
  assert.equal(h.sandbox.productionRoomLoaded,false);
  h.sandbox.runPersist();
  await settle();
  assert.equal(h.pending.length,0);
  draftStorage.clear();
});

test('edits after conflict update recovery draft and survive simulated restart',async()=>{
  draftStorage.clear();
  const remote={kalender:[{id:'a'}]};
  const h=delayedHarness(remote,{kalender:[{id:'a'},{id:'local'}]});
  h.sandbox.runPersist();
  await settle();
  h.mutateRemote('kalender',[{id:'a'},{id:'remote'}]);
  h.flush();
  await settle();
  assert.equal(h.sandbox.productionSyncConflict,true);
  // Execute the real local save function from the HTML, not the test stub.
  const saveStart=html.indexOf('    function saveStateLocalOnly()');
  const saveEnd=html.indexOf('    // Keep a separate local recovery copy.',saveStart);
  assert.ok(saveStart>=0 && saveEnd>saveStart);
  h.sandbox.STORAGE_KEY='dominion_app_state_v2';
  vm.runInContext(html.slice(saveStart,saveEnd)+'\nthis.saveReal=saveStateLocalOnly;',h.sandbox);
  h.sandbox.appState.kalender.push({id:'later-edit'});
  h.sandbox.saveReal();
  const draft=JSON.parse(draftStorage.get('dominion_sync_conflict_draft_v1'));
  assert.deepEqual(draft.drafts.kalender,[{id:'a'},{id:'local'},{id:'later-edit'}]);
  const fresh=delayedHarness(remote,remote);
  vm.runInContext('restoreSyncConflictLock()',fresh.sandbox);
  assert.deepEqual(JSON.parse(JSON.stringify(fresh.sandbox.appState.kalender)),
    [{id:'a'},{id:'local'},{id:'later-edit'}]);
  assert.equal(fresh.sandbox.productionRoomLoaded,false);
  fresh.sandbox.runPersist();
  await settle();
  assert.equal(fresh.pending.length,0);
  draftStorage.clear();
});

test('read-only conflict review compares server and local without writing',async()=>{
  draftStorage.clear();
  const h=delayedHarness({kalender:[{id:'server'}],einkauf:[{id:'same'}]},
    {kalender:[{id:'local'}],einkauf:[{id:'same'}]});
  draftStorage.set('dominion_sync_conflict_draft_v1',JSON.stringify({
    createdAt:'2026-11-21T00:00:00.000Z',drafts:{
      kalender:[{id:'local'}],einkauf:[{id:'same'}]
    }
  }));
  const review=vm.runInContext('buildSyncConflictReview()',h.sandbox);
  assert.equal(review.status,'ready');
  assert.deepEqual(JSON.parse(JSON.stringify(review.collections.map(x=>[x.key,x.matchesServer]))),
    [['einkauf',true],['kalender',false]]);
  assert.deepEqual(h.pending,[]);
  assert.deepEqual(h.state.kalender,[{id:'server'}]);
  draftStorage.clear();
});

test('read-only conflict review fails safely when draft is corrupt or server unavailable',async()=>{
  draftStorage.clear();
  const h=delayedHarness({kalender:[]},{kalender:[]});
  draftStorage.set('dominion_sync_conflict_draft_v1','{invalid');
  assert.equal(vm.runInContext('buildSyncConflictReview().status',h.sandbox),'unreadable');
  draftStorage.set('dominion_sync_conflict_draft_v1',JSON.stringify({drafts:{kalender:[{id:'local'}]}}));
  h.sandbox.lastRemoteState=null;
  const review=vm.runInContext('buildSyncConflictReview()',h.sandbox);
  assert.equal(review.status,'server-unavailable');
  assert.equal(review.collections[0].matchesServer,null);
  assert.equal(h.pending.length,0);
  draftStorage.clear();
});

test('locked conflict preserves local draft but accepts unrelated remote updates',async()=>{
  draftStorage.clear();
  const remote={kalender:[{id:'server'}],einkauf:[{id:'old'}]};
  const h=listenerHarness(remote,{kalender:[{id:'local'}],einkauf:[{id:'old'}]});
  draftStorage.set('dominion_sync_conflict_draft_v1',JSON.stringify({
    drafts:{kalender:[{id:'local'}]}
  }));
  h.sandbox.productionSyncConflict=true;
  h.sandbox.productionRoomLoaded=false;
  h.deliver({kalender:[{id:'server'}],einkauf:[{id:'remote-update'}]});
  assert.deepEqual(h.sandbox.appState.kalender,[{id:'local'}]);
  assert.deepEqual(h.sandbox.appState.einkauf,[{id:'remote-update'}]);
  assert.equal(h.sandbox.productionRoomLoaded,false);
  assert.equal(h.pending.length,0);
  draftStorage.clear();
});

test('locked local save adds only edited collections to recovery draft',async()=>{
  draftStorage.clear();
  const remote={kalender:[{id:'server'}],einkauf:[{id:'unchanged'}]};
  const h=delayedHarness(remote,{kalender:[{id:'local'}],einkauf:[{id:'unchanged'}]});
  h.sandbox.productionSyncConflict=true;
  h.sandbox.productionRoomLoaded=false;
  draftStorage.set('dominion_sync_conflict_draft_v1',JSON.stringify({drafts:{kalender:[{id:'local'}]}}));
  vm.runInContext('saveSyncConflictDraft(null,null,true)',h.sandbox);
  const draft=JSON.parse(draftStorage.get('dominion_sync_conflict_draft_v1'));
  assert.deepEqual(Object.keys(draft.drafts),['kalender']);
  h.sandbox.appState.einkauf.push({id:'new-local'});
  vm.runInContext('saveSyncConflictDraft(null,null,true)',h.sandbox);
  const updated=JSON.parse(draftStorage.get('dominion_sync_conflict_draft_v1'));
  assert.deepEqual(Object.keys(updated.drafts).sort(),['einkauf','kalender']);
  draftStorage.clear();
});

test('conflict captures unsent edits in other collections before locking',async()=>{
  draftStorage.clear();
  const remote={kalender:[{id:'a'}],einkauf:[{id:'old'}]};
  const local={kalender:[{id:'a'},{id:'local'}],einkauf:[{id:'old'},{id:'local-shopping'}]};
  const h=delayedHarness(remote,local);
  h.sandbox.runPersist();
  await settle();
  h.mutateRemote('kalender',[{id:'a'},{id:'other-device'}]);
  h.flush();
  await settle();
  assert.equal(h.sandbox.productionSyncConflict,true);
  const draft=JSON.parse(draftStorage.get('dominion_sync_conflict_draft_v1'));
  assert.deepEqual(draft.drafts.kalender,local.kalender);
  assert.deepEqual(draft.drafts.einkauf,local.einkauf);
  assert.deepEqual(h.state.kalender,[{id:'a'},{id:'other-device'}]);
  draftStorage.clear();
});
