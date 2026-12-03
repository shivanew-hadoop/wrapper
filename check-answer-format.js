#!/usr/bin/env node
// Plain-English answer-format checker (v14.9.31).
// Usage:  node check-answer-format.js < answer.txt      (exit code 1 = format violations)
// Also used by QUALITY_PLAIN_ENGLISH_TESTS.js. Use it on live answers when replaying questions in staging.
function checkAnswerFormat(answer, { resumeText = '' } = {}) {
  const text = String(answer || '').replace(/\r/g, '').trim();
  const problems = [];
  const lines = text.split('\n');
  if (lines.some(l => /^\s*(?:[-•*–]|\d+[.)])\s+/.test(l))) problems.push('bullet or numbered list');
  if (lines.some(l => /^\s*#{1,6}\s/.test(l))) problems.push('markdown heading');
  if (/\*\*|__|`/.test(text)) problems.push('bold / code markup');
  // "Label:" prefix at the start of a line or paragraph (short noun phrase followed by a colon)
  if (lines.some(l => /^\s*[A-Z][A-Za-z/&' -]{1,40}:\s+\S/.test(l) && l.trim().split(/\s+/).length > 3 && /^\s*(?:[A-Z][A-Za-z/&'-]*\s?){1,5}:/.test(l))) problems.push('"Label:" prefix');
  if (/[→⟶]|->|\?\s*→/.test(text)) problems.push('arrow notation');
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim());
  if (paragraphs.length < 1 || paragraphs.length > 3) problems.push(`${paragraphs.length} paragraphs (expected 2-3 for a normal answer)`);
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > 190) problems.push(`${words} words (too long to speak; target 90-150)`);
  if (/\b(?:from my (?:cv|resume)|according to my (?:cv|resume)|job description)\b/i.test(text)) problems.push('mentions the CV/resume/JD');
  if (resumeText) {
    const vendors = ['Dynatrace', 'AppDynamics', 'Datadog', 'New Relic', 'Gatling', 'YourKit', 'Lighthouse', 'async-profiler'];
    const bad = vendors.filter(v => new RegExp('\\b' + v + '\\b', 'i').test(text) && !new RegExp('\\b' + v + '\\b', 'i').test(resumeText));
    if (bad.length) problems.push('niche vendor tools not on the CV: ' + bad.join(', '));
  }
  return { ok: problems.length === 0, problems, words, paragraphs: paragraphs.length };
}
module.exports = { checkAnswerFormat };
if (require.main === module) {
  let input = ''; process.stdin.on('data', d => input += d).on('end', () => {
    const r = checkAnswerFormat(input);
    console.log(r.ok ? `OK (${r.words} words, ${r.paragraphs} paragraphs)` : 'FORMAT PROBLEMS: ' + r.problems.join('; '));
    process.exit(r.ok ? 0 : 1);
  });
}
