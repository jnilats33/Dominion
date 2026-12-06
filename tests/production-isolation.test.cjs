const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('Production room and storage identity',()=>{
 const html=read('index.html');
 assert.match(html,/const DEFAULT_ROOM_CODE = 'D\+W Connection';/);
 assert.match(html,/const STORAGE_KEY = 'dominion_app_state_v2';/);
 assert.doesNotMatch(html,/httpsCallable\('lovenseTest/);
});
test('Production backend excludes test exports',()=>{
 const s=read('functions/index.js');
 assert.match(s,/const ROOM = 'D\+W Connection';/);
 assert.doesNotMatch(s,/exports\.\w*Test\w*\s*=/);
 assert.match(s,/exports\.sendProductionReminders\s*=/);
});
test('Production update channel and package',()=>{
 const s=read('mobile/native-version.js');
 assert.match(s,/updates%2Fproduction%2Fmanifest\.json/);
 assert.match(s,/manifest\.channel !== 'production'/);
 assert.match(s,/app\.dominion\.mobile'/);
 assert.doesNotMatch(s,/updates%2Ftest%2F/);
 const j=read('mobile/android/app/src/main/java/app/dominion/mobile/DominionUpdatePlugin.java');
 assert.match(j,/updates%2Fproduction%2FDominion-PROD-/);
});
test('Production native push uses production callables',()=>{
 const s=read('mobile/native-push.js');
 assert.match(s,/registerProductionPushDevice/);
 assert.match(s,/unregisterProductionPushDevice/);
 assert.doesNotMatch(s,/(?:register|unregister|get|set)Test(?:Push|Reminder)/);
});
