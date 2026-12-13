# GameDay Studio: Approved Plan

BMIS 235 final project. Approved 2026-12-12.

## Purpose
GameDay Studio helps athletic communications staff turn game-day photos into social media posts quickly. Users upload photos, AI groups them, AI writes caption options, and users assemble posts.

## Stack
- Frontend: React, TypeScript, Vite, Tailwind CSS (light collegiate theme: maroon #702B43, baby blue #B9DDF2, soft white #F7F8FA, cool gray #E8EAF0), dnd-kit for drag and drop
- Server: Cloudflare Worker (`/api/*`), deployed with static assets
- AI: Claude API through `@anthropic-ai/sdk`, called only from the Worker. The key is never in frontend code.
- No database. Work is saved in the browser (IndexedDB) on the user's device.

## Working rules
Updated 2026-12-12: the user approved an autonomous workflow.
- For each stage: build it, test it thoroughly, fix issues, verify the production build, then commit with a descriptive message and **push to GitHub**. Continue to the next stage without waiting, and send a concise summary of what was done, test results, and anything needing attention.
- Use judgment for ordinary development decisions within this plan.
- **Still ask first:**
  - Anything that costs money, such as buying API credits or paid services.
  - Connecting Cloudflare or adding secrets.
  - Force-pushing, rewriting published history, or deleting important files.
  - Repository setting changes.
  - Major changes to the concept or architecture.
- Before every push: confirm secret files are untracked, scan staged changes for keys, check repository visibility.
- Never expose secrets. Never claim a feature works without testing it.
- Privacy: photos are grouped by visual content, never by athlete identity.
- Never present demo output as AI. Demo mode shows a visible "DEMO MODE: results are not AI-generated" banner.

## Photo organization
- **Version 1:** for each photo, Claude returns a category (game action, celebration, coaching moment, bench reaction, crowd atmosphere, other), a neutral description, and visual attributes (shot type, setting, action, group size, orientation). Photos are grouped by category, and photos with matching attributes sit next to each other. Manual moves always override the AI.
- Never identify athletes or anyone else. Don't use jersey numbers or faces to tell people apart.
- Grouping is a swappable strategy that reads stored per-photo features.
- **Decision gate:** at Stage 4, test how useful category plus attribute grouping really is on real photos. Only then decide whether to add:
  - B: burst and near-duplicate detection in the browser (image fingerprint plus capture time). Free, runs on the device.
  - A: Claude sub-groups each category into finer moments using text descriptions.
  - C: image embeddings. Needs a second provider and an updated privacy notice.

## Captions
- 3–5 options per group: professional, energetic, short and catchy, storytelling.
- Use only the game facts the user entered. The Worker flags numbers or names not found in those facts with "⚠ Verify".
- Enforce each platform's character limits.

## Models and cost
Verified on 2026-12-12 against the official pricing page.

| Model | Input $/MTok | Output $/MTok |
|---|---|---|
| `claude-opus-5-5` | 4.00 | 20.00 |
| `claude-sonnet-5-5` | 2.00 | 10.00 |
| `claude-haiku-5-5` | 0.10 (requests ≤100K tokens) | 0.50 (requests ≤100K tokens) |

- Haiku 5.5 requests over 100K tokens cost $0.50 / $2.50, so analysis is sent in batches of 10 photos (about 16K tokens each).
- Image tokens = ⌈w/28⌉ × ⌈h/28⌉. A 1200×800 resize costs 1,247 tokens.
- Estimates (Stage 4 formula, 1200 × 900 copies): 50 photos ≈ $0.48 (Opus), $0.24 (Sonnet), $0.012 (Haiku).
- Use Haiku 5.5 for testing. At Stage 4, compare all three models on one 30-photo set; the user chooses the default.
- Separate settings for the analysis model and the caption model. A developer panel shows the real cost of each run from reported token counts.

## Privacy
- Original photos stay on the device.
- Resized copies (about 1200 px JPEG, metadata including GPS removed) go through the Worker to Anthropic.
- Nothing is stored on a server, and no image data is logged.
- Photos are sent only after the user clicks Analyze and accepts a notice. The notice links to Anthropic's current data policy, which we read before writing the notice.

## Saving progress
- Game information, photos, groups, and captions save automatically to IndexedDB.
- The app shows a "Saved on this device" indicator, offers "Resume your last session?" on return, and has a "Start new game" button.
- Limits shown to users:
  - Saved only in this browser on this device; not synced.
  - Private or incognito windows delete everything when closed.
  - Clearing browsing data deletes it.
  - Low device storage can cause saving to fail.
- **Safari wording (must be accurate):** Safari may remove this site's saved data if the site isn't used for 7 days of Safari use. This applies to sites in a regular Safari tab, not to web apps added to the Home Screen. It doesn't happen to everyone automatically, and returning to the site resets the count.
- Recommend export (photos plus captions text) to keep finished work.

## Stages
0. Setup: Node, project scaffold, `.gitignore`, local dev server
1. App shell and Game Setup (saves game information)
2. Upload: previews, remove, resizing (saves photos; privacy banner)
3. Organize in demo mode (grouping strategy v1, drag between groups, saves groups)
4. Real Claude analysis: Haiku, cost panel, model comparison, grouping usefulness test
5. Captions: tones, edit/copy/select, fact-check flags (saves captions)
6. Final Workspace: post builder, export
7. Hardening: access code, rate limit, errors, mobile polish
8. Deploy through a GitHub-connected Cloudflare build, **only with approval**

## Implementation notes (Stage 0)
- Cloudflare Vite plugin v2 reads `cloudflare.config.ts` (from the `cf` package), not `wrangler.jsonc`. Don't run `cf migrate`: it drops the Worker entrypoint and `runWorkerFirst` and adds a deploy script.
- `ANTHROPIC_API_KEY` isn't declared yet. A declared `bindings.secret()` is treated as required, so decide in Stage 4 how a missing key maps to demo mode.
- There is no `deploy` npm script on purpose.
- Build output goes to `.cloudflare/output`, which is git-ignored.

## Implementation notes (Stage 1)
- Game information is saved in IndexedDB (key `session:v1`) about 400 ms after the last change, and immediately when the page is hidden or closed.
- **Closing safety net:** real Chrome testing showed that a closing page can be shut down before an asynchronous IndexedDB save finishes. On hide or close, any unconfirmed save is also written synchronously to localStorage (`gameday-studio:session-backup`, a small text record only, never photos). On load the newer copy wins, and the backup is deleted once IndexedDB has it.
- "Resume your last session?" is a dashboard banner. The saved game is restored automatically; the banner offers Resume or Start new game.
- Unbuilt stages are shown as "Soon" in the navigation and aren't links. The "Next: Upload photos" button stays disabled until Stage 2.
- Platform character limits are deliberately not shown yet. Verify them against official sources in Stage 5.
- Tests: `npm test` (Vitest with jsdom and fake-indexeddb). Real-browser checks were run with headless Chrome from a scratch folder; that tool is not a project dependency.

## Implementation notes (Stage 2)
- Each photo is stored in IndexedDB in one transaction:
  - `photo:<id>:original`: the unchanged file
  - `photo:<id>:analysis`: JPEG, at most 1200 px on the long edge, quality 0.85
  - `photo:<id>:preview`: JPEG, at most 640 px
  - The `photos:index` entry
- Processing runs in the browser (createImageBitmap with `imageOrientation: 'from-image'`, stepwise canvas downscale, white background for transparency), two photos at a time.
- **Verified in real Chrome:**
  - EXIF, including GPS, is absent from analysis copies; originals are unchanged.
  - Camera rotation is applied.
  - No network requests happen during upload.
  - 24 × 6000×4000 photos take about 2.6 s.
- Limits: JPEG, PNG, WebP and HEIC; 50 MB per file; 200 photos per game. Duplicates (same name, size and modified time) are skipped.
- HEIC opens only where the browser can decode it (Safari). Chrome shows a clear message instead.
- "Start new game" clears photos too. "Remove all" is available on the Upload page.
- Test environment: `src/test/setup.ts` keeps Blobs uncloned, because fake-indexeddb can't clone jsdom Blobs. Real storage is verified in Chrome.

## Implementation notes (Stage 3)
- **Server:** `POST /api/analyze` (`worker/routes/analyze.ts`) validates the request and calls an `AnalysisProvider` (`worker/ai/provider.ts`).
  - Limits: 1–200 photos; ids match `[A-Za-z0-9-]`; integer sizes; body ≤ 64 KB.
  - Only the demo provider exists for now (`worker/ai/demo.ts`). Stage 4 adds the Claude provider behind the same interface.
- **Demo mode sends photo ids and sizes only, no image data.** Verified in Chrome: 888 bytes for 12 photos, with no other requests.
  - Demo results are pseudo-random but stable for each photo id. Every result has `source: 'demo'` and a placeholder description.
  - The page shows a "DEMO MODE: results are not AI-generated" banner.
- **Grouping strategy v1** (`src/lib/grouping/strategy.ts`): one group per category, always in the same order.
  - Within a group, photos are sorted by setting, then shot type, then group size, then orientation, then upload order.
  - Later strategies can implement the same `GroupingStrategy` interface (decision at Stage 4).
- **Moving photos:**
  - Drag with a mouse or touch (long press).
  - Or select photos and use the "Move to" toolbar. This is the keyboard and screen-reader path; dnd-kit's keyboard dragging was left out because it isn't reliable in a grid.
  - Moves are stored as overrides and are kept when organization is re-run. "Undo my moves" clears them.
- **Saved data:** `organize:v1` holds the analyses and the overrides.
  - Removing a photo removes its entry.
  - Only photos added after organizing are sent when "Organize new photos" is used.
  - "Start new game" clears the groups.

## Implementation notes (Stage 4)
**Status:** built and tested against a local mock of the Anthropic API. **No real AI call has been made.** These still need a real key to verify:
- result quality (are categories and groups useful?) — the Stage 4 decision gate on extra similarity features;
- real token counts and costs versus the estimates;
- refusal rate on real sports photos;
- the model comparison (Haiku vs Sonnet vs Opus on 30 photos), which needs approval because it costs money.

**Verified on 2026-12-12 (official Anthropic pages):**
- Model ID `claude-haiku-5-5` (no dated variant). 1M context, 128K output, image input, structured outputs supported.
- Pricing $0.10 / $0.50 per million input / output tokens for prompts up to 100K tokens; $0.50 / $2.50 above.
- Image tokens = ⌈w/28⌉ × ⌈h/28⌉. 10 MB per image, 600 images per request, 128 MB per request.
- Minimum credit purchase $5; no free tier or free credits; credits expire after one year and are non-refundable.
- API data: deleted within 30 days (up to 2 years if flagged for a usage-policy violation; longer if required by law); not used for training by default.
- Monthly spend limits can be set in the Claude Console (organization or workspace).

**How a run works:**
1. The user clicks "Organize with AI". A dialog shows the consent notice (first time only; a checkbox must be ticked) and the estimated cost.
2. The app sends the stored analysis copies (at most 1200 px, EXIF/GPS removed) to `/api/analyze` as multipart form data, 10 per request, 2 requests at a time. Only id, width and height go with them.
3. The Worker checks everything, then calls Claude Haiku 5.5 with the official SDK (`@anthropic-ai/sdk`): structured output (JSON schema), `effort: low`, an output cap of 1000 + 400 tokens per photo. Photos are labeled p1…p10; photo ids never go to Anthropic.
4. Answers are validated and mapped back; missing or invalid ones are reported as failed and can be retried. Jersey-number mentions are removed. A refusal fails the batch but still reports its cost.
5. Each batch's results and real cost (from the reported token counts) are saved on the device immediately, so Stop or an error keeps finished work.

**Limits that prevent unexpectedly large requests (server-side, before any AI call):**
- At most 10 photos per request; JPEG only; at most 2 MB and 1600 px per image, checked from the real JPEG header (not the size the browser claims); body at most about 20 MB.
- Estimated input at most 60K tokens per request (well under the 100K price step), and worst-case cost at most $0.05 per request.
- Only one model (Haiku 5.5) can be used; others need a code change.
- In the app: an estimate and confirmation before every run, a Stop button, and at most 200 photos per game.
- Protection against other people calling a deployed server: added in Stage 7 (access code and rate limits; see SECURITY.md).

**Estimated cost (Claude Haiku 5.5, 1200 × 900 copies):**

| Photos | About | At most |
|---|---|---|
| 30 | $0.0072 | $0.012 |
| 50 | $0.012 | $0.021 |
| 100 | $0.024 | $0.041 |
| 200 | $0.048 | $0.083 |

"About" assumes 150 output tokens per photo; "At most" assumes every answer uses its full output cap. The instructions-and-schema overhead is counted as 2,000 tokens per request, which a test checks is generous. Re-running costs the same again. For comparison, 50 photos would be about $0.24 on Sonnet 5.5 and $0.48 on Opus 5.5.

**Configuration:**
- `ANTHROPIC_API_KEY` is declared with `bindings.secret()` in `cloudflare.config.ts`; its value comes from `.dev.vars` locally or a Cloudflare secret. Without it: demo mode. Cloudflare's local tools then print a "Missing required secrets" warning, which is harmless. **Stage 8 question:** whether Cloudflare blocks deploying while a declared secret is unset.
- `AI_MODE` (text, default `'auto'`): `'demo'` turns AI off.
- `.dev.vars` does not override text settings with this config format, and undeclared variables don't reach the Worker. The code supports `ANTHROPIC_BASE_URL` (localhost only) for tests, but it isn't declared in the committed config. The browser test adds it temporarily to point at a mock server.

**Tested:**
- Worker unit tests (no network): request shape, image encoding, schema, answer mapping, jersey filtering, refusals, error mapping, every limit, and the cost cap.
- App tests: the consent flow, batches of 10, sending only stored copies, recorded cost, Stop, partial failures, demo-to-AI upgrade, and withdrawing consent.
- Real Chrome with the production build and Cloudflare's local runtime against a mock Anthropic API (22 checks):
  - The sent images are JPEGs of at most 1200 px with no EXIF or GPS; no originals or photo ids are sent.
  - The browser talks only to the app server; the key stays on the server.
  - The real-cost display matches the reported usage.
  - Mobile layout works.

## Implementation notes (Stage 5)
**Status:** caption workflow built and tested in demo mode. The AI caption path is built and tested against mocked responses only. **No real AI call has been made.**

**How it works:**
1. Captions page (`/captions`), reached from Organize ("Next: Write captions"), the navigation, or the Dashboard. It needs a complete Game Setup and at least one organized photo group.
2. For each group with photos, the app posts to `/api/captions`: the game details (formatted in US English by `toCaptionFacts`), the group id, the photo count, and in AI mode up to 12 AI-written photo descriptions (text). It never sends photos or photo ids. Demo placeholder descriptions are never sent.
3. Demo mode: fixed templates fill in the user's own details, one caption per tone (professional, energetic, short and catchy, storytelling). They are labeled "templates, not AI-written". AI mode: Claude Haiku 5.5, text only, structured output, `effort: low`, at most 1,500 output tokens. The instructions say to use only the given facts, and that user text is information, not instructions.
4. Each group shows 4 options. "New options" keeps the picked option and adds 4 new ones (at most 5). Templates change wording on every request, and a test checks every tone changes.
5. Users can edit any option (with "Undo edits"), pick one ("Use this caption"), and copy it. The clipboard API is used, with a fallback for older browsers.
6. Saved under `captions:v1`: immediately for picks and new options, 400 ms after typing stops for edits, and right away when the page is hidden or closed. "Start new game" clears captions.
7. Notices appear when the game details or the group's photos changed after the captions were written.

**Accuracy checks (in the browser, on every edit; the same code runs on the server):**
- Numbers not in the game details are flagged (dates, scores, times and hashtags from the details are allowed).
- Capitalized names not in the details are flagged (team, opponent, venue, occasion, notes, months and weekdays are allowed). A lone capitalized first word of a sentence is skipped; "Jordan Smith" at the start of a sentence is still flagged.
- Win, loss and tie words are flagged unless the game is final with a score that matches. Words like champions, record, streak, overtime and upset are flagged unless they appear in the details.
- @handles other than the team's own are flagged.
- This is a heuristic. It catches likely problems and shows "Verify before posting"; it is not proof that a caption is correct. Template captions produce no flags in tests across 8 sets of details × 6 groups × 4 variants.

**Platform limits (verified 2026-12-12 in each platform's official developer docs):**

| Platform | Limit | How it counts |
|---|---|---|
| Instagram | 2,200 characters, 30 hashtags | characters |
| X | 280 | emoji count 2, links 23, CJK 2 |
| TikTok | 2,200 | characters |
| Threads | 500 | each emoji counts as its UTF-8 size |
| Facebook, LinkedIn | none published | not enforced; the counter shows length only |

Over the limit, the counter turns red and a message appears. The caption is not cut off, because the user may be pasting it elsewhere.

**AI-mode cost (estimate):** about 2,500 input and 600 output tokens per group, so about $0.00055 per group and at most $0.001 per group with Haiku 5.5. Six groups cost about $0.0033. Each request's real cost is recorded with `kind: 'captions'`.

**Consent:** version 2. The notice now also says that game details and photo descriptions (text) are sent when writing captions with AI. Anyone who agreed to version 1 is asked again.

**Tested:** worker unit tests (templates, fact check, platform counting, request validation, the Claude request is text only), 11 app tests (all steps, restore after reload, copy, limits, new options keep the pick, changed-details notice, dashboard, start new game, AI-mode consent and cost with a mocked server), and a mutation check (removing the consent step is caught). Real Chrome with the production build in demo mode: 25 checks, including mobile (no sideways scrolling, cards stack, typing saves).

**Still needs a real key:** the quality of AI captions, how often they trigger "Verify" flags, and real costs.

**Free and local AI:** see [AI-PROVIDERS.md](AI-PROVIDERS.md).

## Implementation notes (Stage 6)
**Status:** built and tested. It makes no network requests: the export is built in the browser.

**Workspace (`/workspace`):** one post per photo group with photos, in an order the user can change.
- **Photos:** a post starts with all of its group's photos. Users can move a photo earlier or later, make it the cover (first), take it out, or add it back. Photos added to the group later appear at the end.
- **Caption:** the caption picked on the Captions page, editable here. Edits change that same caption, so both pages always agree. It uses the same counter, platform limits and "Verify before posting" checks.
- **Per post:** "Copy caption", "Download post", "Include in export", and "I’ve posted this".
- A post is exported only if it's included, has a non-empty caption and has at least one photo. Posts without a caption get a link to the Captions page.
- Saved under `workspace:v1`. Only the user's changes are stored (post order, photo order, removed photos, posted marks, last export time). Restored after reload; cleared by "Start new game".

**Export:** a ZIP named `GameDay <team> vs <opponent> <date>.zip`:
- one folder per post, `01 Game action/`, holding numbered photos (cover first) and `caption.txt`;
- `captions.txt` with every caption, the game, the export time and which photo version was used.
- Two photo choices:
  - **Original files** (default): exactly as uploaded. The notice says they can include camera and location data.
  - **Smaller copies:** the stored 1200 px JPEGs with that data removed.
- The ZIP writer (`src/lib/zip.ts`) is our own and adds no dependency. Files are stored uncompressed, since photos are already compressed, and names are UTF-8. It handles up to 4 GB and 65,535 files; larger exports get a clear error.

**Platform image guidance (official developer docs, checked 2026-12-12):**

| Platform | Images per post | Per image |
|---|---|---|
| Instagram | 20 | 8 MB, JPEG only |
| X | 20 | 5 MB; JPEG, PNG, GIF, WEBP |
| Threads | 20 | 8 MB; JPEG, PNG |
| TikTok | 35 | not stated |
| LinkedIn | 20 | JPEG, PNG, GIF |
| Facebook | not stated | not stated |

These are limits for publishing through each platform's API, and the apps may differ. So they are warnings, not blocks: too many photos, originals over the size limit, or originals in a format the platform doesn't accept. The warnings suggest the smaller copies, which are always JPEG.

**Tested:**
- ZIP writer: CRC-32, `unzip -t`, byte-exact contents, UTF-8 names, safe file names.
- App tests: empty states, posts from picked captions, reorder, cover, remove and restore, post order, restore after reload, caption editing, the size and format warnings, ZIP contents for originals and copies, switched-off posts, Dashboard, Start new game.
- Real Chrome with the production build (22 checks): a real download; `unzip -t`; originals byte-identical to the uploaded files; a GPS-tagged original keeps its metadata (as the notice says) while the smaller copies are JPEG at most 1200 px with no EXIF/GPS; `caption.txt` matches the screen; no network requests during export; mobile layout.
- Found and fixed: clearing the caption box removed the editor. An empty caption now stays editable and just isn't exported.
- Test-only: whole-workflow UI tests sometimes passed the 5-second per-test limit when every file ran in parallel. The limit is now 15 seconds, and 8 full runs in a row passed.


## Implementation notes (on-device AI, approved 2026-12-12)
- Originally an optional third way to organize (made the default on 2026-12-13, see below): "On-device AI (Free, Experimental)" on the Organize page. Full details and measurements are in [AI-PROVIDERS.md](AI-PROVIDERS.md#prototype-results-in-browser-clip).
- CLIP's image model runs in a Web Worker (WebAssembly, 4-bit weights, pinned revision). Text prompts are pre-computed. Only the resized analysis copies are classified, never the originals.
- A one-time notice (`device:notice:v1`) explains the 64 MB download, that photos stay on the device, the measured accuracy, and that it sorts only and can't recognize anyone.
- Progress shows the download, then photos. Stop keeps photos already sorted. Results are saved every 5 photos with source `device` and labeled "ON-DEVICE AI (experimental)".
- It never overwrites Claude results. "Organize N on this device" covers new photos and demo placeholders.
- Captions are unchanged: on-device results have no description, so captions use the game facts and the group.
- Build: `onnxruntime-web/webgpu` is aliased to its WebAssembly-only build, keeping every file under Cloudflare's 25 MiB limit. `scripts/check-asset-sizes.mjs` runs after every build.

**Tested:**
- Unit and app tests: classification math, the notice, no server calls, only copies are classified, Claude results kept, load failure, Stop.
- Real Chrome with the real model (18 checks): download size, accuracy 33/41, about 270 ms per photo, the cached second run, no POST requests or uploads (page and worker network both watched), Stop, mobile layout, no console errors.
- Found and fixed: the download total jumped around while small config files loaded, so progress now counts only the model file. Some tests clicked the button before it was enabled; they now wait for it.

## Implementation notes (Stage 7: hardening)
Full review and deployment checklist: [SECURITY.md](SECURITY.md).

- **Access code:** a Cloudflare secret, `ACCESS_CODE`, at least 12 characters, sent by the browser in `x-access-code`.
  - Without the code, the server answers in demo mode, even when an AI key is set. With a key but no valid code configured, AI is off for everyone.
  - Health reports `aiAvailable`, so the app can offer "Enter access code". A refused saved code is forgotten automatically.
- **Rate limits:** in-memory per Worker instance, approximate.
  - 5 wrong codes per 10 minutes per address, then a lockout.
  - 30 AI requests and 240 other requests per minute.
- **Other server checks:** requests from other websites are refused. API responses send `nosniff`.
- **Security headers:** `public/_headers` (CSP, frame, referrer and permissions policies).
  - The on-device AI's runtime is now loaded directly (`env.useWasmCache = false`), because the library's cache used a `blob:` script the policy blocks.
- **Photos:** the pixel size is read from the header and anything over 200 megapixels is refused before decoding.
- **Error recovery:**
  - An error boundary per page, plus one for the whole app.
  - A warning when the browser blocks saving.
  - A leave-page prompt while photos save or AI runs.
  - Photos are stored as bytes when the browser can't store Blobs (Safari Private Browsing).
- **Privacy:**
  - Notices corrected so they describe what the app does ("isn't asked to identify anyone", which mode sends what).
  - School media-policy reminder.
  - "Delete all GameDay Studio data from this device".
- **Accessibility:** faint text lightened to at least 4.5:1 contrast on every background; the danger button's text darkened.

**Tested:**
- Unit and app tests (148): access code, lockout, rate limits, cross-site refusal, constant-time comparison, limiter memory bound, header size parsing, the Blob-as-bytes fallback, delete-all, error boundary, storage warning, access-code UI.
- Chrome:
  - Stage 1–6 scripts plus Stage 4 with a mock AI server, the access code and a wrong code (26/26).
  - On-device AI under the CSP (18/18).
  - The pixel bomb is refused.
  - The lockout works in the real Worker runtime.
- axe-core (WCAG 2.2 AA) on every page, dialogs and mobile: 29/29, no issues.
- WebKit and Firefox (Playwright): the whole workflow, ZIP export, reload, on-device AI and phone width, with no CSP violations or console errors (34 checks).
- Found and fixed through this testing:
  - Safari private mode couldn't save photos.
  - The CSP blocked the on-device AI.
  - Low-contrast text.
  - A 5 px sideways scroll on the Dashboard in WebKit and Firefox.

## Implementation notes (on-device AI as the default organizer, 2026-12-13)
- Requested after testing the live site: on-device AI is now the main way to organize, and Demo Mode is a clearly labeled fallback.
- Organize page, before anything is sorted:
  - **On-device AI** is the first option, marked Recommended, with the main button "Organize on this device". It explains, next to the button, that a small model runs in the browser, photos aren't uploaded, and the first use downloads about 64 MB. The one-time notice with full details still appears before the first download.
  - **Demo Mode** is below it, labeled "Doesn't analyze photos", explaining that a placeholder rule places photos without looking at them.
  - In a browser that can't run the model (no Web Workers or WebAssembly), a note says so and Demo Mode becomes the main button.
- If the model can't load or run, the error offers **Try again** and **Use Demo Mode instead**.
- After sorting:
  - New photos are offered to on-device AI first ("Organize N on this device"), with "Use Demo Mode" beside it.
  - "Re-run" repeats the method that sorted most photos, after a confirmation.
  - An "Organizing method" panel offers both methods. Re-running in Demo Mode asks first, because it replaces the on-device groups.
- Unchanged: categories, manual moves (kept on re-run), undo, saved sessions, the Claude path (still behind the access code, off in production), privacy notices.

**Crowd classification:**
- The reported mistake was a crowd/atmosphere photo placed in Other.
- Cause: the on-device descriptions for Other ("an empty stadium or arena", "a photo of a venue with no people", signs) contradicted the app's own definitions. The category list and the AI prompt both put "the venue and atmosphere" under Crowd, and warm-ups, posed photos, details and travel under Other.
- Fix:
  - The descriptions now follow those definitions.
  - A group can have more than one prototype. Crowd has one for fans and one for the venue and atmosphere; Other has one for warm-ups, posed photos and travel, and one for close-up details. Each prototype is scored on its own, and a group takes its best score.
- Measured with the app's own classifier on 98 hand-labeled public photos (labels follow the app's definitions):
  - Overall: 62/98 (63%) before, 83/98 (85%) after.
  - Crowd: 30/53 → 50/53. Crowd placed in Other: 21 → 1.
  - Other groups: unchanged or better. Game action 14/21 → 15/21; bench 4/4, celebration 3/3, coaching 6/7 and other 5/10 all unchanged.
  - Photos of fans only (no venue-only shots): 26/30 → 28/30.
  - No photo that was right before is wrong now.
- Caveats:
  - The descriptions were chosen using these same 98 photos (39 of them were first kept aside, but they were also looked at before the final choice). The numbers are therefore optimistic for new photos.
  - Venue-only shots make up much of the crowd gain.
  - The photos are public, mostly professional ones, not the user's own game photos.
  - Weakest remaining area: warm-ups and posed photos (Other 5/10) often go to coaching, celebration or game action.
- Regression test: `src/lib/device/classify.test.ts` checks 12 real photos through stored model embeddings (numbers only, no images; public, freely licensed photos; no names). That includes three crowd photos that went to Other before, among them a tailgate crowd like the reported one. The test fails on the old descriptions and passes on the new ones.

## Implementation notes (final polish: captions and Instagram hand-off, 2026-12-13)
**Captions (demo templates and the AI prompt):**
- The date is no longer added to captions by default. It appears only for upcoming games, where the day and start time help ("Game time: Saturday, 7:00 PM").
- The four tones now differ in shape, not just wording:
  - Professional: what the photos show, the matchup and venue, then the score.
  - Energetic: a fan-facing hype line with no logistics.
  - Short: one line plus the matchup.
  - Storytelling: the moment first, then the setting, then how it ended.
- Each category has four phrasings per tone, so "new options" always changes every tone.
- The facts rule is unchanged: a test runs every template through the fact check.
- The AI prompt gained matching style rules (moment-focused, distinct tones, no date unless relevant).
- Fact-check fix: a sentence ending in a known name ("…at Hawk Arena. Final: …") no longer runs into the next sentence and gets flagged as an unknown name. Short abbreviations like "St." still join.

**Share to Instagram (workspace):**
- Each post card has **Share to Instagram**. It copies the caption at once and opens three steps: the caption, the photos and publishing.
- Photos:
  - **Share photos** opens the device's share menu, where Instagram or Save Images appear. It's shown only when the browser can share files.
  - **Save all photos** and a **Save** button for each photo download them, numbered in post order. The files follow the page's Originals or Smaller copies choice.
- The panel states that GameDay Studio can't post to Instagram and the user publishes the post themselves. There is no account connection and no API.
- The per-post and full ZIP downloads are unchanged, as the backup.

## Implementation notes (time-aware captions, 2026-12-13)
- Problem: the status defaults to "Not started", so a game that had already begun still got invitations ("Be there", "Game time: 8:00 AM").
- `src/lib/gameClock.ts` works out the status captions use:
  - **Final** and **In progress** are used as the user set them.
  - **Not started** becomes in progress once the start time has passed. With no start time, it becomes in progress once the game's date is over where it's played.
  - A game is never treated as final on its own.
- Times are read in the game's time zone:
  - Game Setup has a new optional **Time zone** next to Start time. The default is this device's zone; the choices are the US zones.
  - Daylight saving and date boundaries are handled with the built-in `Intl` API, with no library or service.
- The Captions page re-checks every 30 seconds.
  - Captions written before the start are flagged once the game starts: "The game has started since these captions were written…".
  - Game Setup shows a note when the start time has passed but the game is still marked Not started.
- Templates for a game in progress say the game is underway ("The game is underway.", "Game on."), with no invitation or start time. Scores appear only if they were entered while the game was marked In progress or Final.
- The AI caption prompt has the same rule for each status.
- Tests:
  - future start; started 30 minutes ago; marked final; a past start not marked final;
  - Eastern vs. Pacific at the same instant, a late game across midnight UTC, a game with no start time across time zones, and both daylight-saving change days;
  - wording for each state, and the Captions page with a past "Not started" game.
  - A real-browser check in a fixed time zone confirms all of this end to end.

## Implementation notes (Stage 8: deployment, demo only)
- Cloudflare Workers Builds connected to `taylee13232/gameday-studio`, production branch `main`, Workers Free plan.
- Build command `npm run build` (type check, Vite build, 25 MiB file check). Deploy command `npx cf deploy --prebuilt`, which deploys that exact build.
- Demo-only: `AI_MODE` is `'demo'` and no secrets are declared.
  - A secret declared with `bindings.secret()` must have a value or the deploy fails, and there's no optional form.
  - The local mock-AI browser test now adds the two secret declarations and `AI_MODE: 'auto'` temporarily, along with the mock address.
