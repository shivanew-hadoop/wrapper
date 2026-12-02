import assert from 'node:assert/strict';import {refine,practice} from './practice.mjs';
assert.equal((await refine('What is Spring Boot?',[],()=>{throw Error()})).status,'skipped');
assert.equal((await refine('What about that part?',[],()=>new Promise(()=>{}),10)).status,'fallback');
const q='Like, how did you measure caching in Splunk?';
const result=await practice(q,[],{},async(s,i,stream)=>stream?(async function*(){yield new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Sample answer"}}]}\n\ndata: [DONE]\n\n');})():'How did you measure caching improvements in Splunk?');
assert.equal(result.status,'refined');assert.equal(result.answer,'Sample answer');assert.ok(result.ttftMs>=0);console.log('PASS: skip, timeout, refinement, streaming, timing (mock provider)');
