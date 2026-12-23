const $ = id => document.getElementById(id);
const appEl = $('app');
const privateCursor = $('privateCursor');
let privateCursorHotspot={x:0,y:0};

window.electronAPI.onPrivateCursorVisual(data => {
  if (!privateCursor||!data?.dataUrl) return;
  privateCursor.style.width=`${Number(data.width)||24}px`;
  privateCursor.style.height=`${Number(data.height)||32}px`;
  privateCursor.style.backgroundImage=`url("${data.dataUrl}")`;
  privateCursorHotspot={x:Number(data.hotspotX)||0,y:Number(data.hotspotY)||0};
});

// Main-process screen-coordinate polling continues across draggable header and
// native frame areas where Chromium mousemove events are intentionally absent.
window.electronAPI.onPrivateCursorPosition(data => {
  if (!privateCursor || !data?.visible) { privateCursor?.classList.remove('visible');return; }
  privateCursor.style.transform=`translate3d(${(Number(data.x)||0)-privateCursorHotspot.x}px,${(Number(data.y)||0)-privateCursorHotspot.y}px,0)`;
  privateCursor.classList.add('visible');
});
document.addEventListener('mousedown', () => privateCursor?.classList.add('pressed'), true);
document.addEventListener('mouseup', () => privateCursor?.classList.remove('pressed'), true);
// Disable browser/native title popups throughout the overlay.
document.querySelectorAll('[title]').forEach(element => element.removeAttribute('title'));
const joinPanel = $('joinPanel');
const livePanel = $('livePanel');
const joinBtn = $('joinBtn');
const backBtn = $('backBtn');
const leaveBtn = $('leaveBtn');
const closeBtn = $('closeBtn');
const collapseBtn = $('collapseBtn');
const statusEl = $('status');
const transcriptEl = $('transcript');
const answerEl = $('answer');
const modelLabel = $('modelLabel');
const fontDown = $('fontDown');
const fontUp = $('fontUp');
const fontSizeLabel = $('fontSizeLabel');
const captureWindowBtn = $('captureWindowBtn');
const reanswerBtn = $('reanswerBtn');
const autoSendBtn = $('autoSendBtn');
const sendBtn = $('sendBtn');
const manualPrompt = $('manualPrompt');
const sendFeedback = $('sendFeedback');
const transcriptPane = $('transcriptPane');
const transcriptResize = $('transcriptResize');
const creditTimer = $('creditTimer');
let creditSeconds = null;
let creditTick = null;
const creditWarnings = new Set();
function renderCredits() { const s=interviewStartedAt?Math.max(0,Math.floor((Date.now()-interviewStartedAt)/1000)):0;creditTimer.textContent=`Duration: ${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; }
function updateCredits(data) { if(!Number.isFinite(data?.remainingSeconds))return;creditSeconds=Math.max(0,data.remainingSeconds);renderCredits();clearInterval(creditTick);creditTick=setInterval(()=>{creditSeconds=Math.max(0,creditSeconds-1);renderCredits();},1000);for(const m of [30,10,5,1])if(creditSeconds<=m*60&&!creditWarnings.has(m)){creditWarnings.add(m);feedback(`${m} minute${m===1?'':'s'} of credits remaining.`,true);}if(data.status==='exhausted'){clearInterval(creditTick);feedback('Credits exhausted. Listening has stopped.',true);leaveBtn.classList.add('hidden');joinBtn.disabled=false;showJoin();} }

let finalLines = []; // { text, sent } — one finalized speech segment per visible line
let interimText = '';
let utteranceParts = [];
let llmTimer = null;
let feedbackTimer = null;
let llmRequestId = 0;
let activeStreamRequestId = null;
let streamHasText = false;
let streamedAnswerText = '';
let pendingRenderDelta = '';
let renderFramePending = false;
let lastSubmittedPrompt = null; // {text,inputSource} for explicit Re-answer
let selectedAnswerProvider = '';

function escapeAnswerHtml(value) {
  return String(value || '').replace(/[&<>]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[ch]));
}

function cleanAnswerForHistory(text) {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^\s*```[^\r\n`]*\s*$/gm, '')
    .replace(/^\s*```\s*$/gm, '')
    .replace(/⟦(?:Resume|JD)\s*·\s*[^⟧]+⟧/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function inlineAnswerMarkup(value) {
  return escapeAnswerHtml(value).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

function richAnswerHtml(text) {
  const clean = String(text || '')
    .replace(/⟦(?:Resume|JD)\s*·\s*[^⟧]+⟧/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  const lines = clean.split('\n');
  const out = [];
  let code = [];
  let inCode = false;
  const flushCode = () => {
    if (!code.length) return;
    out.push(`<pre class="answerCodeEditor"><code>${escapeAnswerHtml(code.join('\n').replace(/^\n+|\n+$/g,''))}</code></pre>`);
    code = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```[a-z0-9_+#.-]*\s*$/i.test(trimmed)) {
      if (inCode) { flushCode(); inCode = false; }
      else { flushCode(); inCode = true; out.push('<div class="answerCodeLabel">Code:</div>'); }
      continue;
    }
    if (/^(Complete code|Code snippet):\s*$/i.test(trimmed)) {
      flushCode();
      inCode = true;
      out.push(`<div class="answerCodeLabel">${inlineAnswerMarkup(trimmed)}</div>`);
      continue;
    }
    if (inCode && /^(Sample input|Sample output|Complexity|Time complexity|Space complexity|Explanation|How it works):/i.test(trimmed)) {
      flushCode();
      inCode = false;
    }
    if (inCode) { code.push(line); continue; }
    if (!trimmed) { out.push('<div class="answerParagraphGap"></div>'); continue; }
    if (/^[-•]\s+/.test(trimmed)) out.push(`<div class="answerBullet">${inlineAnswerMarkup(trimmed.replace(/^[-•]\s+/,''))}</div>`);
    else out.push(`<div class="answerLine">${inlineAnswerMarkup(line)}</div>`);
  }
  flushCode();
  return out.join('');
}

// Labels are presentation-only: no mutation to stored answers or prompts.
function renderRichAnswer(target, text) {
  if (!target) return;
  const labeled=target.dataset?.qaLabels==='true';
  const displayText=labeled?String(text||'').replace(/^\s*(?:A|Answer):[ \t]*/i,''):text;
  let html=richAnswerHtml(displayText);
  if(labeled&&String(displayText||'').trim()){
    html=html.startsWith('<div class="answerLine">')?html.replace('<div class="answerLine">','<div class="answerLine">A: '):'<div class="answerLine">A:</div>'+html;
  }
  target.innerHTML=html;
}
function showTurnQuestion(turn, corrected) {
  if(!turn?.questionElement)return;
  if(corrected){turn.question=String(corrected).trim();turn.awaitingQuestion=false;}
  turn.questionElement.hidden=!!turn.awaitingQuestion;
  turn.questionElement.textContent=turn.awaitingQuestion?'':(turn.qaLabels&&turn.question?`Q: ${turn.question}`:turn.question);
}

function flushPendingAnswerDelta() {
  renderFramePending = false;
  if (!pendingRenderDelta) return;
  streamedAnswerText += pendingRenderDelta;
  pendingRenderDelta = '';
  if (!activeAnswerTurn) {
    renderRichAnswer(answerEl, streamedAnswerText);
    return;
  }
  activeAnswerTurn.answer = cleanAnswerForHistory(streamedAnswerText);
  renderRichAnswer(activeAnswerTurn.responseElement, streamedAnswerText);
  ensureCurrentTurnReadingSlot(activeAnswerTurn);
}

function queuePlainAnswerDelta(delta) {
  const clean = String(delta || '');
  if (!clean) return;
  pendingRenderDelta += clean;
  // Formatting is local renderer work only. Provider/network streaming is unchanged;
  // token events are still coalesced to the next animation frame.
  if (!renderFramePending) {
    renderFramePending = true;
    requestAnimationFrame(flushPendingAnswerDelta);
  }
}
let manualPromptContainsCapture = false;
let manualPromptTaskType = 'other';
let capturedScreenCount = 0;
let manualSendTimer = null;
let manualSendStartedAt = 0;
const MANUAL_SEND_QUIET_MS = 60;
const MANUAL_SEND_MAX_WAIT_MS = 140;
const MANUAL_COMMIT_DEDUPE_MS = 6500;
let manualCommitGuard = { text:'', at:0 };

let interviewStartedAt = null;
let sessionTurns = []; // completed/in-progress Q&A retained only in renderer memory until Stop/End Session
let activeAnswerTurn = null;

function formatTurnTime(ms) {
  const d = new Date(Number(ms) || Date.now());
  return d.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit', second:'2-digit' });
}

function clearCurrentTurnReadingSlot(turn = activeAnswerTurn) {
  if (!turn?.element) return;
  turn.element.classList.remove('currentReadingTurn');
  turn.element.style.minHeight = '';
}

function ensureCurrentTurnReadingSlot(turn) {
  if (!turn?.element || !turn.element.isConnected) return;
  // Keep the newest turn at least one answer-viewport tall. This gives a short
  // answer a stable reading position at the top without adding a scrollable tail
  // after the response. When the next question starts, this reservation is removed
  // from the previous turn so chronological history remains compact.
  turn.element.classList.add('currentReadingTurn');
  turn.element.style.minHeight = `${Math.max(1, answerEl.clientHeight)}px`;
}

function scrollTurnToTop(turn) {
  if (!turn?.element) return;
  ensureCurrentTurnReadingSlot(turn);

  // History stays chronological. Only the viewport is positioned at the newest
  // turn. No token/delta handler changes scrollTop after this initial positioning.
  const answerRect = answerEl.getBoundingClientRect();
  const turnRect = turn.element.getBoundingClientRect();
  const top = Math.max(0, answerEl.scrollTop + turnRect.top - answerRect.top);
  answerEl.scrollTop = top;
  requestAnimationFrame(() => {
    ensureCurrentTurnReadingSlot(turn);
    const settledAnswerRect = answerEl.getBoundingClientRect();
    const settledTurnRect = turn.element.getBoundingClientRect();
    answerEl.scrollTop = Math.max(0, answerEl.scrollTop + settledTurnRect.top - settledAnswerRect.top);
  });
}

function buildTurnElement(turn) {
  const wrap = document.createElement('section');
  wrap.className = 'qaTurn';
  wrap.dataset.turnId = turn.id;

  const meta = document.createElement('div');
  meta.className = 'qaMeta';
  meta.textContent = formatTurnTime(turn.askedAt);

  const question = document.createElement('div');
  question.className = 'qaQuestion';
  turn.questionElement=question;
  showTurnQuestion(turn);
  const response = document.createElement('div');
  response.className = 'qaResponse';
  if(turn.qaLabels)response.dataset.qaLabels='true';
  response.textContent = '';

  const separator = document.createElement('div');
  separator.className = 'qaSeparator';
  separator.textContent = '· · · · · · · · · · · ·';

  wrap.append(meta, question, response, separator);
  turn.questionElement = question;
  turn.element = wrap;
  turn.responseElement = response;
  return wrap;
}

function startOrRefreshAnswerTurn({ requestId, question, auto=false, reuseAuto=false, inputSource='' }) {
  const qaLabels=selectedAnswerProvider==='deepseek';
  const awaitingQuestion=qaLabels&&!/screen-capture/i.test(inputSource);
  const cleanQuestion = String(question || '').trim();
  if (reuseAuto && activeAnswerTurn) {
    activeAnswerTurn.requestId = requestId;
    activeAnswerTurn.question = cleanQuestion;
    activeAnswerTurn.awaitingQuestion=awaitingQuestion;
    activeAnswerTurn.qaLabels=qaLabels;
    showTurnQuestion(activeAnswerTurn);
    activeAnswerTurn.answeredAt = null;
    activeAnswerTurn.auto = !!auto;
    if (reuseAuto) {
      activeAnswerTurn.answer = '';
      activeAnswerTurn.responseElement.textContent = '';
    }
    // Auto-send continuation replaces only the same still-forming logical question.
    scrollTurnToTop(activeAnswerTurn);
    return activeAnswerTurn;
  }
  const turn = {
    id:`turn-${Date.now()}-${sessionTurns.length+1}`,
    requestId,
    question:cleanQuestion,
    qaLabels,awaitingQuestion,
    answer:'',
    askedAt:Date.now(),
    answeredAt:null,
    auto:!!auto,
    element:null,
    responseElement:null
  };
  const previousTurn = activeAnswerTurn;
  sessionTurns.push(turn);
  activeAnswerTurn = turn;
  if (answerEl.querySelector('.answerPlaceholder')) answerEl.textContent = '';
  // Preserve normal chronological history: oldest answer stays at the top and the
  // newest answer is appended at the bottom. The viewport alone is moved to the new
  // turn so the user can read its first line immediately.
  clearCurrentTurnReadingSlot(previousTurn);
  answerEl.appendChild(buildTurnElement(turn));
  scrollTurnToTop(turn);
  return turn;
}

function cleanVisibleAnswer(text) {
  return cleanAnswerForHistory(text);
}

function renderAnswerWithSourceTags(target, text) {
  renderRichAnswer(target, text);
}

function renderPlainAnswer(text) {
  streamedAnswerText = String(text || '');
  if (!activeAnswerTurn) {
    renderRichAnswer(answerEl, streamedAnswerText);
    return;
  }
  activeAnswerTurn.answer = cleanAnswerForHistory(streamedAnswerText);
  renderRichAnswer(activeAnswerTurn.responseElement, streamedAnswerText);
}

function appendPlainAnswerDelta(delta) {
  queuePlainAnswerDelta(delta);
}

function serializableSessionTurns() {
  return sessionTurns
    .filter(turn => String(turn.question || '').trim() && String(turn.answer || '').trim())
    .map(turn => ({
      question:String(turn.question || '').trim(),
      answer:String(turn.answer || '').trim(),
      askedAt:Number(turn.askedAt) || Date.now(),
      answeredAt:Number(turn.answeredAt) || Number(turn.askedAt) || Date.now()
    }));
}

async function saveCompletedInterviewSession() {
  const turns = serializableSessionTurns();
  if (!turns.length || !interviewStartedAt) return { success:true, skipped:true };
  return window.electronAPI.saveInterviewTranscript({
    startedAt:interviewStartedAt,
    endedAt:Date.now(),
    turns
  }).catch(() => ({ success:false }));
}

if (!localStorage.getItem('autoSendDefaultV143')) {
  localStorage.setItem('autoSend', 'false');
  localStorage.setItem('autoSendDefaultV143', '1');
}
let autoSend = localStorage.getItem('autoSend') === 'true';
let lastTranscriptAt = 0;
let lastFinalAt = 0;
// Fast auto-submit: start quickly after a short pause, but keep a continuation window so
// resumed speech is folded into the SAME logical question and regenerates one answer.
const AUTO_SEND_QUIET_MS = 450;
const AUTO_MERGE_WINDOW_MS = 8000;
let lastAutoSentText = '';
let lastAutoSentAt = 0;
let lastSendWasAuto = false;
let activeAutoLineIndex = -1;
let autoFinalizeTimer = null;
const MAX_LINES = 120;
const MIN_FONT = 10, MAX_FONT = 34, DEFAULT_FONT = 16;
let transcriptFont = Number(localStorage.getItem('transcriptFontPx') || DEFAULT_FONT);

function effectiveEmail() { return (localStorage.getItem('licenseEmail') || '').trim().toLowerCase(); }
function applyFontSize() {
  transcriptFont = Math.max(MIN_FONT, Math.min(MAX_FONT, transcriptFont));
  document.documentElement.style.setProperty('--transcript-font', `${transcriptFont}px`);
  fontSizeLabel.textContent = String(transcriptFont);
  localStorage.setItem('transcriptFontPx', String(transcriptFont));
}
fontDown.onclick = () => { transcriptFont -= 2; applyFontSize(); };
fontUp.onclick = () => { transcriptFont += 2; applyFontSize(); };
applyFontSize();

function showJoin() {
  clearInterval(creditTick);
  joinPanel.classList.remove('hidden');
  livePanel.classList.add('hidden');
  leaveBtn.classList.add('hidden');
}
function showLive(msg) {
  joinPanel.classList.add('hidden');
  livePanel.classList.remove('hidden');
  leaveBtn.classList.remove('hidden');
  statusEl.textContent = msg;
}
function publicMessage(value){const s=String(value||'');if(/deepgram.*connected/i.test(s))return 'Listening · captions active';return s.replace(/(?:DEEPSEEK|OPENAI|CEREBRAS|DEEPGRAM)_API_KEY/gi,'service configuration').replace(/deepgram/gi,'speech recognition').replace(/deepseek|openai|cerebras|gpt[-\w.]+/gi,'LLM');}
function feedback(message, isError=false) {
  if(isError)console.error('[Overlay]',message);
  clearTimeout(feedbackTimer);
  sendFeedback.textContent = publicMessage(message);
  sendFeedback.classList.toggle('errorText', !!isError);
  if (message) feedbackTimer = setTimeout(() => { sendFeedback.textContent=''; sendFeedback.classList.remove('errorText'); }, 2600);
}

async function initializeSession() {
  const session = await window.electronAPI.getSessionInfo().catch(() => null);
  if (!session?.licenseEmail || !session?.contextPrepared) {
    // Overlay is only reachable after setup validation; if state is missing, close back to setup path.
    statusEl.textContent = 'Interview setup is required.';
    await window.electronAPI.stopAndReturnSetup?.();
    return;
  }
  localStorage.setItem('licenseEmail', session.licenseEmail);
  selectedAnswerProvider=String(session.contextMeta?.answerProvider||'');
  showJoin();
}
initializeSession();

backBtn.onclick = async () => {
  backBtn.disabled = true;
  joinBtn.disabled = true;
  await window.electronAPI.stopAndReturnSetup();
};

joinBtn.onclick = async () => {
  joinBtn.disabled = true;
  showLive('Validating license and connecting speech recognition...');
  const res = await window.electronAPI.startListening({ licenseEmail: effectiveEmail() });
  if (res.success) {
    interviewStartedAt = Date.now();
    sessionTurns = [];
    activeAnswerTurn = null;
    streamedAnswerText = '';
    answerEl.innerHTML = '<div class="answerPlaceholder">Waiting for a complete question...</div>';
  }
  if (!res.success) {
    joinBtn.disabled = false;
    statusEl.textContent = publicMessage(res.error || 'Failed to start');
    feedback(res.error || 'License validation/start failed.', true);
    if (res.licenseRequired) {
      await window.electronAPI.stopAndReturnSetup();
    } else {
      showJoin();
    }
  }
};

leaveBtn.onclick = async () => {
  markPendingTranscriptSent();

  if (activeStreamRequestId) window.electronAPI.cancelLLMStream(activeStreamRequestId);
  activeStreamRequestId = null;
  clearTimeout(llmTimer);
  await saveCompletedInterviewSession();
  await window.electronAPI.stopAndReturnSetup();
};
closeBtn.onclick = async () => {
  if (activeStreamRequestId) window.electronAPI.cancelLLMStream(activeStreamRequestId);
  activeStreamRequestId = null;
  clearTimeout(llmTimer);
  await saveCompletedInterviewSession();
  await window.electronAPI.closeOverlay();
};

let collapsed = localStorage.getItem('overlayCollapsed') === 'true';
async function applyCollapsed() {
  appEl.classList.toggle('collapsed', collapsed);
  collapseBtn.textContent = collapsed ? '+' : '−';
  localStorage.setItem('overlayCollapsed', String(collapsed));
  await window.electronAPI.setOverlayCollapsed(collapsed);
}
collapseBtn.onclick = async () => { collapsed = !collapsed; await applyCollapsed(); };
setTimeout(applyCollapsed, 150);

let transcriptFollow=true;
transcriptEl.addEventListener('scroll',()=>{transcriptFollow=transcriptEl.scrollHeight-transcriptEl.clientHeight-transcriptEl.scrollTop<24;});
function renderTranscript({ followLatest = true } = {}) {
  const oldTop=transcriptEl.scrollTop; const shouldFollow=followLatest&&transcriptFollow;
  transcriptEl.innerHTML = '';
  if (!finalLines.length && !interimText) {
    const empty = document.createElement('div');
    empty.className = 'transcriptEmpty';
    empty.textContent = 'Waiting for system audio...';
    transcriptEl.appendChild(empty);
    return;
  }

  // Keep transcript history in natural reading order. Sent questions stay above and
  // the current speech-to-text question is always the last row, so followLatest can
  // keep the newest printed words visible without overlapping the controls.
  finalLines.filter(item => item.sent).forEach(item => {
    const line = document.createElement('div');
    line.className = 'transcriptQuestion sentQuestion';
    line.textContent = item.text;
    transcriptEl.appendChild(line);
  });

  const pendingItems = finalLines.filter(item => !item.sent);
  const pendingBase = pendingItems.map(item => item.text).join(' ').replace(/\s+/g, ' ').trim();
  const pendingText = mergeTranscriptText(pendingBase,interimText);
  if (pendingText) {
    const pending = document.createElement('div');
    pending.className = `transcriptQuestion pendingQuestion${interimText ? ' interimQuestion' : ''}`;
    pending.textContent = pendingText;
    transcriptEl.appendChild(pending);
  }
  if (shouldFollow) requestAnimationFrame(() => { if(transcriptFollow)transcriptEl.scrollTop = transcriptEl.scrollHeight; });
  else transcriptEl.scrollTop=oldTop;
}
function markPendingTranscriptSent() {
  // Promote the visible interim tail into transcript history before clearing it.
  // This keeps the exact words sent by Send/Ctrl+Enter visible and prevents the
  // final line from remaining behind as a new unsent fragment.
  if (interimText) {
    const pendingIndex=finalLines.findIndex(item=>!item.sent);
    if (pendingIndex>=0) finalLines[pendingIndex].text=mergeTranscriptText(finalLines[pendingIndex].text,interimText);
    else finalLines.push({text:interimText,sent:false});
    interimText='';
  }
  finalLines.forEach(item => { if (!item.sent) item.sent = true; });
  renderTranscript();
}

function getCompleteUnsentTranscript() {
  // finalLines is the UI/source-of-truth for everything Deepgram has finalized since
  // the last send. Include the current interim tail so Send/Ctrl+Enter cannot lose
  // words that are already visible in Live Questions but not yet speech_final.
  const finalized = finalLines.filter(item => !item.sent).map(item => item.text).join(' ');
  const visible = mergeTranscriptText(finalized,interimText);
  if (visible) return visible;
  // Fallback for an edge case where a finalized chunk reached the utterance buffer
  // before the transcript row was painted.
  return utteranceParts.join(' ').replace(/\s+/g, ' ').trim();
}

function comparableWords(text) {
  return String(text||'').trim().split(/\s+/).filter(Boolean).map(word=>word.toLowerCase().replace(/^[^a-z0-9+#]+|[^a-z0-9+#]+$/gi,'')).filter(Boolean);
}

function mergeTranscriptText(base,tail) {
  const left=String(base||'').replace(/\s+/g,' ').trim();
  const right=String(tail||'').replace(/\s+/g,' ').trim();
  if(!left)return right;
  if(!right)return left;
  const leftOriginal=left.split(/\s+/),rightOriginal=right.split(/\s+/);
  const leftWords=comparableWords(left),rightWords=comparableWords(right);
  const maximum=Math.min(80,leftWords.length,rightWords.length);
  for(let count=maximum;count>=2;count--){
    if(leftWords.slice(-count).join(' ')===rightWords.slice(0,count).join(' ')){
      return [...leftOriginal,...rightOriginal.slice(count)].join(' ').trim();
    }
  }
  return `${left} ${right}`.trim();
}

function stripCommittedOverlap(incoming) {
  const raw=String(incoming||'').trim();
  if (!raw||!manualCommitGuard.text||Date.now()-manualCommitGuard.at>MANUAL_COMMIT_DEDUPE_MS) return raw;
  const committed=comparableWords(manualCommitGuard.text);
  const incomingOriginal=raw.split(/\s+/).filter(Boolean);
  const incomingComparable=comparableWords(raw);
  if (!committed.length||!incomingComparable.length) return raw;

  // Deepgram can emit a late final containing the same cumulative words that
  // were already visible and manually committed. Remove the longest exact
  // suffix/prefix overlap; keep only genuinely new words spoken after Enter.
  const maximum=Math.min(80,committed.length,incomingComparable.length);
  for(let count=maximum;count>=2;count--){
    const committedTail=committed.slice(-count).join(' ');
    const incomingHead=incomingComparable.slice(0,count).join(' ');
    if(committedTail===incomingHead)return incomingOriginal.slice(count).join(' ').trim();
  }
  // A short late interim can be fully contained at the committed tail.
  if(incomingComparable.length>=2&&committed.slice(-incomingComparable.length).join(' ')===incomingComparable.join(' '))return '';
  return raw;
}

// Growing Live Questions grows the whole overlay by the same amount, preserving LLM answer room.
let transcriptHeight = Number(localStorage.getItem('transcriptPaneHeight') || 104);
function applyTranscriptHeight() {
  transcriptHeight = Math.max(88, Math.min(320, transcriptHeight));
  document.documentElement.style.setProperty('--transcript-pane-height', `${transcriptHeight}px`);
  localStorage.setItem('transcriptPaneHeight', String(transcriptHeight));
}
applyTranscriptHeight();
let resizingTranscript = false;
let transcriptPointerY = 0;
let transcriptResizePending = false;
transcriptResize.addEventListener('pointerdown', e => {
  resizingTranscript = true;
  transcriptPointerY = e.clientY;
  transcriptResize.setPointerCapture(e.pointerId);
  e.preventDefault();
});
transcriptResize.addEventListener('pointermove', async e => {
  if (!resizingTranscript || transcriptResizePending) return;
  const delta = Math.trunc(e.clientY - transcriptPointerY);
  if (!delta) return;
  const target = Math.max(88, Math.min(320, transcriptHeight + delta));
  const requested = target - transcriptHeight;
  if (!requested) return;
  transcriptPointerY = e.clientY;
  transcriptResizePending = true;
  try {
    const applied = await window.electronAPI.resizeOverlayForTranscript(requested);
    transcriptHeight += Number(applied) || 0;
    applyTranscriptHeight();
  } finally { transcriptResizePending = false; }
});
transcriptResize.addEventListener('pointerup', e => {
  resizingTranscript = false;
  try { transcriptResize.releasePointerCapture(e.pointerId); } catch (_) {}
});

function isLikelyContinuation(fragment) {
  const q = String(fragment || '').trim().toLowerCase();
  return /^(and|also|but|or|then|so|because|which|where|when|with|without|using|for|from|in|on|to|if|while|plus|along with)\b/.test(q);
}

function hasVisibleActiveAnswer() {
  return !!(streamHasText || pendingRenderDelta || String(activeAnswerTurn?.answer || '').trim() || String(streamedAnswerText || '').trim());
}

function sendUtteranceToLLM({ auto = false, replacementText = '', typedText = '', inputSource = '', regenerate = false } = {}) {
  clearTimeout(llmTimer);
  clearTimeout(manualSendTimer);
  manualSendTimer=null;
  manualSendStartedAt=0;
  const spoken = (replacementText || getCompleteUnsentTranscript()).replace(/\s+/g, ' ').trim();
  // Preserve line breaks and code indentation from typed/captured prompts.
  const typed = String(typedText || '').replace(/\r/g,'').trim();
  const text = typed || spoken;
  const source=inputSource||(typed?(manualPromptContainsCapture?`screen-capture-${manualPromptTaskType}`:'typed'):'system-audio');

  if (!text || text.length < 2) {
    feedback('Nothing to send.', true);
    return false;
  }

  if (!typed&&!auto) manualCommitGuard={text,at:Date.now()};
  // Auto-send continuations regenerate the same logical question. Reuse the existing
  // visible turn instead of leaving a stale partial answer in history.
  const reuseAutoTurn = !!(auto && lastSendWasAuto && activeAnswerTurn?.auto && activeAutoLineIndex >= 0 && !hasVisibleActiveAnswer());

  // A manually submitted prompt is authoritative for this turn. When it contains staged
  // screen captures, sendManualOrPending first appends the current unsent spoken question.
  // Once submitted, close that transcript question so it cannot auto-send again.
  if (typed && !regenerate) {
    utteranceParts = [];
    markPendingTranscriptSent();
    clearTimeout(llmTimer);
    lastSendWasAuto = false;
    lastAutoSentText = '';
    lastAutoSentAt = 0;
    activeAutoLineIndex = -1;
    clearTimeout(autoFinalizeTimer);
    manualPrompt.value = '';
    manualPromptContainsCapture = false;
    manualPromptTaskType = 'other';
    capturedScreenCount = 0;
  } else if (!regenerate) {
    utteranceParts = [];
    // Manual sends close the current transcript question immediately. Auto sends keep
    // the same visible question addressable during the continuation window.
    if (!auto) markPendingTranscriptSent();
  }

  if (auto) {
    lastAutoSentText = text;
    lastAutoSentAt = Date.now();
    lastSendWasAuto = true;
    if (activeAutoLineIndex < 0) activeAutoLineIndex = finalLines.findIndex(item => !item.sent);
    // Auto Send has actually submitted this question, so dim it immediately. If speech
    // resumes inside the merge window, the transcript handler flips this SAME line back
    // to pending/bright, appends the continuation, cancels the stale answer and resends it.
    if (activeAutoLineIndex >= 0 && finalLines[activeAutoLineIndex]) {
      finalLines[activeAutoLineIndex].sent = true;
      renderTranscript({ followLatest:false });
    }
    clearTimeout(autoFinalizeTimer);
    const sentStamp = lastAutoSentAt;
    autoFinalizeTimer = setTimeout(() => {
      if (lastSendWasAuto && lastAutoSentAt === sentStamp) {
        activeAutoLineIndex = -1;
        lastSendWasAuto = false;
        lastAutoSentText = '';
        lastAutoSentAt = 0;
      }
    }, AUTO_MERGE_WINDOW_MS);
  } else {
    lastSendWasAuto = false;
    lastAutoSentText = '';
    lastAutoSentAt = 0;
    activeAutoLineIndex = -1;
    clearTimeout(autoFinalizeTimer);
  }

  if (activeStreamRequestId) window.electronAPI.cancelLLMStream(activeStreamRequestId);
  const requestId = `q-${Date.now()}-${++llmRequestId}`;
  activeStreamRequestId = requestId;
  streamHasText = false;
  streamedAnswerText = '';
  pendingRenderDelta = '';
  renderFramePending = false;
  // Re-answer is intentionally a NEW chronological turn. The prior answer stays intact
  // and the regenerated answer streams below it exactly like a newly asked question.
  startOrRefreshAnswerTurn({ requestId, question:text, auto, reuseAuto:reuseAutoTurn, inputSource:source });
  if (!regenerate) lastSubmittedPrompt={text,inputSource:source};
  if (reanswerBtn) reanswerBtn.disabled=true;
  // Keep prior answers readable while the next request is being prepared. Re-answer
  // creates a separate turn, so no completed answer is overwritten. Do not insert a
  // local 'Thinking' state; the first provider delta is rendered immediately.
  modelLabel.textContent = '';
  feedback(regenerate ? 'Re-answering…' : (auto ? 'Auto sent' : 'Sent'));
  window.electronAPI.startLLMStream({ requestId, text, inputSource:source, licenseEmail:effectiveEmail(), clientSentAt:Date.now(), regenerate });
  return true;
}

let prefetchTimer = null;
let lastPrefetchedQuestion = '';
function prefetchQuestionEvidence(text, delayMs=0) {
  const clean = String(text || '').replace(/\s+/g,' ').trim();
  if (clean.length < 8 || clean === lastPrefetchedQuestion) return;
  clearTimeout(prefetchTimer);
  prefetchTimer = setTimeout(() => {
    lastPrefetchedQuestion = clean;
    window.electronAPI.prefetchLLMQuery?.({text:clean,licenseEmail:effectiveEmail()});
  }, Math.max(0, delayMs));
}

function scheduleLLM() {
  clearTimeout(llmTimer);
  if (!autoSend || !getCompleteUnsentTranscript()) return;
  if(selectedAnswerProvider==='deepseek'&&(manualPromptContainsCapture||captureWindowBtn?.disabled))return;
  const wait = Math.max(0, AUTO_SEND_QUIET_MS - (Date.now() - lastTranscriptAt));
  llmTimer = setTimeout(() => {
    const remaining = AUTO_SEND_QUIET_MS - (Date.now() - lastTranscriptAt);
    if (remaining > 0) return scheduleLLM();
    // Never cancel a visible answer just because the interviewer resumed speaking.
    // Keep the new speech queued and submit it after the current stream finishes.
    if (activeStreamRequestId && hasVisibleActiveAnswer()) {
      llmTimer = setTimeout(scheduleLLM, 120);
      return;
    }
    if(selectedAnswerProvider==='deepseek'&&(manualPromptContainsCapture||captureWindowBtn?.disabled))return;
    sendUtteranceToLLM({ auto:true });
  }, wait);
}

function renderAutoSend() {
  autoSendBtn.textContent = `Auto Send: ${autoSend ? 'ON' : 'OFF'}`;
  autoSendBtn.classList.toggle('autoOn', autoSend);
  manualPrompt.classList.remove('hidden');
  if (!autoSend) setTimeout(() => manualPrompt.focus(), 0);
}
autoSendBtn.onclick = () => {
  autoSend = !autoSend;
  localStorage.setItem('autoSend', String(autoSend));
  clearTimeout(llmTimer);
  renderAutoSend();
  feedback(autoSend ? 'Auto Send enabled.' : 'Auto Send disabled. Type or use captured speech, then Send.');
  if (autoSend && getCompleteUnsentTranscript()) scheduleLLM();
};
function capturedPromptWithPendingSpeech(capturedText) {
  const captured=String(capturedText||'').trim();
  if (!manualPromptContainsCapture || !captured) return captured;
  const spoken=getCompleteUnsentTranscript();
  if (!spoken) return captured;
  return `${captured}

--- SPOKEN QUESTION / FOLLOW-UP ---
${spoken}`;
}

function sendManualOrPending() {
  const typed = manualPrompt.value.trim();
  if (typed) {
    const combined=capturedPromptWithPendingSpeech(typed);
    return sendUtteranceToLLM({auto:false,typedText:combined,inputSource:manualPromptContainsCapture?`screen-capture-${manualPromptTaskType}`:'typed'});
  }
  clearTimeout(manualSendTimer);
  if (!manualSendStartedAt) manualSendStartedAt=Date.now();
  const run=()=>{
    const quietFor=Date.now()-lastTranscriptAt;
    const waited=Date.now()-manualSendStartedAt;
    if (lastTranscriptAt&&quietFor<MANUAL_SEND_QUIET_MS&&waited<MANUAL_SEND_MAX_WAIT_MS) {
      manualSendTimer=setTimeout(run,Math.min(MANUAL_SEND_QUIET_MS-quietFor,80));return;
    }
    manualSendStartedAt=0;
    const recent=getCompleteUnsentTranscript();
    if (recent) sendUtteranceToLLM({auto:false,replacementText:recent,inputSource:'system-audio'});
    else feedback('Nothing to send.',true);
  };
  run();
  return true;
}

async function copyRecentAndSend() {
  const typed=manualPrompt.value.trim();
  if (typed) {
    const combined=capturedPromptWithPendingSpeech(typed);
    const copied=await window.electronAPI.copyToClipboard(combined).catch(()=>({success:false}));
    if (!copied?.success) feedback('Could not copy prompt to clipboard.',true);
    return sendUtteranceToLLM({auto:false,typedText:combined,inputSource:manualPromptContainsCapture?`screen-capture-${manualPromptTaskType}`:'typed'});
  }
  clearTimeout(manualSendTimer);
  if (!manualSendStartedAt) manualSendStartedAt=Date.now();
  const run=async()=>{
    const quietFor=Date.now()-lastTranscriptAt;
    const waited=Date.now()-manualSendStartedAt;
    if (lastTranscriptAt&&quietFor<MANUAL_SEND_QUIET_MS&&waited<MANUAL_SEND_MAX_WAIT_MS) {
      manualSendTimer=setTimeout(run,Math.min(MANUAL_SEND_QUIET_MS-quietFor,80));return;
    }
    manualSendStartedAt=0;
    const recent=getCompleteUnsentTranscript();
    if (!recent) { feedback('Nothing to send.',true);return; }
    // Copy and send the same complete snapshot after the short transcript flush.
    const copied=await window.electronAPI.copyToClipboard(recent).catch(()=>({success:false}));
    if (!copied?.success) feedback('Could not copy prompt to clipboard.',true);
    sendUtteranceToLLM({auto:false,replacementText:recent,inputSource:'system-audio'});
  };
  run();
  return true;
}


async function captureWindowAndSolve() {
  if (!captureWindowBtn || captureWindowBtn.disabled) return;
  captureWindowBtn.disabled = true;
  if(selectedAnswerProvider==='deepseek')clearTimeout(llmTimer);
  captureWindowBtn.classList.add('capturing');
  const previousLabel = captureWindowBtn.textContent;
  captureWindowBtn.textContent = 'Capturing…';
  modelLabel.textContent = 'Capturing screen…';
  feedback('Capturing current screen…');
  try {
    // Topper remains on screen. Windows content-protection excludes the overlay from the capture.
    const shot = await window.electronAPI.captureCurrentWindow();
    if (!shot?.success || !shot.imageDataUrl) {
      feedback(shot?.error || 'Screen capture failed.', true);
      modelLabel.textContent = '';
      return;
    }
    modelLabel.textContent = `Reading screen… · capture ${shot.captureMs || 0}ms`;
    const extracted = await window.electronAPI.extractScreenText({
      imageDataUrl:shot.imageDataUrl,
      captureSource:shot.sourceName || '',
      licenseEmail:effectiveEmail()
    });
    if (!extracted?.success || !String(extracted.text || '').trim()) {
      feedback(extracted?.error || 'No useful text found on screen.', true);
      modelLabel.textContent = '';
      return;
    }
    const block = String(extracted.text).trim();
    const existing = manualPrompt.value.trim();
    capturedScreenCount += 1;
    const captureBlock = `--- SCREEN CAPTURE ${capturedScreenCount} ---\n${block}`;
    manualPrompt.value = existing ? `${existing}\n\n${captureBlock}` : captureBlock;
    manualPromptContainsCapture = true;
    if(['code','diagram'].includes(extracted.taskType))manualPromptTaskType=extracted.taskType;
    // Captured text is deliberately staged, not auto-sent: repeated captures accumulate here.
    manualPrompt.classList.remove('hidden');
    manualPrompt.scrollTop = manualPrompt.scrollHeight;
    modelLabel.textContent = `Screen added · ${extracted.captureMs || 0}ms`;
    prefetchQuestionEvidence(manualPrompt.value, 0);
    feedback('Screen text added to prompt. Capture more screens or press Send.');
  } catch (err) {
    feedback(err?.message || 'Screen capture failed.', true);
    modelLabel.textContent = '';
  } finally {
    captureWindowBtn.disabled = false;
    captureWindowBtn.classList.remove('capturing');
    captureWindowBtn.textContent = previousLabel;
  }
}

captureWindowBtn.onclick = captureWindowAndSolve;
if (reanswerBtn) reanswerBtn.onclick = () => {
  if (!lastSubmittedPrompt?.text) return feedback('No previous question to re-answer.', true);
  sendUtteranceToLLM({
    auto:false,
    typedText:lastSubmittedPrompt.text,
    inputSource:lastSubmittedPrompt.inputSource || 'typed',
    regenerate:true
  });
};
manualPrompt.addEventListener('input',()=>{if(!manualPrompt.value.trim()){manualPromptContainsCapture=false;manualPromptTaskType='other';capturedScreenCount=0}});
manualPrompt.addEventListener('input',()=>{ if(!autoSend) prefetchQuestionEvidence(manualPrompt.value, 320); });

sendBtn.onclick = sendManualOrPending;

// Keyboard shortcuts work at overlay level, not only when the text box already has focus.
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey || e.repeat) return;
  if (e.ctrlKey) {
    e.preventDefault();
    e.stopPropagation();
    copyRecentAndSend();
    return;
  }
  // Plain Enter is the Send key in manual mode.
  if (!autoSend || manualPrompt.value.trim()) {
    e.preventDefault();
    e.stopPropagation();
    sendManualOrPending();
  }
}, true);
renderAutoSend();

window.electronAPI.onLLMStream(msg => {
  if (!msg || msg.requestId !== activeStreamRequestId) return;
  if (msg.type === 'delta') {
    const isFirstDelta = !streamHasText;
    if (isFirstDelta) {
      streamedAnswerText = '';
      streamHasText = true;
      if (activeAnswerTurn?.responseElement) activeAnswerTurn.responseElement.textContent = '';
      // Re-anchor on first provider output as a second guard against layout changes
      // between Send and first-token arrival. The user can start reading immediately.
      scrollTurnToTop(activeAnswerTurn);
    }
    // Append each provider delta immediately. Avoid rebuilding the whole answer on every token.
    if (isFirstDelta) { pendingRenderDelta += String(msg.delta || ''); flushPendingAnswerDelta(); }
    else appendPlainAnswerDelta(msg.delta || '');
  } else if (msg.type === 'replace') {
    flushPendingAnswerDelta();
    // Once provider text is visible it is immutable. Keep replace only as a legacy
    // fallback for requests that produced no visible delta at all.
    if (!hasVisibleActiveAnswer()) {
      streamHasText=true;
      renderPlainAnswer(msg.text||'No answer returned.');
    }
  } else if (msg.type === 'meta') {
    if (msg.phase === 'question' && activeAnswerTurn && typeof msg.question==='string' && msg.question.trim()) {
      showTurnQuestion(activeAnswerTurn,msg.question);
      ensureCurrentTurnReadingSlot(activeAnswerTurn);
    }
    if (msg.phase === 'retrieval') {
      const bits = [];
      if (msg.retrievalMode) bits.push(msg.retrievalMode);
      if (Number.isFinite(msg.embeddingMs)) bits.push(`embed ${msg.embeddingMs}ms`);
      if (Number.isFinite(msg.retrievalMs)) bits.push(`search ${msg.retrievalMs}ms`);
      modelLabel.textContent = bits.join(' · ') || 'LLM';
    } else if (msg.phase === 'hybrid-upgrade') {
      modelLabel.textContent = 'Refining answer…';
    } else if (msg.phase === 'retry') {
      modelLabel.textContent = 'provider retry…';
    } else if (msg.phase === 'format-retry') {
      modelLabel.textContent='completing required format…';
    } else if (msg.phase === 'complete' && msg.latency) {
      const first = msg.latency.firstAnswerMs ?? msg.latency.firstTokenMs;
      modelLabel.textContent = `LLM${Number.isFinite(first) ? ` · first ${first}ms` : ''}`.trim();
    }
  } else if (msg.type === 'done') {
    if(activeAnswerTurn&&typeof msg.question==='string'&&msg.question.trim())showTurnQuestion(activeAnswerTurn,msg.question);
    flushPendingAnswerDelta();
    // Do not rebuild or reformat an answer at completion. The exact text already
    // printed by the provider remains on screen and in this turn's transcript.
    if (!streamedAnswerText && !String(activeAnswerTurn?.answer || '').trim()) {
      renderPlainAnswer(msg.answer || 'No answer returned.');
    } else if (activeAnswerTurn) {
      activeAnswerTurn.answer = streamedAnswerText || activeAnswerTurn.answer;
    }
    if (msg.model) {
      const first = msg.latency?.firstAnswerMs ?? msg.latency?.firstTokenMs;
      modelLabel.textContent = `LLM${Number.isFinite(first) ? ` · first ${first}ms` : ''}`;
    }
    if (activeAnswerTurn && activeAnswerTurn.requestId === msg.requestId) activeAnswerTurn.answeredAt = Date.now();
    ensureCurrentTurnReadingSlot(activeAnswerTurn);
    activeStreamRequestId = null;
    if (reanswerBtn) reanswerBtn.disabled=!lastSubmittedPrompt?.text;
  } else if (msg.type === 'error') {
    console.error('[LLM]',msg.error);
    const errorText = `LLM error: ${publicMessage(msg.error || 'Request failed')}`;
    streamedAnswerText = errorText;
    if (activeAnswerTurn?.responseElement) {
      activeAnswerTurn.answer = errorText;
      activeAnswerTurn.answeredAt = Date.now();
      activeAnswerTurn.responseElement.textContent = errorText;
    } else answerEl.textContent = errorText;
    modelLabel.textContent = '';
    ensureCurrentTurnReadingSlot(activeAnswerTurn);
    activeStreamRequestId = null;
    if (reanswerBtn) reanswerBtn.disabled=!lastSubmittedPrompt?.text;
  }
});

window.electronAPI.onStatus(msg => {console.log('[Status]',msg);statusEl.textContent=publicMessage(msg);});
window.electronAPI.onSpeechStart(() => { statusEl.textContent = 'Speech detected from Windows system audio...'; });
window.electronAPI.onCredits(updateCredits);
window.electronAPI.onTranscript(({text,isFinal}) => {
  if (!text) return;
  const clean = stripCommittedOverlap(text);
  if (!clean) {
    if (!isFinal) interimText='';
    renderTranscript({followLatest:false});
    return;
  }
  lastTranscriptAt = Date.now();
  if (isFinal) {
    const now = Date.now();
    const withinMergeWindow = lastSendWasAuto && lastAutoSentText && (now - lastAutoSentAt) <= AUTO_MERGE_WINDOW_MS;
    const shouldMerge = autoSend && withinMergeWindow && !hasVisibleActiveAnswer() && !(selectedAnswerProvider==='deepseek'&&(manualPromptContainsCapture||captureWindowBtn?.disabled));

    if (shouldMerge) {
      // Any speech that resumes during the continuation window belongs to the same auto question.
      // Keep one transcript line, cancel the stale generation, combine ALL fragments, and regenerate.
      const combined = mergeTranscriptText(lastAutoSentText,clean);
      lastAutoSentText = combined;
      lastAutoSentAt = now;
      lastTranscriptAt = now;
      if (activeAutoLineIndex >= 0 && finalLines[activeAutoLineIndex]) {
        finalLines[activeAutoLineIndex].text = combined;
        finalLines[activeAutoLineIndex].sent = false;
      } else {
        finalLines.push({ text: combined, sent: false });
        activeAutoLineIndex = finalLines.length - 1;
      }
      if (activeStreamRequestId) window.electronAPI.cancelLLMStream(activeStreamRequestId);
      clearTimeout(llmTimer);
      prefetchQuestionEvidence(combined, 0);
      llmTimer = setTimeout(() => sendUtteranceToLLM({ auto:true, replacementText:combined }), AUTO_SEND_QUIET_MS);
    } else {
      // New logical question: close the prior auto question only after its continuation window expired.
      if (lastSendWasAuto && activeAutoLineIndex >= 0 && finalLines[activeAutoLineIndex]) {
        finalLines[activeAutoLineIndex].sent = true;
      }
      activeAutoLineIndex = -1;
      lastSendWasAuto = false;
      lastAutoSentText = '';
      lastAutoSentAt = 0;
      // Keep every finalized Deepgram chunk for the CURRENT unsent question in one line.
      // A new line is created only after the previous question has actually been sent.
      const pendingIndex = finalLines.findIndex(item => !item.sent);
      if (pendingIndex >= 0) {
        finalLines[pendingIndex].text = mergeTranscriptText(finalLines[pendingIndex].text,clean);
      } else {
        finalLines.push({ text: clean, sent: false });
      }
      if (finalLines.length > MAX_LINES) finalLines = finalLines.slice(-MAX_LINES);
      utteranceParts.push(clean);
      lastTranscriptAt = now;
      lastFinalAt = now;
      // Overlap a possible embedding request with the existing 450ms auto-send quiet window.
      // Backend skips this entirely for lexical-fast/history-reuse questions.
      prefetchQuestionEvidence(getCompleteUnsentTranscript(), 0);
      scheduleLLM();
    }
    interimText = '';
  } else {
    interimText = clean;
  }
  renderTranscript();
});
