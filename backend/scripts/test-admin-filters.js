const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT,name TEXT,role TEXT,status TEXT,credit_seconds INTEGER,created_at TEXT); CREATE TABLE usage_sessions(id TEXT,user_id INTEGER,started_at_ms INTEGER,status TEXT); CREATE TABLE credit_ledger(user_id INTEGER,created_at TEXT,reason TEXT,delta_seconds INTEGER,reference TEXT); CREATE TABLE orders(user_id INTEGER,paid_at TEXT,created_at TEXT,status TEXT,currency TEXT,amount_paise INTEGER,provider_order_id TEXT);`);
const insert=db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)');
for(let i=1;i<=55;i++)insert.run(i,`user${i}@example.com`,i===1?'Alice':'User','user','active',1080,i<=5?'2026-11-01 12:00:00':'2026-11-30 23:59:59');
insert.run(56,'admin@example.com','Admin','admin','active',0,'2026-11-30');
let handler;const guard=()=>{};require('../admin-routes')({app:{get:(p,g,h)=>{assert.equal(g,guard);handler=h},post:()=>{}},db,auth:r=>{assert.equal(r,'admin');return guard}});
function query(q){let result,status=200;const res={set:()=>res,status:n=>{status=n;return res},json:d=>{result=d;return res}};handler({query:q},res);return {status,...result};}
assert.equal(query({}).userTotal,55);assert.equal(query({}).users.length,50);assert.equal(query({userPage:1}).users.length,5);assert.equal(query({userPage:99}).userPage,1);assert.equal(query({search:' ALICE '}).userTotal,1);assert.equal(query({search:'missing'}).userTotal,0);assert.equal(query({search:'%'}).userTotal,0);assert.equal(query({from:'2026-11-30',to:'2026-11-30'}).userTotal,50);assert.equal(query({from:'2026-11-01',to:'2026-11-01'}).userTotal,5);assert.equal(query({from:'2026-11-30',to:'2026-11-01'}).status,400);assert.equal(query({from:'2026-02-30'}).status,400);assert.equal(query({}).activityTotal,55);console.log('Admin filtering, pagination, UTC dates, role exclusion and activity query passed');
