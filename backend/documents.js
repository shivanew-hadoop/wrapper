'use strict';
const {fork}=require('node:child_process');
const path=require('node:path');
let running=0;
const queue=[];
function run(){
  if(running>=2||!queue.length)return;
  const {file,resolve,reject}=queue.shift();
  running++;
  let child,timer,done=false;
  function finish(msg){
    if(done)return;
    done=true;
    clearTimeout(timer);
    if(child&&!child.killed)child.kill('SIGKILL');
    running--;
    if(typeof msg?.text==='string')resolve(msg.text);
    else reject(Error('Document processing failed'));
    run();
  }
  try{
    // Restrict parser lifetime and heap. Never forward provider credentials to document parsers.
    child=fork(path.join(__dirname,'document-child.js'),[],{
      execArgv:['--max-old-space-size=144'],env:{NODE_ENV:'production'},stdio:['ignore','ignore','ignore','ipc']
    });
    child.once('message',finish);
    child.once('exit',()=>finish());
    child.once('error',()=>finish());
    timer=setTimeout(()=>finish(),12000);
    child.send(file);
  }catch{finish();}
}
exports.extractDocumentText=file=>{
  if(!file?.base64)return Promise.resolve('');
  if(typeof file.base64!=='string'||file.base64.length>8388608||typeof file.name!=='string'||file.name.length>512||queue.length>=60)
    return Promise.reject(Error('Invalid file or processing queue full'));
  return new Promise((resolve,reject)=>{queue.push({file:{base64:file.base64,name:file.name},resolve,reject});run();});
};
