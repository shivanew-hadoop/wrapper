const $ = id => document.getElementById(id);
const accountEmail=$('accountEmail'),accountCredits=$('accountCredits'),licenseStatus=$('licenseStatus'),portalBtn=$('portalBtn');
const resumeInput=$('resume'),jdInput=$('jd'),userInstructions=$('userInstructions'),years=$('years'),role=$('role'),answerProvider=$('answerProvider'),prepareBtn=$('prepareBtn');
const removeResume=$('removeResume'),removeJd=$('removeJd');
const progress=$('progress'),progressTitle=$('progressTitle'),progressText=$('progressText'),errorEl=$('error');
const MAX_FILE_BYTES=6*1024*1024;let currentAccount=null,previousSetup=null;

years.value=localStorage.getItem('yearsExperience')||'';role.value=localStorage.getItem('targetRole')||'';answerProvider.value='deepseek';
async function loadPreviousSetup(){
  const result=await window.electronAPI.getSetupDefaults?.().catch(()=>null);previousSetup=result?.defaults||null;if(!previousSetup)return;
  if(previousSetup.yearsExperience!==undefined&&previousSetup.yearsExperience!==null)years.value=String(previousSetup.yearsExperience);
  if(previousSetup.role!==undefined)role.value=String(previousSetup.role||'');
  answerProvider.value='deepseek';
  if(previousSetup.jdText)userInstructions.value=String(previousSetup.jdText);
  if(previousSetup.resume?.name){$('resumeMeta').textContent=`Previous resume ready · ${previousSetup.resume.name} · choose a file only to replace it`;removeResume.classList.remove('hidden');}
  if(previousSetup.jd?.name){$('jdMeta').textContent=`Previous JD ready · ${previousSetup.jd.name} · choose a file only to replace it`;removeJd.classList.remove('hidden');}
}
const previousReady=loadPreviousSetup();
previousReady.then(()=>scheduleWarm());
function publicMessage(value){return String(value||'').replace(/(?:DEEPSEEK|OPENAI|CEREBRAS|DEEPGRAM)_API_KEY/gi,'service configuration').replace(/deepseek|openai|cerebras|gpt[-\w.]+/gi,'LLM').replace(/deepgram/gi,'speech recognition');}
const minutes=seconds=>`${Math.floor(Math.max(0,Number(seconds)||0)/60)} min`;
function showError(message){if(message)console.error('[Setup]',message);errorEl.textContent=publicMessage(message);errorEl.classList.toggle('hidden',!message);if(message){errorEl.scrollIntoView({behavior:'smooth',block:'start'});}}
function showAccount(account){currentAccount=account||null;accountEmail.textContent=account?.email||'Not connected';accountCredits.textContent=account?minutes(account.remainingSeconds):'--';licenseStatus.className=`status ${account?'ok':'err'}`;licenseStatus.textContent=account?'Account connected securely through the Topper portal.':'Launch Topper from the customer portal to connect this device.';prepareBtn.disabled=!account;if(account)scheduleWarm();portalBtn.classList.toggle('hidden',!!account)}
async function loadAccount(){const result=await window.electronAPI.getDesktopAccount().catch(err=>({success:false,error:err.message}));if(result?.success)showAccount(result.account);else{showAccount(null);if(result?.error)licenseStatus.textContent=result.error}}
window.electronAPI.onDesktopAccountUpdated(showAccount);window.electronAPI.onDesktopAccountError(message=>{showAccount(null);licenseStatus.textContent=message});
portalBtn.onclick=()=>window.electronAPI.openCustomerPortal();loadAccount();

function fileMeta(input,target,removeButton,emptyText){const f=input.files?.[0];if(f){target.textContent=`${f.name} · ${(f.size/1024).toFixed(0)} KB`;removeButton.classList.remove('hidden');}else if(!removeButton.dataset.saved){target.textContent=emptyText;removeButton.classList.add('hidden');}}
resumeInput.addEventListener('change',()=>{fileMeta(resumeInput,$('resumeMeta'),removeResume,'Required · max 6 MB');warmDocument('resume');scheduleWarm();});
jdInput.addEventListener('change',()=>{fileMeta(jdInput,$('jdMeta'),removeJd,'Optional · upload a JD file.');warmDocument('jd');scheduleWarm();});
async function removeFile(kind){
  const isResume=kind==='resume',input=isResume?resumeInput:jdInput,meta=$(isResume?'resumeMeta':'jdMeta'),button=isResume?removeResume:removeJd;
  input.value='';
  delete warming[kind];
  invalidateWarm();
  if(previousSetup)previousSetup[kind]=null;
  meta.textContent=isResume?'Required · max 6 MB':'Optional · upload a JD file.';
  button.classList.add('hidden');
  await window.electronAPI.clearSetupDefaultField?.(kind).catch(()=>null);
  showError('');scheduleWarm();
}
removeResume.onclick=()=>removeFile('resume');
removeJd.onclick=()=>removeFile('jd');
async function fileToPayload(file){if(!file)return null;if(file.size>MAX_FILE_BYTES)throw new Error(`${file.name} is larger than 6 MB.`);const bytes=new Uint8Array(await file.arrayBuffer());let binary='';const block=0x8000;for(let i=0;i<bytes.length;i+=block)binary+=String.fromCharCode(...bytes.subarray(i,i+block));return{name:file.name,type:file.type||'application/octet-stream',base64:btoa(binary)}}

