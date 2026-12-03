// Deterministic prompt-builder tests for the DeepSeek + GPT-4o spoken path (not live-model tests).
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const source=fs.readFileSync(__dirname+'/backend/server.js','utf8');
const start=source.indexOf('function recentUsedExamples('),end=source.indexOf('function providerInterviewInput(',start);
assert(start>=0&&end>start);
const ctx={};vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
const make=(q,prior=[],domain='pharma healthcare')=>({correctedQuestion:q,session:{profile:{candidateSummary:domain},turns:prior.map(question=>({question,answer:'UNTRUSTED OLD ANSWER'})),chunks:[]},retrieved:[{source:'resume',text:'Actual project'},{source:'jd',text:'Target skill'}]});
const run=(...args)=>ctx.deepseekSpokenInput(make(...args));
// latest question leads the prompt
assert(run('What about dashboards?',['DAG delay and subscription']).startsWith('LATEST INTERVIEWER QUESTION (answer this directly):\nWhat about dashboards?'));
// domain disambiguation
assert(run('Like in the former domain, GPOs?',['pharma revenue leakage']).includes('pharma domain, Group Purchasing Organizations (GPOs)'));
assert(run('Windows Group Policy GPOs?').includes('Windows Group Policy GPOs?'));
// follow-up antecedent kept, old answers are not trusted/passed as context
const ai=run('How will you implement it?',['How will agentic AI replace dashboards?']);
assert(ai.includes('How will agentic AI replace dashboards?'));
assert(ai.includes('RESUME PROJECT EVIDENCE:\n: Actual project'));
assert(ai.includes('TARGET JD CONTEXT (not past experience):\nTarget skill'));
// v14.9.31: closing instruction asks for plain English, never bullets
const p=run('What tools do you use?');
assert(p.includes('PLAIN ENGLISH ANSWER FORMAT')&&p.includes('No bullets, no dashes, no "Label:" prefixes'));
assert(!/operational bullets|point-to-point/.test(p));
assert(source.includes("(provider==='deepseek'||provider==='gpt4o')&&prepared.responseType==='spoken'"));
console.log('PASS: DeepSeek spoken context, domain disambiguation, evidence separation, plain-English closing instruction and provider scope');
