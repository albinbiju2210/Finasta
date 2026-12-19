// Exercise React state boundaries using a DOM root without native views or a device.
// Host mocks intentionally suppress paint. Counts measure JS updates, never frame times.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),ts=require('typescript'),React=require('react');
const doc={nodeType:9,addEventListener(){},removeEventListener(){},defaultView:{HTMLIFrameElement:class{},location:{protocol:'file:'}}};
const container={nodeType:1,tagName:'DIV',nodeName:'DIV',ownerDocument:doc,addEventListener(){},removeEventListener(){}};
global.window=doc.defaultView;global.document=doc;
const {createRoot}=require('react-dom/client'),{flushSync}=require('react-dom');
const tick=()=>new Promise(r=>setTimeout(r,30));
test('composer keeps keystrokes out of the financial screen and respects session boundaries', async t=>{
 const path=require('node:path').join(__dirname,'..');
 let top=0,editor=0,choices=0,input;
 const actions={},fields={};
 const group=({children})=>children,none=()=>null;
 const db={},engine={reset(){},input:async()=>({message:"Synthetic response"})},assistant={answer:async()=>[]};
 require('../scripts/ledger-fixture.cjs');
 let saved=null,denyErase=false;
 const mocks={
 react:React,'react/jsx-runtime':require('react/jsx-runtime'),
 'react-native':{Platform:{OS:'android'},Keyboard:{dismiss(){}},Text:none,View:group,ScrollView:group,ActivityIndicator:none},
 'expo-router':{useRouter:()=>({})},'expo-sqlite':{useSQLiteContext:()=>db},
 'expo-crypto':{getRandomBytesAsync:async n=>require('node:crypto').randomBytes(n)},'@/components/account-ui':{ui:{},Action:p=>{actions[p.label]=p;return null}},
 '@/components/glass':{GlassCard:group,FinancialSummaryCard:group,GlassScreen:p=>{top++;return p.children},GlassChoice:()=>{choices++;return null},GlassInput:p=>{if(p.secureTextEntry)fields[p.accessibilityLabel]=p;else {editor++;input=p;}return null}},
 '@/components/page-header':{PageHeader:none},'@/constants/theme':{palette:{}},
 '@/intelligence/assistant':{cloud:{available:false},localAssistant:()=>assistant},
 '@/intelligence/session':{createSession:()=>engine},'@/intelligence/context':{questions:{summary:'Summary',food:'Food'}},
 '@/intelligence/conversation':require('../src/intelligence/conversation.ts'),
 '@/intelligence/chat-store':{readHistory:()=>saved,storeHistory:s=>{if(denyErase&&s===null)throw Error('storage failure');saved=s}},'@/intelligence/protected-chats':require('../src/intelligence/protected-chats.ts'),
 '@/intelligence/history':require('../src/intelligence/history.ts'),'@/intelligence/period':{windows:['Month to date','Last month','Last 7 days','Last 30 days']}
 };
 const src=fs.readFileSync(path+'/src/app/assistant.tsx','utf8');
 const out=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});
 const exp={};new Function('require','exports',out.outputText)(name=>mocks[name],exp);
 const root=createRoot(container);
 flushSync(()=>root.render(React.createElement(exp.default)));await tick();
 top=editor=choices=0;
 let value='';
 for(const c of 'Spent 300 on food using Cash'){value+=c;flushSync(()=>input.onChangeText(value))}
 if(input.value!==value)throw Error('lost draft');
 t.after(()=>root.unmount());
 assert.equal(top,1);
 assert.equal(editor,value.length);
 assert.equal(choices,9);
 const click=label=>{assert.ok(actions[label]&&!actions[label].disabled,label);flushSync(()=>actions[label].onPress());};
 const until=async fn=>{for(let i=0;i<200;i++){if(fn())return;await tick();}assert.fail('state timeout');};
 click('Send');
 await until(()=>input.value==='');
 assert.equal(saved,null);
 click('Chats');
 const secret=require('node:crypto').randomBytes(16).toString('hex');
 const enable=async()=>{
   flushSync(()=>Object.values(fields).forEach(field=>field.onChangeText(secret)));
   click('Keep encrypted history');
   await until(()=>saved!==null&&!actions.Chats.disabled);
   const current=await mocks['@/intelligence/protected-chats'].unlockChats(saved,secret);
   assert.equal(current.threads[0].turns.length,0);
 };
 await enable();
 flushSync(()=>input.onChangeText('Show my transactions'));
 const initial=saved;
 click('Send');
 await until(()=>saved!==initial&&!actions.Chats.disabled);
 assert.equal((await mocks['@/intelligence/protected-chats'].unlockChats(saved,secret)).threads[0].turns.length,1);
 click('Chats');
 click('Turn off and erase history');
 assert.equal(saved,null);
 await enable();
 const retained=saved;
 denyErase=true;
 click('Turn off and erase history');
 flushSync(()=>input.onChangeText('Session only after storage error'));
 click('Send');
 await until(()=>input.value==='');
 assert.equal(saved,retained);
});
