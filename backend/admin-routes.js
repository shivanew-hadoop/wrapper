'use strict';
module.exports=function({app,db,auth,credit,emailOf,bcrypt,publicUser}){
 db.exec(`CREATE TABLE IF NOT EXISTS admin_audit(id INTEGER PRIMARY KEY, actor TEXT NOT NULL, user_id INTEGER NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
 const page=v=>Math.min(100000,Math.max(0,Math.floor(Number(v)||0)))*50;
 const guard=auth('admin');
 app.get('/api/admin/dashboard',guard,(req,res)=>{
 const stats=db.prepare("SELECT COUNT(*) users,COALESCE(SUM(credit_seconds>0),0) credited,COALESCE(SUM(credit_seconds=0),0) pending FROM users WHERE role='user'").get();
 stats.active=db.prepare("SELECT COUNT(*) n FROM usage_sessions WHERE status='active'").get().n;
 const search=String(req.query.search||'').trim().slice(0,100);
 const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 const from=req.query.from||'',to=req.query.to||'';
 if((from&&!validDate(from))||(to&&!validDate(to))||(from&&to&&from>to))return res.status(400).json({error:'Invalid registration date range'});
 const clauses=["role='user'"],args=[];
 if(search){clauses.push("(instr(lower(email),lower(?))>0 OR instr(lower(COALESCE(name,'')),lower(?))>0)");args.push(search,search);}
 if(from){clauses.push("date(created_at)>=?");args.push(from);}
 if(to){clauses.push("date(created_at)<=?");args.push(to);}
 const where=' WHERE '+clauses.join(' AND ');
 const userTotal=db.prepare('SELECT COUNT(*) n FROM users'+where).get(...args).n;
 const userOffset=Math.min(page(req.query.userPage),Math.max(0,Math.ceil(userTotal/50)-1)*50);
 const users=db.prepare('SELECT id,email,name,status,credit_seconds,created_at FROM users'+where+' ORDER BY id DESC LIMIT 50 OFFSET ?').all(...args,userOffset);
 const events=`SELECT u.created_at time,u.email,'Registration' event,'' detail FROM users u WHERE role='user' UNION ALL SELECT l.created_at,u.email,l.reason,CAST(l.delta_seconds AS TEXT)||' seconds · '||COALESCE(l.reference,'') FROM credit_ledger l JOIN users u ON u.id=l.user_id UNION ALL SELECT COALESCE(o.paid_at,o.created_at),u.email,'Payment: '||o.status,o.currency||' '||printf('%.2f',o.amount_paise/100.0)||' · '||o.provider_order_id FROM orders o JOIN users u ON u.id=o.user_id UNION ALL SELECT datetime(s.started_at_ms/1000,'unixepoch'),u.email,'Session: '||s.status,s.id FROM usage_sessions s JOIN users u ON u.id=s.user_id UNION ALL SELECT a.created_at,u.email,a.action,'By '||a.actor FROM admin_audit a JOIN users u ON u.id=a.user_id`;
 const activity=db.prepare('SELECT * FROM ('+events+') ORDER BY time DESC LIMIT 50 OFFSET ?').all(page(req.query.activityPage));
 const activityTotal=db.prepare('SELECT COUNT(*) n FROM ('+events+')').get().n;
 const revenue=db.prepare("SELECT currency,SUM(amount_paise) total FROM orders WHERE status='paid' GROUP BY currency").all();for(const r of revenue)stats['Paid '+r.currency]=(r.total/100).toFixed(2);
 res.set('Cache-Control','no-store').json({ok:true,stats,users,userTotal,userPage:userOffset/50,activity,activityTotal});
 });
 const target=email=>db.prepare("SELECT * FROM users WHERE email=? AND role='user'").get(emailOf(email));
 app.post('/api/admin/credits',guard,(req,res)=>{const u=target(req.body.email),minutes=Number(req.body.minutes);if(!u||!Number.isSafeInteger(minutes)||!minutes||Math.abs(minutes)>1000000)return res.status(400).json({error:'Select a user and valid whole minutes'});credit(u.id,minutes*60,'admin_adjustment',`admin:${req.authUser.email}`);res.json({ok:true,user:publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id))});});
 app.post('/api/admin/reset-password',guard,(req,res)=>{const u=target(req.body.email),password=String(req.body.password||'');if(!u||password.length<12||Buffer.byteLength(password)>72)return res.status(400).json({error:'Select a user and a password of 12–72 bytes'});const hash=bcrypt.hashSync(password,12);db.transaction(()=>{db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash,u.id);db.prepare('INSERT INTO portal_revisions(user_id,revision) VALUES(?,1) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1').run(u.id);db.prepare('UPDATE desktop_sessions SET revoked_at_ms=? WHERE user_id=? AND revoked_at_ms IS NULL').run(Date.now(),u.id);db.prepare('UPDATE desktop_launch_tokens SET used_at_ms=? WHERE user_id=? AND used_at_ms IS NULL').run(Date.now(),u.id);db.prepare('INSERT INTO admin_audit(actor,user_id,action) VALUES(?,?,?)').run(req.authUser.email,u.id,'Password reset');})();res.json({ok:true});});
};
