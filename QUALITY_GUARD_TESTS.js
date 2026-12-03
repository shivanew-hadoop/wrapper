const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync(__dirname+'/backend/server.js','utf8');
const c={console};vm.createContext(c);
vm.runInContext(src.slice(src.indexOf('function normalizeText('),src.indexOf('function decodeUpload('))+src.slice(src.indexOf('function isInterviewLogisticsQuestion('),src.indexOf('function isWeakConversationFragment(')),c);
const L=vm.runInContext('isInterviewLogisticsQuestion',c),S=vm.runInContext('isStartOfInterviewFiller',c);
assert.strictEqual(L('Okay. How would you approach a mic migrating an on prem banking data warehouse to AWS and Snowflake.'),false);
assert.strictEqual(L('How would you migrate an on prem data warehouse to AWS and Snowflake?'),false);
for(const x of ['Can you hear me?','is your mic on','turn off the camera','Okay.','Can you see my screen','mhmm okay','share your screen please'])assert.strictEqual(L(x),true,x);
for(const x of ['Okay.','Hello','Okay, let us start','good morning okay','mhmm okay'])assert.strictEqual(S(x),true,x);
for(const x of ['Okay. What is Spark?','Can you hear me?','Tell me about Snowflake streams'])assert.strictEqual(S(x),false,x);
const prep=src.slice(src.indexOf('async function prepareQuestion('),src.indexOf('async function prepareQuestion(')+3500);
assert.ok(/isStartOfInterviewFiller\(question\)\)\s*question='Tell me about yourself/.test(prep)&&prep.includes('[GUARD]'));
console.log('PASS: mic-migration false positive fixed, start-of-interview filler -> introduction, guard logging');
{const c2={console};vm.createContext(c2);
 vm.runInContext(src.slice(src.indexOf('function normalizeText('),src.indexOf('function decodeUpload('))+src.slice(src.indexOf('function isInterviewLogisticsQuestion('),src.indexOf('function isWeakConversationFragment(')),c2);
 const f=vm.runInContext('stripLogisticsNoise',c2);
 assert.strictEqual(f('Okay. How would you approach a mic migrating an on prem banking data warehouse to AWS and Snowflake.'),'How would you approach migrating an on prem banking data warehouse to AWS and Snowflake.');
 assert.strictEqual(f('Can you hear me? Is your mic on? How does Spark handle skew in joins?'),'How does Spark handle skew in joins?');
 assert.ok(/camera feed pipeline/.test(f('How would you design a camera feed pipeline in Kafka?')));
 assert.strictEqual(f('Can you hear me?'),'Can you hear me?');
 console.log('PASS: logistics noise stripped, real question kept');}
{const t=src;assert.ok(t.includes('PLAIN ENGLISH ANSWER FORMAT')&&t.includes('No greeting, no definition, no restating the question')&&t.includes('NO PREAMBLE: open immediately with the direct practical answer'));console.log('PASS: no-preamble + plain-English rules');}
