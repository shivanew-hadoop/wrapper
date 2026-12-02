const fs=require('fs'),vm=require('vm'),assert=require('assert');
const source=fs.readFileSync(__dirname+'/backend/server.js','utf8');
const ctx={interviewTopic:()=>'',chatQualityInstructions:()=> 'legacy',copilotInstructions:()=> 'code',legacyProviderInterviewInput:()=> 'Evidence\nDeliver a crisp, senior-engineer interview answer following DEEPSEEK ANSWER FORMAT: old bullets'};
vm.createContext(ctx);
const grab=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+a.length));
vm.runInContext(grab('const DEEPSEEK_SPOKEN_RULES=','// The prepared evidence'),ctx);
vm.runInContext(grab('function providerInterviewInput(','function legacyProviderInterviewInput('),ctx);
const questions=['What specific tools do you use to measure and validate performance improvements?','Are the performance tools industry standard or client specific, and how do you measure performance?','How did you measure the processing-time improvement after adding caching?','What AI tools or accelerators have you used in your development work?','How do AI tools improve effort and cost optimization?'];
for(const q of questions){const rules=ctx.providerInterviewInstructions('deepseek','spoken',q);assert(rules.includes('2–3 connected paragraphs'));assert(rules.includes('No headings, labels, bullets'));assert(rules.includes('Splunk'));assert(rules.includes('do not invent savings'));const input=ctx.providerInterviewInput('deepseek',{responseType:'spoken'});assert(input.includes('Evidence'));assert(!input.includes('old bullets'));assert(input.includes('FINAL PRESENTATION CONTRACT'));}
for(const provider of ['gpt4o','cerebras','openai'])assert(!ctx.providerInterviewInstructions(provider,'spoken','q').includes('DEEPSEEK SPOKEN PARAGRAPH FORMAT'));
assert(!ctx.providerInterviewInstructions('deepseek','code','q').includes('DEEPSEEK SPOKEN PARAGRAPH FORMAT'));
assert(ctx.providerInterviewInput('gpt4o',{responseType:'spoken'}).includes('old bullets'));
console.log('PASS: five question prompt contracts, DeepSeek-only routing and code isolation (no live API)');
