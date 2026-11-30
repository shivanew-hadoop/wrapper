const fs=require('fs'),vm=require('vm'),assert=require('assert');
const s=fs.readFileSync(__dirname+'/backend/server.js','utf8');
const grab=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)+a.length));
const ctx=vm.createContext({process:{env:{}},strictModeInstructions:()=> 'EXISTING OUTPUT CONTRACT'});
vm.runInContext(grab('function useGeneralizedDeepseek(', 'function providerInterviewInstructions(')+grab('function generalizedDeepseekInput(', 'function providerInterviewInput('),ctx);
assert(ctx.useGeneralizedDeepseek('deepseek')); for(const p of ['gpt4o','cerebras','openai','terra','luna'])assert(!ctx.useGeneralizedDeepseek(p));
ctx.process.env.DEEPSEEK_GENERALIZED_PROMPT='0';assert(!ctx.useGeneralizedDeepseek('deepseek'));delete ctx.process.env.DEEPSEEK_GENERALIZED_PROMPT;
for(const [role,skill,q,answer,next] of [
 ['Backend Engineer','Java','Show the adapter interface','String getPartnerId();','What does get partner ready mean?'],
 ['Data Engineer','Python','Write a Python function','def transform(x): return x','Now remove duplicates'],
 ['Cloud Engineer','Terraform','Explain state locking','Use a remote backend','What if the lock is stale?'],
 ['QA Engineer','C#','Show a C# test','Console.WriteLine(result);','Write another test'],
 ['Frontend Engineer','React','Explain hooks','useEffect cleanup','How does it work?']]){
 const p={correctedQuestion:next,intentQuestion:next,responseType:'spoken',session:{role,yearsExperience:7,profile:{primarySkills:[skill]},turns:[{question:q,answer}]},retrieved:[{source:'resume',text:'Verified project'},{source:'jd',text:'Target requirement'}]};
 const input=ctx.generalizedDeepseekInput(p);for(const value of [next,q,answer,role,skill,'Verified project','Target requirement'])assert(input.includes(value),value);
 assert(input.includes('old answers may be wrong'));assert(!input.includes('Citi Data Engineering'));
}
const long=ctx.generalizedDeepseekInput({correctedQuestion:'Next?',responseType:'code',session:{turns:Array.from({length:20},(_,i)=>({question:'turn-'+i+' '+ 'q'.repeat(3000),answer:'a'.repeat(14000)}))}});assert(!long.includes('turn-15'));assert(long.includes('turn-19'));assert(long.length<8000);
assert(ctx.generalizedDeepseekInstructions('code').includes('EXISTING OUTPUT CONTRACT'));
console.log('PASS: generalized prompt construction, five domains, bounded context, provider isolation and rollback (not live answer quality)');
