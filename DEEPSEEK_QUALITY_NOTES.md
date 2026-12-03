# DeepSeek spoken quality pilot
Only backend/server.js changed in application code. Existing version and other providers retained. New local prompt regression test included.
Observed transcript issues: Q7 speech noise; Q14 lost AI antecedent; Q17 GPO ambiguity; Q2 invented split; Q6/Q8 SLA recovery; Q23 Redshift terminology. New spoken input retains three bounded interviewer questions, separates resume/JD, includes bounded project timeline and asks for concrete implementation and concise speech. Existing specialized intent, flow, handoff and regenerate routes retained. No additional network call or token budget change. Existing format repair remains unchanged.
Tests: node --check backend/server.js; all six existing QUALITY suites and new QUALITY_DEEPSEEK_SPOKEN_TESTS.js passed locally. These are deterministic prompt tests, not live model output tests. No API credentials or deployed Windows environment available; latency and live quality not verified. Deploy backend in staging, replay all 24 transcript questions with original CV/JD, compare correctness and p50/p95 first-token and total latency before rollout. Rollback by restoring original backend/server.js. Other dropdowns intentionally unchanged pending pilot validation.

## v14.9.23 format + grounding pass (DeepSeek spoken only)
Changed: backend/server.js (DeepSeek spoken prompt text and deterministic STT repairs only); added QUALITY_DEEPSEEK_FORMAT_TESTS.js.
Fixes from the 24 Nov transcript vs ChatGPT: labelled "- **Label:** detail" bullets for flow/design/how-to answers (overlay already renders these); answer the data layer (S3/Lambda/Snowflake) instead of LangChain/RAG when the thread is ingestion; answer every distinct question in a long speech; CV-listed tools (S3, Lambda, Snowflake Streams, Databricks) are no longer denied; no CV/JD/gap talk in speech; STT repairs (s three, snow pipe, next scale).
Unchanged: routing, models, retrieval, token budgets, format repair, no extra network call, Cerebras/OpenAI paths. Added ~1.9k chars to the system prompt and ~0.9k bounded chars to the user prompt; timeline excerpt trimmed 2600->2300. Live quality and latency not verified (no API key here): replay the 17 questions in staging and compare p50/p95 first-token.
Rollback: restore previous backend/server.js.

## v14.9.24 plain format, consistency, GPT-4o option, role extraction
Changed: backend/server.js, main.js, setup/index.html, setup/setup.js; QUALITY_DEEPSEEK_FORMAT_TESTS.js rewritten; one assertion in QUALITY_DEEPSEEK_SPOKEN_TESTS.js updated (earlier answers are now passed, bounded and labelled).
- Format: plain 3-5 spoken lines by default; bullets only for real multi-part sequences; no stock "I validate by" closer; plain words plus real API/config names.
- Contradictions (production vs pilot, MCP): the spoken prompt previously carried earlier questions but not earlier answers, and the resume does not state rollout status. Now the last two answers (<=1000 chars) are passed as consistency context, unknown facts are never asserted, and local technical checks cover "tool calling only MCP" (answer No) and project status / user counts.
- "ok" / "thank you" style acknowledgements go through the existing no-answer guard: no model call.
- Screen capture + spoken question are kept apart in the prompt; coding requirements are implemented literally.
- GPT-4o dropdown option ("gpt4o"): OpenAI Chat Completions, model GPT4O_MODEL (default gpt-4o), same instructions/input/token ceiling/streaming as DeepSeek, local retrieval (no embedding calls), no extra calls, no reasoning/service-tier fields. Uses OPENAI_API_KEY.
- Role: title pattern now knows Forward-Deployed, GenAI, Conversational, Scientist etc.; ALL-CAPS titles are title-cased; a JD title line beats a "looking for ... engineer" sentence; CV "A / B / C" lists keep the CV seniority and pick the alternative matching the JD's role noun. Priority is unchanged: supplied role, CV title, JD title, inferred.
Not verified live: model output quality and latency (no API keys here). Replay the 12 questions in staging for DeepSeek and GPT-4o and compare p50/p95 first-token and total latency. Rollback: restore previous backend/server.js, main.js, setup files.

