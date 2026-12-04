const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const source=html.match(/    function renderChat\(\) \{[\s\S]*?(?=    async function handleChatImageSelect)/)[0];
function fixture(top){
 let position=top,height=1000,load;
 const image={complete:false,addEventListener:(event,fn)=>{load=fn}};
 const container={clientHeight:300,get scrollHeight(){return height},get scrollTop(){return position},set scrollTop(v){position=Math.max(0,Math.min(v,height-300))},set innerHTML(v){height+=200},querySelectorAll:s=>s==='img'?[image]:[]};
 const context={document:{getElementById:id=>id==='chat-messages'?container:{}},appState:{chat:[{sender:'Master',timestamp:0,text:'test'}]},currentRole:'Master',getDisplayName:x=>x,chatAudioObjectUrls:[],formatAudioDuration:()=>'',escapeHtml:x=>x,badgeMark:()=>'',URL};
 vm.createContext(context);vm.runInContext(source,context);
 return {container,render:()=>context.renderChat(),imageLoad:()=>{height+=100;load?.()}};
}
test('chat follows incoming messages near bottom',()=>{const f=fixture(650);f.render();assert.equal(f.container.scrollTop,900)});
test('chat preserves position while reading older messages',()=>{const f=fixture(200);f.render();assert.equal(f.container.scrollTop,200)});
test('chat follows delayed image when still at bottom',()=>{const f=fixture(700);f.render();f.imageLoad();assert.equal(f.container.scrollTop,1000)});
test('chat does not override manual scroll on image load',()=>{const f=fixture(700);f.render();f.container.scrollTop=300;f.imageLoad();assert.equal(f.container.scrollTop,300)});
test('chat scroll container can shrink',()=>assert.match(html,/id="chat-messages" class="flex-1 min-h-0/));
test('dashboard revision count uses applicant',()=>assert.match(html,/currentRole === 'Daisy' && a.status === 'revision' && applicationAuthor\(a\) === 'Daisy'\)\)/));
