import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { configurePermissions, OFFICE } from '../security.mjs';
import { microphonePermission } from '../microphone.mjs';
function setup() {
 const contents=new EventEmitter();contents.getURL=()=>OFFICE+'/';contents.isDestroyed=()=>false;contents.mainFrame={url:OFFICE+'/'};contents.mainFrame.top=contents.mainFrame;
 const session={setPermissionCheckHandler(fn){this.check=fn;},setPermissionRequestHandler(fn){this.request=fn;}};
 const calls=[];let response=0,status='not-determined',osAllowed=true;
 const deps={platform:'darwin',BrowserWindow:{fromWebContents:()=>null},dialog:{async showMessageBox(options){calls.push(['dialog',options]);return{response};}},systemPreferences:{getMediaAccessStatus:()=>status,async askForMediaAccess(kind){calls.push(['os',kind]);if(osAllowed)status='granted';return osAllowed;}}};
 configurePermissions(session,microphonePermission(deps));
 const details={requestingUrl:OFFICE+'/',securityOrigin:OFFICE,isMainFrame:true,mediaTypes:['audio']};
 const request=(patch={})=>new Promise(resolve=>session.request(contents,'media',resolve,{...details,...patch}));
 const check=(patch={})=>session.check(contents,'media',OFFICE,{...details,mediaTypes:undefined,mediaType:'audio',...patch});
 return{contents,session,calls,deps,request,check,setResponse:v=>response=v,setStatus:v=>status=v,setOS:v=>osAllowed=v};
}
test('microphone requires native consent and OS approval; passive checks never prompt',async()=>{
 const h=setup();assert.equal(h.check(),false);assert.deepEqual(h.calls,[]);
 assert.equal(await h.request(),true);assert.equal(h.calls[0][0],'dialog');assert.deepEqual(h.calls[1],['os','microphone']);assert.equal(h.calls[0][1].defaultId,1);assert.equal(h.check(),true);
 h.contents.emit('did-start-navigation');assert.equal(h.check(),false);
});
test('camera, mixed devices, subframes, other ports and ambiguous requests never prompt',async()=>{
 const h=setup();
 for(const patch of [{mediaTypes:['video']},{mediaTypes:['audio','video']},{mediaTypes:undefined},{isMainFrame:false},{isMainFrame:undefined},{requestingUrl:'http://127.0.0.1:9/'},{securityOrigin:'https://evil.invalid'}])assert.equal(await h.request(patch),false);
 assert.deepEqual(h.calls,[]);assert.equal(h.check({mediaType:'video'}),false);
});
test('cancellation, OS refusal, errors and navigation during consent cannot grant audio',async()=>{
 const h=setup();h.setResponse(1);assert.equal(await h.request(),false);assert.equal(h.calls.length,1);
 h.setResponse(0);h.setOS(false);assert.equal(await h.request(),false);assert.equal(h.check(),false);
 h.setOS(true);h.deps.dialog.showMessageBox=async()=>{h.contents.emit('did-start-navigation');return{response:0};};assert.equal(await h.request(),false);
 h.deps.dialog.showMessageBox=async()=>{throw Error('closed');};assert.equal(await h.request(),false);
});
test('existing OS permission still requires app consent and cannot authorize a camera or child frame',async()=>{
 const h=setup();h.setStatus('granted');assert.equal(h.check(),false);assert.equal(await h.request(),true);
 assert.equal(h.calls.length,1);assert.equal(h.calls[0][0],'dialog');
 assert.equal(h.check({isMainFrame:false}),false);assert.equal(h.check({requestingUrl:'https://evil.invalid'}),false);
 assert.equal(h.check({mediaType:'video',mediaTypes:[]}),false);
 h.setStatus('denied');assert.equal(h.check(),false);
});
test('navigation while macOS is asking and destroyed documents invalidate the pending grant',async()=>{
 const h=setup();h.deps.systemPreferences.askForMediaAccess=async()=>{h.setStatus('granted');h.contents.emit('did-start-navigation');return true;};
 assert.equal(await h.request(),false);assert.equal(h.check(),false);
 h.deps.dialog.showMessageBox=async()=>{h.contents.isDestroyed=()=>true;return {response:0};};assert.equal(await h.request(),false);
});
test('Electron may omit securityOrigin for a main-frame audio request; an explicit mismatch still denies it',async()=>{
 const h=setup();
 assert.equal(await h.request({securityOrigin:undefined}),true);
 assert.equal(h.check({securityOrigin:undefined}),true);
 assert.equal(h.check({securityOrigin:'https://evil.invalid'}),false);
 assert.equal(await h.request({securityOrigin:'https://evil.invalid'}),false);
 assert.equal(await h.request({securityOrigin:undefined,requestingUrl:undefined}),false);
});
test('a document that was allowed captures again without asking until it navigates or macOS revokes access',async()=>{
 const h=setup();assert.equal(await h.request(),true);assert.equal(h.calls.length,2);
 assert.equal(await h.request(),true);assert.equal(h.calls.length,2);
 h.setStatus('denied');assert.equal(await h.request(),false);assert.equal(h.calls.length,3);
 h.setStatus('granted');assert.equal(await h.request(),true);
 const n=h.calls.length;h.contents.emit('did-start-navigation');assert.equal(await h.request(),true);assert.equal(h.calls.length,n+1);
 assert.equal(await h.request({mediaTypes:['audio','video']}),false);
});
