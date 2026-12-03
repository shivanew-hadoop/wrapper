// v14.9.31 plain-English answer format: deterministic prompt tests with a real resume + format checker tests.
// These do not call a live model. Replay the questions in staging and run check-answer-format.js on the real answers.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const {checkAnswerFormat}=require('./check-answer-format');
const src=fs.readFileSync(path.join(__dirname,'backend/server.js'),'utf8');
const cut=(a,b)=>{const s=src.indexOf(a),e=src.indexOf(b,s+a.length);assert(s>=0&&e>s,'slice '+a);return src.slice(s,e);};
const ctx={console,process};vm.createContext(ctx);
vm.runInContext(cut('function normalizeText(','function decodeUpload('),ctx);
vm.runInContext(cut('// CVFACTS_BEGIN','// CVFACTS_END'),ctx);
vm.runInContext(cut('function guessHeading(','function semanticChunks('),ctx);
vm.runInContext(cut('function semanticChunks(','\nfunction '),ctx);
vm.runInContext(cut('function cvFactsPromptBlock(','function interviewTopic('),ctx);
vm.runInContext(cut('const PLAIN_ENGLISH_SPOKEN_FORMAT','function providerInterviewInstructions('),ctx);
vm.runInContext(cut('function recentUsedExamples(','function providerInterviewInput('),ctx);

// ---- real resume (tests_data/cv_java_engineer.txt)
const resumeText=fs.readFileSync(path.join(__dirname,'tests_data/cv_java_engineer.txt'),'utf8');
ctx.RT=resumeText;
const chunks=vm.runInContext('semanticChunks(normalizeResumeHeadings(RT),"resume")',ctx);
const tools=ctx.cvListedToolLines(chunks);
for(const t of ['Splunk','Grafana','Prometheus','GitHub Copilot','Microsoft Copilot','Jenkins','Kafka'])assert(tools.includes(t),'CV-LISTED TOOLS missing '+t);
const measured=ctx.cvMeasuredResults(chunks);
assert(/10s~4\.5s/.test(measured)&&/Account Onboarding/.test(measured),'measured result with its project heading');
assert(ctx.cvListedToolLines([])===''&&ctx.cvMeasuredResults([])==='','empty CV is safe');

// ---- the Q1 prompt now carries the real tools and the real number
const prepared={correctedQuestion:'What specific tools do you use to measure and validate performance improvements?',
  session:{role:'Software Engineer',yearsExperience:3.5,profile:{candidateSummary:'Java Spring Boot engineer'},turns:[],chunks},
  retrieved:[{source:'resume',section:'EXPERIENCE',text:'Reduced end-to-end submission time ~50% (10s~4.5s)'},{source:'jd',text:'Systematics core banking'}]};
const prompt=ctx.deepseekSpokenInput(prepared);
assert(prompt.includes('Monitoring Tools: Splunk, Grafana, Prometheus'));
assert(prompt.includes('AI-Assisted Development: GitHub Copilot, Microsoft Copilot'));
assert(prompt.includes('CV MEASURED RESULTS')&&prompt.includes('(10s~4.5s)'));
assert(prompt.includes('PLAIN ENGLISH ANSWER FORMAT')&&!/operational bullets/.test(prompt));

// ---- every provider's spoken instructions carry the same plain-English block
const sys=vm.runInContext('PLAIN_ENGLISH_SPOKEN_FORMAT',ctx);
assert(sys.includes('NEVER write bullets')&&sys.includes('never reuse its words'));
assert(/DEEPSEEK_SPOKEN_RULES=`[\s\S]*\$\{PLAIN_ENGLISH_SPOKEN_FORMAT\}`/.test(src),'DeepSeek/GPT-4o rules include the block');
assert(src.includes("(responseType==='spoken'?PLAIN_ENGLISH_SPOKEN_FORMAT:'')"),'Cerebras / chat providers include the block');
assert(/strictModeInstructions\(responseType\)\}\$\{responseType==='spoken'\?PLAIN_ENGLISH_SPOKEN_FORMAT:''\}/.test(src),'OpenAI path includes the block');
assert(!/Use bullets for genuine lists or steps/.test(src)&&!/Put each separate step or idea on its own NEW LINE/.test(src)&&!/One short conversational paragraph, at most six sentences/.test(src),'old bullet/line wording removed');

// ---- format checker: approved samples pass, old Topper outputs fail
const good=JSON.parse(fs.readFileSync(path.join(__dirname,'tests_data/plain_english_approved_samples.json'),'utf8'));
const old=JSON.parse(fs.readFileSync(path.join(__dirname,'tests_data/topper_old_bullet_outputs.json'),'utf8'));
good.forEach((a,i)=>{const r=checkAnswerFormat(a,{resumeText});assert(r.ok,`approved sample ${i+1} should pass: ${r.problems}`);});
old.forEach((a,i)=>{const r=checkAnswerFormat(a,{resumeText});assert(!r.ok,`old Topper output ${i+1} should fail`);});
assert(!checkAnswerFormat('I use Dynatrace for traces.\n\nFor example, it helped.',{resumeText}).ok,'vendor not on CV is flagged');
assert(checkAnswerFormat('Yes. I use Splunk for logs.',{resumeText}).ok,'short factual answer is fine');
assert(!checkAnswerFormat('- I use Splunk\n- I use Grafana').ok,'bullets flagged');
assert(!checkAnswerFormat('**Tools:** Splunk').ok,'bold flagged');
console.log('PASS: plain-English format (real resume tools + results in prompt, all providers, checker accepts 5/5 approved samples and rejects 5/5 old outputs)');