## v14.9.25 (built on v14.9.23; v14.9.24 prompt changes dropped)
Baseline: v14.9.23 DeepSeek spoken prompt and input builder, restored verbatim (v14.9.24's plain-by-default format, plain-words block, earlier-answers memory and screen split are NOT included).
Changed on top of v23:
- Format: bullets keep v23's trigger (flow/design/how-to) but are now "- I ..." sentences with the stage/topic folded into the sentence; no headings, "Label:" prefixes or bold. Definitions ("what is/what are") stay plain lines.
- SQL vs SOQL: "SQL" means standard relational SQL; SOQL only when the interviewer says SOQL/Salesforce (local technical check + rule "technology asked = technology answered").
- Mishearing repairs (local, no model call): joints->joins (near SQL), implicit/explicit/fluent rate->wait, optics->objects (near Salesforce), profiles and roads->roles. Never tell the interviewer a term "doesn't exist".
Kept from v14.9.24 because they do not change answer format: GPT-4o dropdown option (same prompts/limits/streaming as DeepSeek), CV+JD role extraction, "ok/thank you" no-answer guard, local checks for "tool calling only MCP" (answer No) and project status/user counts.
Not verified live (no API keys). Replay in staging and compare p50/p95 latency. Rollback: restore previous backend/server.js, main.js, setup files.

## v14.9.27 — CV facts (current client, dates, personal details)
Root cause: CV headings were glued DOCX cells ("McDonald’s, ILDec 2022 - Till Now") with no "Client:/Role:" labels, so the resume timeline filter returned nothing and the model guessed (Morgan Stanley / 2022–2024) or claimed clients are not named.
Fix (no format/architecture/latency change; no extra model call):
- `normalizeResumeHeadings` splits glued employer/location/date headings; employer headers become chunk sections and sub-sections keep the employer.
- `extractCvFacts` parses employers, location, role, start/end, current ("Till Now/Present"), duration, project description, Client:/Project: labels, name/contact, education, certifications; stored in `session.cvFacts` at /prepare-context.
- `cvFactsPromptBlock` injects an authoritative CV FACTS block plus a deterministic `DIRECT CV FACT` line (current/latest/previous/named client, duration, list, contact, education, certifications) into spoken, chat-provider and OpenAI prompts.
- Spoken rules: name clients/employers directly, never deny a CV-listed employer.
- Role extraction falls back to the most recent employer's title when the CV has no title line.
- Tests: QUALITY_CV_FACTS_TESTS.js with the real Data_Engineerrr CV.

## v14.9.28 — answer shape
Immediate 1–2 line answer, then "- I …" bullets with the topic folded into the sentence (no "Term: description" headings). Labels (A:, B:, Difference:) only for difference/compare/A-vs-B questions. Applied to spoken (DeepSeek/GPT-4o) rules and a compact rule for multi-question chat-provider answers. No change to retrieval, routing, latency or OpenAI prompts.

## v14.9.29 — "No answer returned" fix
- `isInterviewLogisticsQuestion` matched STT "a mic migrating an on prem ..." as a microphone check (mic ... on) and returned an empty answer. Technical questions (7+ words with how/what/migrate/design/etc.) are now never logistics.
- A bare "Okay/Hello/Let's start" as the first speech of a session now answers "Tell me about yourself" (self-introduction). Mid-interview acknowledgements still produce no model call.
- Every local-guard stop now logs `[GUARD] {...}` (request, reason, text) so empty answers are visible in logs.
- Test: QUALITY_GUARD_TESTS.js.

## v14.9.30 — noise stripping + no preamble
- `stripLogisticsNoise`: mic/camera/"can you hear me" sentences are removed from a mixed transcript and the stray word "mic/microphone" is dropped inside a technical sentence ("approach a mic migrating…" → "approach migrating…"); legitimate "camera feed"/"microphone array" kept. Pure string work, ~0 ms, no model call.
- Prompt rules: NO PREAMBLE (answer in the first words, no "I'd talk about / walk through / present…") and BULLET VERBS (direct past tense "I used CTEs to stage…", not "I started with").

## v14.9.31 — plain-English answers (no bullets, no labels), real CV tools and numbers
Problem (2 Dec transcript, 5 questions): answers came back as "- Label: detail" bullet lists with tools that are not on the CV (Dynatrace, AppDynamics, Gatling, YourKit, Lighthouse, async-profiler), invented procedures ("8-10 real submissions") and 200+ words. The approved style is 2-3 short paragraphs of ordinary sentences: direct answer with the real tools, then "For example, in the onboarding application, ..." with the real number.
Root causes found in code:
1. DEEPSEEK_SPOKEN_RULES and the closing line of deepseekSpokenInput asked for "3-4 point-to-point operational bullets ... APIs, edge cases, production checks".
2. CV-LISTED TOOLS only matched chunks mentioning cloud platforms/frontend/backend/environment, so the TECHNICAL SKILLS section ("Monitoring Tools: Splunk, Grafana, Prometheus", "AI-Assisted Development: GitHub Copilot, Microsoft Copilot") never reached the model and it filled the gap with generic APM products.
3. Other paths (OpenAI, Cerebras/chat providers) also said "use bullets for lists", "2-4 short lines", "one paragraph max six sentences".
Changed (backend/server.js only; prompt text + two deterministic helpers; no extra model call, no routing/model/token-budget change):
- New shared PLAIN_ENGLISH_SPOKEN_FORMAT block (format, TOOLS AND FACTS grounding, a placeholder-only shape example) used by DeepSeek, GPT-4o, Cerebras/chat providers and OpenAI for spoken answers.
- DEEPSEEK_SPOKEN_RULES items 1-3 rewritten (plain prose; same example allowed only for a true follow-up on the same topic).
- cvListedToolLines(): collects "Label: a, b, c" lines from the skills section so the candidate's real tools are named first.
- cvMeasuredResults(): up to 5 CV bullets containing real numbers (with their project heading) for the "For example" paragraph.
- Old wording removed: "Use bullets for genuine lists", "own NEW LINE", "one paragraph, at most six sentences", "2-4 short spoken lines".
- Code / SQL / diagram formats are unchanged.
Tests: QUALITY_PLAIN_ENGLISH_TESTS.js (real resume in tests_data/cv_java_engineer.txt; format checker accepts the 5 approved samples and rejects the 5 old Topper outputs), QUALITY_DEEPSEEK_FORMAT_TESTS.js and QUALITY_DEEPSEEK_SPOKEN_TESTS.js rewritten to the current code, QUALITY_GUARD_TESTS.js / QUALITY_V7 assertions updated for the new wording. All 11 suites pass (5 of the previous 9 were failing before this change because they asserted v14.9.30 text that was not in this zip's server.js).
Live check: node check-answer-format.js < answer.txt (exit 1 on bullets, labels, bold, headings, >190 words, vendor tools not on the CV). Not verified against a live model (no API keys here): replay the 5 questions in staging and run the checker on each answer.
Rollback: restore previous backend/server.js.
