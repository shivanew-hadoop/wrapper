// Website-only demo submission. Server-side email via Resend HTTPS API.
module.exports = function registerDemo(app) {
  const attempts = new Map();
  let active = 0;
  app.post('/api/demo-request', async (req,res) => {
    const now=Date.now();
    for(const [key,v] of attempts) if(v.until<=now) attempts.delete(key);
    const key=req.ip || 'unknown';
    const v=attempts.get(key)||{count:0,until:now+3600000};
    if(v.count>=5 || attempts.size>=10000 || active>=5) return res.status(429).json({error:'Please try again later.'});
    const field=(k,max)=>typeof req.body?.[k]==='string' ? req.body[k].trim().slice(0,max+1) : '';
    const name=field('name',100),email=field('email',254),time=field('time',200);
    if(!name||name.length>100||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!time||time.length>200) return res.status(400).json({error:'Enter a valid name, email and preferred time.'});
    if(!process.env.RESEND_API_KEY||!process.env.TOPPER_DEMO_FROM) return res.status(503).json({error:'Demo email is temporarily unavailable. Please contact Topper Support.'});
    v.count++; attempts.set(key,v); active++;
    try {
      const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.TOPPER_DEMO_FROM,to:['contact.topperteam@gmail.com'],reply_to:email,subject:'Topper demo request',text:`Name: ${name}\nEmail: ${email}\nPreferred time: ${time}`}),signal:AbortSignal.timeout(12000)});
      if(!r.ok) throw new Error('Email provider rejected request');
      res.json({ok:true});
    } catch(e) { console.warn('[DEMO] Email submission failed:',e.message);res.status(502).json({error:'Unable to send your request. Please retry or contact Topper Support.'}); } finally {active--;}
  });
};
