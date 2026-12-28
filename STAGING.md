# Topper 14.9.82 security staging candidate

Use a separate staging service and test accounts. This is source code, not a signed Windows installer or production approval. The desktop and backend must move together. No production systems were changed.

## Before testing

1. Rotate any live secrets present in the original .env and backup. Coordinate a Cashfree key change with webhook verification. Revoke old desktop sessions and outstanding launch tokens when rotating JWT_SECRET. Keep the original database, its journal files and backups private. Assess any real personal data in the uploaded archive under your incident response process.
2. Back up the deployed SQLite database using a consistent SQLite backup and test restore. Use a separate empty volume for staging. Never overwrite production with local data. The backend adds a portal_revisions table for password reset revocation and uses the existing usage_sessions.device_id column for the desktop session ID. Drain existing interviews before rollout. Interrupted sessions settle up to 15 seconds after the last billed time.
3. Use one Railway process and one replica. Mount persistent storage at /data and set DATA_DIR=/data. The Docker build context is backend/. Keep JWT_SECRET stable, random and at least 32 characters. Set NODE_ENV=production, PUBLIC_BASE_URL to the exact HTTPS portal origin, and CORS_ORIGIN to comma-separated additional approved origins without paths or trailing slashes. Do not set wildcard origins. Verify that the default portal domain in app-config.json is yours and routes to this backend. Use a staging domain in your test build. No secrets belong in that file.
4. Configure DEEPSEEK_API_KEY and DEEPGRAM_API_KEY privately. TOPPER_DEEPSEEK_ONLY=true pins context preparation to DeepSeek. This does not disable screenshot processing, which uses OpenAI. Check consent and set OPENAI_API_KEY only if needed. Keep the existing payment, mail, admin and installer settings in private deployment variables. Use Cashfree sandbox in staging. Never use the legacy users.json or create-license script to grant access in this build.
5. Confirm the actual HTTPS and WSS path. Test /stt with authenticated WebSocket upgrade and forwarding of Authorization and X-Topper-Interview. Verify that the proxy streams /ask/stream without buffering. Do not assume Vercel is forwarding WebSocket upgrades. If necessary use the Railway HTTPS origin for the Electron API with working WSS on the same host and retain the portal host through the deployment routing. The portal must still be reachable at /portal/ on the configured backend URL. Check proxy IP handling before adjusting rate limits. Without trusted proxy configuration, callers may share a single edge address. Do not blindly trust forwarded headers.

## Verification before public release

Use an isolated test machine with supported Node 22.13+ or 24 and npm. In backend run these commands. The smoke test starts a temporary server on a random port, makes loopback requests and uses a disposable database. Run it on an isolated host with inbound traffic blocked.

    npm ci
    npm audit
    node scripts/test-pricing.js
    node scripts/test-admin-filters.js
    node scripts/check-guard.js
    node scripts/staging-smoke.js

From the desktop root on Windows run npm ci and npm audit. The uploaded lock pins unsupported Electron 30.5.1. Upgrade to a currently supported release with a compatible builder, review dependency changes and regenerate the lockfile before release. Test npm start and npm run dist:installer on Windows. Give the coordinated release a new build version and sign the installer. Do not distribute the old Electron build publicly.

- Verify portal registration, login, relaunch, expired and reused launch links, password resets, account switch, screen capture, Windows loopback audio, reconnect, stop and credit balance. An active overlay must be closed before switching accounts. Log in again after upgrade. Select the CV and JD once per account. The previous shared setup-defaults.bin is ignored, not deleted. Saved interview history stays in SQLite. Server context expires after roughly three hours idle. Reprepare after restart or expiry.
- Start listening before asking, including typed and screenshot questions. These use the active usage session and existing credits. Test two devices with one account. Only one desktop session should start. Stop on A and verify B can start. Verify heartbeats every five seconds. A lapse of 15 seconds expires the lease. Verify stale clients stop. Test credit exhaustion and transcript saving. Never place raw tokens, CVs or transcript content in logs.
- Check PDF, DOCX, DOC, RTF and text uploads. Maximum decoded size is 6 MiB per file. Parsed text is limited to 150000 characters, pasted JD to 100000. There are two parser slots and a 12 second per-job timeout. Child processes have restricted environments and heap limits. This is not an OS sandbox or malware scanner. Isolate parsing further before accepting untrusted public documents and keep libraries patched.
- Test prompt safety with synthetic documents and screenshots containing unrelated formatting instructions. Compare with normal technical security questions. Confirm unrelated text cannot change future preferences. Only explicit typed style requests can persist supported style options. The extra model instruction adds input tokens and no second model request. Prompt injection and harmful output remain possible. There is no separate content moderation service. Check safe rendering, data handling and account separation on every client. Review portal token storage and session revocation before release.
- In Cashfree sandbox verify order ownership, correct currency and amount, signed raw-body webhook delivery, duplicate notifications, failure and cancellation. Confirm credits apply once. Verify history and payment state after redeploy. No live payment was run.
- Test 1, 10 and 30 simultaneous accounts on Railway. Measure from sending the question to the first visible answer text in the overlay. Record median, p95, maximum, dropped streams, provider limits, CPU, memory and SQLite contention for comparable old/new runs. Separate cold setup from warm questions. Check the requested 600 ms maximum explicitly. Offline checks cannot establish this. Account request budgets per minute are 36 setup, 240 prefetch and 90 live requests, with four concurrent requests per category. Tune with actual traffic. Add shared edge protection, account spending alerts, a retention policy and monitoring before opening registration.

## What was checked locally

The isolated guard script uses synthetic identities, simulated HTTP middleware and real SQLite in memory. It covers 30 accounts and 1500 sequential checks, account and device separation, missing credentials, origin checks, stop and revocation, and basic upload handling. It does not test real JWT signatures, provider latency or concurrent cloud traffic. Pricing, admin filters, prompt routing, coding payload construction and stream framing were checked separately. The dependency-backed smoke test could not run in the build workspace because dependencies were unavailable. The ZIP excludes environment files, account data, the database, and the unused invalid meet-controller/index-fixed.js patch scratch file.

## Rollback

Keep the prior signed installer and matching backend privately. Stop new sessions before switching. Retain current payments and history, reconcile activity before any database restore, and never restore exposed secrets. If reverting to the original email-only interview routes, restrict access to staging or take the public service offline.
