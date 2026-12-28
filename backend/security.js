'use strict';
// One Railway process owns the in-memory contexts. Do not split these counters across replicas.
const setup = new Set(['/validate-license','/preprocess-document','/prepare-context','/context-status']);
const live = new Set(['/ask','/ask/stream','/prefetch-query','/extract-screen-text']);
const buckets = new Map(), inflight = new Map(), sockets = new Map();
const cleanPath = p => p.toLowerCase().replace(/\/+$/, '');
function take(key, limit, now=Date.now()) {
  let b=buckets.get(key);
  if(!b || b.until<=now) {
    if(!b && buckets.size>=20000)return false;
    buckets.set(key,b={count:0,until:now+60000});
  }
  return ++b.count<=limit;
}
setInterval(()=>{for(const [k,v] of buckets)if(v.until<=Date.now())buckets.delete(k);},60000).unref();
function deny(res,status,error){return res.status(status).json({ok:false,error});}
function install(app,express,cors,allowed,getCommerce) {
  app.disable('x-powered-by');
  const permitted = origin=>!origin||allowed.has(origin);
  app.use((req,res,next)=>{
    res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'SAMEORIGIN'});
    if(req.path.startsWith('/api/')||req.method==='POST')res.set('Cache-Control','no-store');
    if(!permitted(req.headers.origin))return deny(res,403,'Unapproved origin');
    next();
  });
  app.use(cors({origin:(origin,cb)=>cb(null,permitted(origin))}));
  const json=limit=>express.json({limit,inflate:false,verify(req,_res,buf){
    if(['/api/cashfree/webhook','/api/payments/webhook'].includes(cleanPath(req.path)))req.rawBody=buf;
  }});
  const small=json('128kb'),normal=json('1mb'),large=json('18mb');
  app.use((req,res,next)=>{
    if(req.method!=='POST')return next();
    const p=cleanPath(req.path), interview=setup.has(p)||live.has(p);
    if(/^\/api\/(auth\/(login|register)|desktop\/exchange|demo-request)$/.test(p)){
      if(!take(req.ip+':'+p,p==='/api/auth/register'?40:120))return deny(res,429,'Try again later');
    }
    const parse=()=>{
      const parser=['/prepare-context','/preprocess-document','/extract-screen-text','/ask/stream','/api/desktop/interview-transcripts'].includes(p)?large:interview?small:normal;
      parser(req,res,err=>{
        if(err)return deny(res,err.status===413?413:400,'Invalid or oversized body');
        if(!req.body||typeof req.body!=='object'||Array.isArray(req.body))return deny(res,400,'Expected a JSON object');
        if(p.startsWith('/api/auth/')&&!take('login:'+String(req.body.email||'').trim().toLowerCase().slice(0,256),12))return deny(res,429,'Try again later');
        if(interview){
          const email=req.desktopUser.email.toLowerCase();
          if(req.body.email && String(req.body.email).trim().toLowerCase()!==email)return deny(res,403,'Account mismatch');
          req.body.email=email;
          req.contextKey=req.desktopSession.id;
          if(p==='/prepare-context'){
            if(String(req.body.jdText||'').length>100000)return deny(res,413,'Pasted JD is too long');
            if(process.env.TOPPER_DEEPSEEK_ONLY==='true')req.body.answerProvider='deepseek';
          }
          if(live.has(p)&&!getCommerce().activeInterview(req))return deny(res,409,'Start listening before asking a question.');
        }
        next();
      });
    };
    if(!interview)return parse();
    getCommerce().desktopAuth(req,res,()=>{
      const id=req.desktopUser.id;
      if(req.desktopUser.credit_seconds<=0)return deny(res,402,'No credits remaining');
      const group=setup.has(p)?'setup':p==='/prefetch-query'?'warm':'live';
      const key=id+':'+group;
      if(!take(key,group==='setup'?36:group==='warm'?240:90))return deny(res,429,'Please slow down');
      if((inflight.get(key)||0)>=4)return deny(res,429,'Too many concurrent requests');
      inflight.set(key,(inflight.get(key)||0)+1);
      res.once('close',()=>{const n=inflight.get(key)-1;if(n)inflight.set(key,n);else inflight.delete(key);});
      parse();
    });
  });
}
function verifyAudio(req,commerce,origins){
  if(req.headers.origin&&!origins.has(req.headers.origin))return false;
  let ok=false;
  const reject={status(){return this;},json(){}};
  commerce.desktopAuth(req,reject,()=>{ok=commerce.activeInterview(req);});
  return !!ok;
}
function trackAudio(ws,req,commerce,origins){
  const id=req.desktopUser.id;
  const previous=sockets.get(id);
  sockets.set(id,ws);
  if(previous)previous.close(1008,'Reconnected');
  const timer=setInterval(()=>{
    if(!verifyAudio(req,commerce,origins))ws.close(1008,'Interview ended');
  },5000);
  ws.once('close',()=>{clearInterval(timer);if(sockets.get(id)===ws)sockets.delete(id);});
}
module.exports={install,verifyAudio,trackAudio,take};
