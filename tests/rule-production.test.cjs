const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
test('inline JavaScript parses',()=>{const scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(s=>s.trim());assert.ok(scripts.length);for(const s of scripts)new vm.Script(s);});
test('production room retained',()=>assert.match(html,/const DEFAULT_ROOM_CODE = 'D\+W Connection';/));
test('production push callable retained',()=>{assert.ok(html.includes("httpsCallable('registerProductionPushDevice')"));assert.ok(!html.includes("httpsCallable('registerTestPushDevice')"));});
test('development rule importer excluded',()=>assert.ok(!html.includes('importDevelopmentRuleCatalog')));
test('reminder editor included',()=>{for(const n of ['reminderDefaults','renderReminderDefaultsPanel','renderReminderEditor','readReminderEditor'])assert.ok(html.includes('function '+n+'('),n);});
test('rule module loaded before main program',()=>{const i=html.indexOf('src="./rule-tree.js"');assert.ok(i>=0&&i<html.indexOf('const APP_VERSION'));});
test('rule writes target production environment',()=>{const lines=html.split('\n').filter(l=>l.includes('ruleWriteBlocked()')&&l.includes('!isProductionClient()'));assert.equal(lines.length,5);for(const l of lines){assert.ok(l.includes('DEFAULT_ROOM_CODE'));assert.ok(!l.includes('DEVELOPMENT_TEST_ROOM'));}});

test('rule creation separately checks environment and write readiness',()=>{const start=html.indexOf('async function addRuleChild(');assert.ok(start>=0);const body=html.slice(start,start+12000);const env=body.indexOf("if(!isProductionClient()||firebaseRoomPathPending!==DEFAULT_ROOM_CODE)throw");const ready=body.indexOf('if(ruleWriteBlocked()||isApplyingRemoteUpdate||pendingCollectionWrites.size)throw');const tx=body.indexOf('.transaction(');assert.ok(env>=0&&ready>env&&tx>ready);});

test('production client guard rejects test and unrelated browser origins',()=>{const source=html.match(/function isProductionClient\(\)\{[^\n]+\}/)[0];for(const [hostname,pathname,native,platform,expected] of [['jnilats33.github.io','/Dominion/',false,'web',true],['jnilats33.github.io','/Dominion-Test/',false,'web',false],['localhost','/',false,'web',false],['localhost','/',true,'android',true],['localhost','/',true,'ios',false]]){const ctx=vm.createContext({location:{hostname,pathname},window:{Capacitor:{isNativePlatform:()=>native,getPlatform:()=>platform}}});assert.equal(vm.runInContext(source+';isProductionClient()',ctx),expected);}});
