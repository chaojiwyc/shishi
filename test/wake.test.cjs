const test = require('node:test'),vm = require('node:vm'), assert = require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/focus-wake.js'),'utf8');
function environment(supported=true){
 const handlers = new Map();const requests=[];
 function target(extra={}){const current={...extra,addEventListener(k,f){handlers.set(current.name+k,f)},dispatch(k){return handlers.get(current.name+k)?.()}};return current}
 const label={},hint={textContent:''},button={hidden:true,querySelector:()=>label,setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}};
 const view=target({open:true,name:'view'});const elements={'#focusView':view,'#focusWake':button,'#wakeInfo':hint};
 const doc=target({name:'doc',hidden:false,querySelector:s=>elements[s]});
 const wakeLock=supported?{request(type){
   assert.equal(type,'screen');
   const lock=target({name:'sentinel'+requests.length,released:false,release(){this.released=true;this.dispatch('release');return Promise.resolve();}});
   let grant,deny;
   const result=new Promise((resolve,reject)=>{grant=()=>resolve(lock);deny=()=>reject(new Error('battery'))});
   requests.push({grant,deny,lock});return result;
 }}:undefined;
 const scope=target({name:'window',document:doc,navigator:{wakeLock},isSecureContext:true,T:{running:false,mode:'stopwatch',phase:'work'}});
 scope.window=scope;
 vm.runInNewContext(source,scope);
 return {doc,view,button,label,hint,requests,t:scope.T,update:()=>scope.refreshFocusWake?.(),window:scope};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('unsupported devices hide the optional wake control',()=>{const {button}=environment(false);assert.equal(button.hidden,true);assert.equal(button.onclick,undefined)});
test('off by default, explicit opt-in, pauses and closes release without changing timing',async()=>{
 const a=environment();assert.equal(a.button.hidden,false);
 a.t.running=true;a.update();assert.equal(a.requests.length,0);
 a.button.onclick();a.update();a.update();assert.equal(a.requests.length,1);
 a.requests[0].grant();await flush();
 assert.equal(a.label.textContent,'已保持亮屏');
 a.t.running=false;a.update();assert(a.requests[0].lock.released);
 a.t.running=true;a.update();a.requests[1].grant();await flush();
 a.view.open=false;a.view.dispatch('close');
 assert.equal(a.requests[1].lock.released,true);assert.equal(a.button['aria-pressed'],'false');assert.equal(a.t.running,true);
 a.view.open=true;a.update();assert.equal(a.requests.length,2);
});
test('late resolution is released, foreground re-acquires once, breaks do not keep screen on',async()=>{
 const a=environment();a.t.mode='pomodoro';a.t.running=true;a.button.onclick();
 a.doc.hidden=true;a.doc.dispatch('visibilitychange');a.requests[0].grant();await flush();
 assert(a.requests[0].lock.released);a.doc.hidden=false;a.doc.dispatch('visibilitychange');a.update();
 assert.equal(a.requests.length,2);a.requests[1].grant();await flush();
 a.t.phase='break';a.update();assert(a.requests[1].lock.released);
 a.t.phase='work';a.update();a.requests[2].grant();await flush();a.window.dispatch('pagehide');
 assert(a.requests[2].lock.released);
});
test('permission refusal or system revocation cannot interrupt the clock or cause a prompt loop',async()=>{
 const a=environment();a.button.onclick();assert.equal(a.requests.length,0);
 a.t.running=true;a.update();a.requests[0].deny();await flush();a.update();
 assert.equal(a.requests.length,1);assert(a.hint.textContent);assert(a.t.running);
 a.button.onclick();a.requests[1].grant();await flush();a.requests[1].lock.release();a.update();assert.equal(a.requests.length,2);
 assert.equal(a.button['aria-pressed'],'false');assert(a.t.running);
});
