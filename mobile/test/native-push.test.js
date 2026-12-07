const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../native-push.js'),'utf8');
const B='dominion-native-push-binding-v1',P='dominion-native-push-pending-v1';
const old={role:'Master',token:'old-token',deviceId:'same-device'};
async function harness({saved, pending, fail=false, deviceId='same-device', oldSession=false, duringRegister=null, mode=true, failMode=false}={}){
 const store=new Map();
 if(saved)store.set(B,JSON.stringify(saved));
 if(pending)store.set(P,JSON.stringify(pending));
 const calls=[];
 let api;
 const user={getIdToken:async()=> 'auth'};
 const app={auth:()=>({currentUser:user})};
 const plugin={deactivate:async()=>calls.push('deactivate'),enable:async()=>({token:'new-token'}),setDiscretion:async({enabled})=>{calls.push('mode:'+enabled);if(failMode)throw Error('storage');},confirmRegistration:async()=>calls.push('confirm')};
 const window={Capacitor:{isNativePlatform:()=>true,getPlatform:()=> 'android',Plugins:{DominionPush:plugin,DominionAppCheck:{getToken:async()=>({token:'check'})},CapacitorHttp:{post:async req=>{
 const name=req.url.split('/').pop();calls.push(name);
 if(name==='registerProductionPushDevice'&&duringRegister) duringRegister(api);
 if(name==='registerProductionPushDevice'&&fail)throw Error('network');
 return {status:200,data:{result:name==='registerProductionPushDevice'?{registered:true}:name==='setProductionPushDeviceDiscretion'?{saved:true}:{unregistered:true}}};
 }}}}};
 vm.runInNewContext(source,{window,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},roleApps:new Map(oldSession?[['Master',app],['Daisy',app]]:[['Daisy',app]]),roleFirebaseApp:()=>app,currentRole:'Daisy',discretionEnabled:()=>mode,getDevicePrefs:()=>({nativePushDeviceId:deviceId}),saveDevicePrefs:()=>{},setPushPermissionStatus:()=>{},document:{addEventListener:()=>{}},console:{warn:()=>{}}});
 api=window.DominionNativePush;
 await new Promise(resolve=>setImmediate(resolve));
 return {store,calls,api:window.DominionNativePush};
}
test('confirmed registration clears journal',async()=>{const h=await harness();await h.api.register(true);assert.equal(JSON.parse(h.store.get(B)).role,'Daisy');assert.equal(h.store.has(P),false);assert.ok(h.calls.includes('confirm'));});
test('network failure retains journal without native confirmation',async()=>{const h=await harness({fail:true});await h.api.register(true);assert.equal(JSON.parse(h.store.get(P)).role,'Daisy');assert.ok(!h.calls.includes('confirm'));});
test('same device recovers without old session',async()=>{const h=await harness({saved:old});await h.api.register(true);assert.equal(JSON.parse(h.store.get(B)).role,'Daisy');assert.ok(h.calls.includes('confirm'));});
test('different device blocks unresolved replacement',async()=>{const h=await harness({saved:old,deviceId:'different'});await h.api.register(true);assert.equal(JSON.parse(h.store.get(B)).role,'Master');assert.ok(!h.calls.includes('registerProductionPushDevice'));});
test('restart cleans pending registration with available session',async()=>{const h=await harness({pending:old,oldSession:true});assert.equal(h.store.has(P),false);assert.ok(h.calls.includes('unregisterProductionPushDevice'));});
test('invalidate removes confirmed binding',async()=>{const h=await harness();await h.api.register(true);await h.api.invalidate();assert.equal(h.store.has(B),false);assert.ok(h.calls.includes('unregisterProductionPushDevice'));});

test('invalidation during server registration prevents native confirmation',async()=>{let cleanup;const h=await harness({duringRegister:api=>{cleanup=api.invalidate();}});await h.api.register(true);await cleanup;assert.ok(!h.calls.includes('confirm'));assert.equal(h.store.has(B),false);assert.equal(h.store.has(P),false);});

test('native mode saved before confirmation and synchronized using native binding',async()=>{const h=await harness();await h.api.register(true);await h.api.syncDiscretion(true);assert.ok(h.calls.indexOf('mode:true')>=0);assert.ok(h.calls.indexOf('mode:true')<h.calls.indexOf('confirm'));assert.ok(h.calls.includes('setProductionPushDeviceDiscretion'));});
test('failed local mode persistence prevents confirmation',async()=>{const h=await harness({failMode:true});await h.api.register(true);assert.ok(!h.calls.includes('confirm'));});
test('stale mode request is ignored',async()=>{const h=await harness({mode:true});await h.api.register(true);await h.api.syncDiscretion(true);const n=h.calls.length;await h.api.syncDiscretion(false);assert.equal(h.calls.length,n);});
