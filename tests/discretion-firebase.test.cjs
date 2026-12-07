const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../functions/index.js'),'utf8');
function slice(a,b){const i=source.indexOf(a),j=source.indexOf(b,i);assert.ok(i>=0&&j>i);return source.slice(i,j);}
function harness(pref=true){
 const sent=[];
 const c={ROLES:new Set(['Master','Daisy']),PUSH_EVENTS:new Set(['task','taskReminder','calendarReminder']),ROOM:'test',PUSH_PREF_PATH:'prefs',logger:{info(){}},createHash,reminderTime:Date.parse,getDatabase:()=>({ref:p=>({get:async()=>({val:()=>p.startsWith('prefs')?pref:{a:{token:'normal',discretion:false},b:{token:'protected',discretion:true}}})})}),getMessaging:()=>({sendEachForMulticast:async p=>{sent.push(p);return {responses:p.tokens.map(()=>({success:true})),successCount:p.tokens.length,failureCount:0};}})};
 vm.createContext(c);vm.runInContext(slice('async function notifyRole(','function otherRole(')+slice('function reminderCandidates(','// Atomic deadline processing'),c);return {c,sent};
}
test('sensitive push excludes protected device',async()=>{const {c,sent}=harness();await c.notifyRole('Daisy','Title','Body','task');assert.equal(sent[0].tokens.join(','),'normal');});
test('neutral push reaches both devices with generic payload and expiry',async()=>{const {c,sent}=harness();await c.notifyRole('Daisy','Private title','Private body','task','task',true);const p=sent[0];assert.equal(p.tokens.join(','),'normal,protected');assert.equal(p.data.body,'Neue Aktivität');assert.equal(p.data.title,'Dominion');assert.equal(p.data.neutral,'true');assert.equal(p.android.ttl,60000);assert.ok(Number(p.data.issuedAt)>0);});
test('disabled preference suppresses even neutral push',async()=>{const {c,sent}=harness(false);assert.equal((await c.notifyRole('Daisy','T','B','task','task',true)).status,'disabled');assert.equal(sent.length,0);});
const now=Date.parse('2027-01-01T12:00:00Z');
const reminders={enabled:true,configuredAt:now-600000,recipient:'Daisy',offsets:[0,0]};
test('task reminders deduplicate offsets and require explicit neutrality',()=>{const {c}=harness();const task={id:'a',status:'open',deadline:new Date(now).toISOString(),reminders};for(const flag of [false,true,undefined]){const rows=c.reminderCandidates({mgmt:{aufgaben:[{...task,discreet:flag}]}},now);assert.equal(rows.length,1);assert.equal(rows[0].neutral,flag===false);}});
test('mixed calendar group is sensitive regardless of order',()=>{const {c}=harness();const base={groupId:'g',date:'2027-01-01',time:'12:00:00Z',reminders};const a={...base,id:'a',discreet:false},b={...base,id:'b',discreet:true};for(const kalender of [[a,b],[b,a]]){const rows=c.reminderCandidates({kalender},now);assert.equal(rows.length,1);assert.equal(rows[0].neutral,false);}});
