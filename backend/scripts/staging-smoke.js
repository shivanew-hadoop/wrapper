// Run from backend after npm ci. Uses disposable SQLite, synthetic credentials and loopback only.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process'),crypto=require('node:crypto'),WS=require('ws');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function smoke(){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'topper-check-'));
  const probe=http.createServer();
  await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
  const PORT=String(probe.address().port);
  await new Promise(r=>probe.close(r));
  const base='http://127.0.0.1:'+PORT;
  const child=spawn(process.execPath,[path.resolve(__dirname,'../server.js')],{cwd:tmp,stdio:'inherit',
    env:{PORT,DATA_DIR:tmp,NODE_ENV:'production',JWT_SECRET:crypto.randomBytes(48).toString('hex'),SystemRoot:process.env.SystemRoot||''}});
  const closed=new Promise(r=>child.once('exit',r));
  const post=async(p,body={},token='',status=200,id='')=>{
    const r=await fetch(base+p,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token,'x-topper-interview':id},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    assert.equal(r.status,status,p+' status '+r.status);
    return r.json();
  };
  try{
    for(let i=0;i<100;i++){
      if(child.exitCode!==null)throw Error('Backend exited');
      if(await fetch(base+'/health').then(r=>r.ok).catch(()=>false))break;
      await delay(100);
    }
    const account={email:'synthetic@example.org',name:'Synthetic',password:crypto.randomBytes(20).toString('hex')};
    await post('/api/auth/register',account);
    const {token}=await post('/api/auth/login',account);
    async function launch(deviceId){
      const l=await post('/api/desktop/launch-token',{},token);
      const b={deviceId,token:new URL(l.launchUrl).searchParams.get('token')};
      const d=await post('/api/desktop/exchange',b);
      await post('/api/desktop/exchange',b,'',401);
      return d.accessToken;
    }
    const first=await launch('one'),second=await launch('two');
    await post('/ask',{email:account.email},'',401);
    await post('/context-status',{email:'other@example.org'},first,403);
    await post('/context-status',{},first);
    await post('/preprocess-document',{file:{name:'sample.txt',base64:Buffer.from('Sample interview profile for a synthetic user with testing experience').toString('base64')}},first);
    const {sessionId}=await post('/api/usage/start',{},first);
    await post('/api/usage/start',{},second,409);
    await post('/api/usage/heartbeat',{sessionId},first);
    await post('/ask/stream',{text:'Test'},second,409,sessionId);
    const connect=token=>new Promise((resolve,reject)=>{
      const ws=new WS(base.replace('http:','ws:')+'/stt',{headers:{authorization:'Bearer '+token,'x-topper-interview':sessionId},handshakeTimeout:3000});
      ws.once('open',()=>{ws.close();resolve(true)});
      ws.once('error',e=>/Unexpected server response: 401/.test(e.message)?resolve(false):reject(e));
    });
    assert.equal(await connect(second),false);
    assert.equal(await connect(first),true);
    await post('/api/usage/stop',{sessionId},first);
    await post('/ask',{text:'Test'},first,409,sessionId);
    console.log('Local HTTP, token exchange, upload, device exclusion and WS upgrade passed. No live providers used.');
  }finally{
    child.kill();await closed;fs.rmSync(tmp,{recursive:true,force:true});
  }
}
smoke().catch(e=>{console.error(e);process.exitCode=1});
