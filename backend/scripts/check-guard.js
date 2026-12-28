// Offline handler checks. Real SQL in memory, fake desktop identities and simulated HTTP middleware.
const assert=require('node:assert/strict'),Module=require('node:module'),{DatabaseSync}=require('node:sqlite');
const {EventEmitter}=require('node:events'),security=require('../security');
const routes={},middleware=[],identities=new Map();
const app={disable(){},use(fn){if(typeof fn==='function')middleware.push(fn)},get(){},post(p,...handlers){routes[p]=handlers}};
let db,commerce;
class SQLite extends DatabaseSync{
  constructor(){super(':memory:');db=this}
  pragma(q){this.exec('PRAGMA '+q)}
  transaction(fn){return (...args)=>{this.exec('BEGIN');try{const x=fn(...args);this.exec('COMMIT');return x}catch(e){this.exec('ROLLBACK');throw e}}}
}
const pass=()=> (_q,_r,next)=>next();
const express={static:()=>{},json:pass};
const load=Module._load;
const mocks={'better-sqlite3':SQLite,express,bcryptjs:{},jsonwebtoken:{
 verify(raw,opt,config){const record=identities.get(raw);if(!record||config.issuer!=='topper-desktop')throw Error();return record;}
}};
Module._load=function(name,...args){return mocks[name]||load.call(this,name,...args)};
delete process.env.ADMIN_EMAIL;
delete process.env.ADMIN_PASSWORD;
process.env.JWT_SECRET='test'.repeat(12);
security.install(app,express,pass,new Set(['https://portal.example']),()=>commerce);
commerce=require('../commerce')({app,dataDir:'.',publicDir:'.'});
Module._load=load;
function request(path,token,body={},id='',origin){
 const req={method:'POST',path,headers:{origin,authorization:token?'Bearer '+token:'','x-topper-interview':id},body};
 const res=Object.assign(new EventEmitter(),{set(){return this},status(n){this.code=n;return this},json(d){this.data=d;this.emit('close');return this},code:200});
 const stack=[...middleware,...(routes[path]||[]),()=>res.json({ok:true,key:req.contextKey})];
 function next(){stack.shift()(req,res,next)}
 next();return {req,status:res.code,...res.data};
}
function identity(i,device){
 const sid='session-'+i+device;
 db.prepare('INSERT INTO desktop_sessions(id,user_id,device_id,created_at_ms,expires_at_ms) VALUES(?,?,?,?,?)').run(sid,i,device,Date.now(),Date.now()+600000);
 identities.set(sid,{sub:i,sid,type:'desktop'});return sid;
}
const sessions=[];
for(let i=1;i<=30;i++){
 db.prepare("INSERT INTO users(id,email,password_hash,name,credit_seconds) VALUES(?,?,'fake','Test',600)").run(i,'test'+i+'@example.org');
 const token=identity(i,'A');
 const start=request('/api/usage/start',token);
 assert.equal(start.ok,true);sessions.push([token,start.sessionId]);
}
const [t,id]=sessions[0],other=identity(1,'B');
for(const path of ['/ask','/ask/stream','/prepare-context','/validate-license','/preprocess-document','/context-status','/extract-screen-text','/prefetch-query','/api/usage/start','/api/usage/stop','/api/usage/heartbeat']){
 assert.equal(request(path,'').status,401,path);
}
assert.equal(request('/ask',t,{email:'test2@example.org'},id).status,403);
assert.equal(request('/ask',t,{},id,'https://unapproved.example').status,403);
assert.equal(request('/api/usage/start',other).status,409);
assert.equal(request('/api/usage/heartbeat',other,{sessionId:id}).status,404);
assert.equal(request('/ask/stream',other,{},id).status,409);
assert.equal(request('/ask/stream',t,{},sessions[1][1]).status,409);
assert.notEqual(request('/context-status',other).key,request('/context-status',t).key);
const audio=request('/ask',t,{},id).req;
assert(security.verifyAudio(audio,commerce,new Set()));
const timings=[];
for(let j=0;j<50;j++)for(const [token,lease] of sessions){
 const before=performance.now();const r=request('/ask/stream',token,{},lease);timings.push(performance.now()-before);assert.equal(r.key,token);
}
console.log('1500 serial synthetic guard calls, SQLite memory, simulated tokens. p95 ms',timings.sort((a,b)=>a-b)[1425].toFixed(3));
assert(request('/api/usage/stop',t,{sessionId:id}).ok);
assert(!security.verifyAudio(audio,commerce,new Set()));
assert.equal(request('/ask',t,{},id).status,409);
assert(request('/api/usage/start',other).ok);
db.prepare('UPDATE desktop_sessions SET revoked_at_ms=1 WHERE id=?').run(other);
assert.equal(request('/prepare-context',other).status,401);
assert(security.take('test',1));assert(!security.take('test',1));
const {extractDocumentText}=require('../documents');
const base64=Buffer.from('Synthetic content for a technical interview test file.').toString('base64');
(async()=>{
 assert.match(await extractDocumentText({name:'test.txt',base64}),/Synthetic/);
 await assert.rejects(extractDocumentText({name:'test.pdf',base64}));
 console.log('Guard, ownership, audio authorization, revocation, limits and text/file rejection checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
