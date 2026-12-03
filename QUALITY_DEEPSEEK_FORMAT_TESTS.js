// Deterministic prompt/routing tests for the DeepSeek + GPT-4o spoken path (not live-model tests).
// v14.9.31: the answer format is plain English (2-3 short paragraphs), never bullets / labels / headings / bold.
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const source=fs.readFileSync(__dirname+'/backend/server.js','utf8');
const grab=(a,b)=>{const s=source.indexOf(a),e=source.indexOf(b,s+a.length);assert(s>=0&&e>s,'slice '+a);return source.slice(s,e);};
const ctx={};vm.createContext(ctx);
vm.runInContext(grab('function normalizeText(','function fallbackProfile('),ctx);
vm.runInContext(grab('function isInterviewLogisticsQuestion(','\nfunction '),ctx);
vm.runInContext(grab('function providerInterviewInstructions(','\nfunction '),ctx);
// interviewTopic / chatQualityInstructions / copilotInstructions are only needed for non-DeepSeek providers (checked in the plain-English suite)
const sys=ctx.providerInterviewInstructions('deepseek','spoken','How does ingestion flow?','');
assert(sys.includes('PLAIN ENGLISH ANSWER FORMAT')&&sys.includes('2 or 3 short paragraphs'));
for(const banned of ['bullets, dashes at the start of a line','"Label:" prefixes','headings, bold'])assert(sys.includes(banned),banned);
assert(!sys.includes('**Label:**')&&!sys.includes('operational points')&&!sys.includes('4–6 bullets'));
assert(sys.includes('"For example, in the onboarding application, ..."'));
assert(sys.includes('CV-LISTED TOOLS')&&sys.includes('CV MEASURED RESULTS')&&sys.includes('calculate it correctly'));
assert(sys.includes('Answer the LATEST complete interviewer request'));
assert(sys.includes('NEVER mention the CV')||sys.includes('never say client names are confidential')||sys.includes('mention the CV/JD'));
// GPT-4o shares the DeepSeek prompt exactly; Cerebras is not the DeepSeek block
assert.strictEqual(ctx.providerInterviewInstructions('gpt4o','spoken','q',''),ctx.providerInterviewInstructions('deepseek','spoken','q',''));
console.log('PASS: DeepSeek/GPT-4o plain-English format rules');