const warming={};
function warmDocument(kind){
  const file=(kind==='resume'?resumeInput:jdInput).files?.[0];
  if(!file||!currentAccount)return;
  const email=currentAccount.email;
  const promise=fileToPayload(file).then(async payload=>{const result=await window.electronAPI.preprocessDocument({licenseEmail:email,file:payload});if(!result.success)throw new Error(result.error);return payload;});
  warming[kind]={file,promise};
  promise.catch(err=>{console.error('[Setup] Document warmup',err);if(warming[kind]?.promise===promise)delete warming[kind];});
}
function preparedPayload(kind,file){if(!file)return Promise.resolve(null);const entry=warming[kind];return entry&&entry.file===file?entry.promise.catch(()=>fileToPayload(file)):fileToPayload(file);}
let warmTimer, warmVersion=0;
function invalidateWarm(){clearTimeout(warmTimer);warmVersion++;}
function scheduleWarm(){invalidateWarm();const version=warmVersion;warmTimer=setTimeout(()=>warmContext(version),350);}
async function contextPayload(){
  await previousReady;
  const [resume,jd]=await Promise.all([preparedPayload('resume',resumeInput.files?.[0]),preparedPayload('jd',jdInput.files?.[0])]);
  return {licenseEmail:currentAccount?.email,resume:resume||previousSetup?.resume||null,jd:jd||previousSetup?.jd||null,jdText:userInstructions.value.trim(),userInstructions:previousSetup?.userInstructions||'',yearsExperience:null,role:'',answerProvider:'deepseek'};
}
async function warmContext(version){
  try{const payload=await contextPayload();if(version!==warmVersion||!payload.licenseEmail||!payload.resume||payload.jdText)return;
    const result=await window.electronAPI.prepareContext({...payload,warmOnly:true});
    if(!result.success)throw new Error(result.error);
    if(version!==warmVersion)return;
    years.value=result.profile?.yearsExperience??'';role.value=result.profile?.targetRole||'';
  }catch(err){console.error('[Setup] Context warmup',err);}
}
userInstructions.addEventListener('input',invalidateWarm);
prepareBtn.onclick=async()=>{await previousReady;invalidateWarm();showError('');const resumeFile=resumeInput.files?.[0],jdFile=jdInput.files?.[0],instructions=userInstructions.value.trim();
  if(!currentAccount)return showError('Launch Topper from the customer portal first.');
  if(!resumeFile&&!previousSetup?.resume)return showError('Upload your resume. Common formats including PDF, DOC, DOCX, RTF and text-based files are supported.');
  prepareBtn.disabled=true;progress.classList.remove('hidden');progressTitle.textContent='Preparing context…';progressText.textContent='Reading resume and optional job description…';
  try{
    const payload=await contextPayload();
    progressText.textContent='Parsing, auto-detecting experience/role, summarizing and creating vectors…';
    const result=await window.electronAPI.prepareContext(payload);
    if(!result.success)throw new Error(result.error||'Context preparation failed.');
    const inferredYears=result.profile?.yearsExperience;
    const inferredRole=String(result.profile?.targetRole||'');
    years.value=inferredYears!=null&&Number.isFinite(Number(inferredYears))?String(inferredYears):'';
    role.value=inferredRole;
    if(years.value)localStorage.setItem('yearsExperience',years.value);else localStorage.removeItem('yearsExperience');
    if(role.value)localStorage.setItem('targetRole',role.value);else localStorage.removeItem('targetRole');
    localStorage.setItem('answerProvider',answerProvider.value);
    progressTitle.textContent='Context ready';
    const inferred=[years.value?`${years.value} years`:'',role.value].filter(Boolean).join(' · ');
    progressText.textContent=`${result.chunkCount||0} searchable chunks prepared${inferred?` · ${inferred}`:''}. Opening live overlay…`;
    await new Promise(r=>setTimeout(r,250));
    const opened=await window.electronAPI.openOverlayAfterSetup();
    if(!opened?.success)throw new Error(opened?.error||'Account validation failed before opening the listening screen.');
  } catch(err){progress.classList.add('hidden');showError(err.message||'Context preparation failed.');prepareBtn.disabled=!currentAccount;}
};
