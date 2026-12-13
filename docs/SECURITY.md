# Security and privacy review (Stage 7)

Reviewed 2026-12-12, before any public deployment. Covers the server (Cloudflare Worker), the browser app, photo handling, and stored data.

## Summary

| Area | Status |
|---|---|
| Paid AI can't be used by strangers | **Protected**: shared access code, checked on the server |
| Guessing the access code | **Limited**: 5 wrong codes per 10 minutes per network address, then a lockout |
| Request flooding | **Limited** (approximate): 30 AI and 240 other requests per minute per address |
| Requests from other websites | **Refused** (Origin / Sec-Fetch-Site check) |
| Secrets in code or Git history | **None found** (`.dev.vars` and `.env*` are ignored; history scanned) |
| Dependencies | `npm audit`: 0 known vulnerabilities |
| Browser hardening | Content-Security-Policy and security headers on every page |
| Unsafe photo files | Type, size and pixel-count checks; never shown as HTML |
| Hard spending limit | **Still needed before buying credits**: a monthly spend limit in the Claude Console (see checklist) |

## Paid AI protection

**Access code.** The server runs Claude only when a request carries the right code in the `x-access-code` header. Everyone else gets demo mode, which costs nothing.
- The code is a Cloudflare secret (`ACCESS_CODE`), like the API key. It's never in code, and the server never sends it back.
- If the API key is set but `ACCESS_CODE` is missing or shorter than 12 characters, AI stays **off for everyone** (fail-safe). The server logs `ai-locked` once.
- Codes are compared in constant time: both sides are hashed with SHA-256, then compared byte by byte.
- In the app, "Enter access code" in the AI status card unlocks AI on that device. The code is saved on the device until "Forget access code" or "Delete all data".
- If the code is changed on the server, devices with the old code are told so, forget it, and fall back to demo mode.

**Rate limits** (`worker/security.ts`):

| What | Limit |
|---|---|
| Wrong access codes | 5 per 10 minutes per address, then all codes refused for the rest of the window |
| AI requests (with the code) | 30 per minute per address (each is up to 10 photos or one caption group) |
| Demo requests and health checks | 240 per minute per address |

Counts are kept in each Worker instance's memory. Cloudflare runs many instances, so the limits are approximate: they slow abuse down, but they don't guarantee a total.
- Cloudflare's Rate Limiting binding would be steadier. Its docs don't say whether it's free, so it isn't used. The code can switch to it later if it's confirmed free.

**Cost caps that were already in place:**
- At most 10 photos per request, each at most 1200 px and 2 MB, JPEG only.
- Requests whose worst-case cost is too high are refused before any AI call.
- Output length is capped.
- `AI_MODE=demo` is an off switch.

**The real money limit** is outside the app. Before buying credits:
- set a **monthly spend limit** in the Claude Console;
- buy the smallest credit amount ($5 minimum, no auto-reload).

Then the most anyone could ever spend is what's prepaid.

## Server

- Only `/api/*` runs code; everything else is static files.
- Every route checks the method, content type and body size (64 KB JSON, about 20 MB for 10 photos), then validates every field.
- Photo copies sent to the AI are checked to be real JPEGs at most 1200 px, measured from the file, not taken from the browser's claim.
- The test-only mock address (`ANTHROPIC_BASE_URL`) is ignored unless it points to localhost, and it isn't in the committed config.
- API responses send `no-store` and `nosniff`.
- Errors return short fixed messages. The API key never appears in any response, which is tested.

## Browser app

**Security headers** (`public/_headers`):
- **Content-Security-Policy**:
  - Scripts only from this site; `wasm-unsafe-eval` only so the on-device AI can run WebAssembly.
  - Network access only to this site and Hugging Face (model files).
  - No plugins, and the site can't be framed by others.
- **Other headers**: `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a `Permissions-Policy` turning off camera, microphone, location and payments, and `Cross-Origin-Opener-Policy`.
- **Checked in practice**: the whole workflow runs in Chrome, WebKit (Safari's engine) and Firefox with no policy violations.
- **XSS**: the app doesn't use `innerHTML`, `dangerouslySetInnerHTML` or `eval`. Captions, file names and AI text are shown as plain text by React.

## Photo handling

- **Accepted files**: JPEG, PNG, WebP and HEIC only; at most 50 MB each and 200 per game.
- **Before decoding**: the pixel size is read from the file header, and anything over 200 megapixels is refused. A tiny file claiming 50,000 × 50,000 pixels is refused instantly; tested in Chrome.
- **Other files**: anything the browser can't decode (for example, a text file renamed `.jpg`) is refused with a message.
- **Re-drawing**: photos are redrawn on a canvas to make the smaller copies. This removes all hidden metadata (EXIF), including GPS.
- **Originals**: kept unchanged on the device. They're exported only when the user chooses "originals", and the app explains that originals keep their metadata.
- **ZIP export**: file names are made safe (no paths or control characters), and the ZIP is built in the browser.

## Privacy and data handling

**Where photos go:**

| Mode | Where photos go |
|---|---|
| Demo | Nowhere. Only photo sizes go to our server, which makes placeholder groups |
| On-device AI | Nowhere. The model is downloaded from Hugging Face; photos stay in the browser |
| Claude AI | Resized copies (no metadata) to Anthropic, only after the user agrees and only with the access code |

- **What the AI is told**: describe what is happening, never who. Jersey numbers are removed from its text. The app makes no attempt to identify anyone. Notices say "isn't asked to identify anyone" rather than promising the AI never could.
- **Consent**: the agreement is versioned, so a changed notice is asked again, and it can be withdrawn in "AI cost and privacy".
- **Our server**: stores nothing. Requests pass through to Anthropic. Anthropic's API data policy (30-day deletion by default, no training by default) is linked in the notice.
- **Data on the device**: the game, photos, groups, captions and posts, plus the AI agreement, cost history, access code and the cached on-device model.
  - "Start new game" clears the game data.
  - "Delete all GameDay Studio data from this device" (Dashboard) clears everything, including the cached model.

## Recovering from problems

- **A screen crashes**: the app shows a recovery message ("your work is saved on this device") with Reload, instead of a blank page. The rest of the app keeps working.
- **The browser blocks saving** (some private windows): a warning says work will be lost when the page closes.
- **Safari Private Browsing**: it can't store photo files (Blobs) in IndexedDB. Photos are saved as raw bytes instead and read back as photos. Found and fixed in Stage 7 with WebKit testing.
- **Leaving mid-task**: while photos are being saved or AI is running, leaving the page asks for confirmation first.
- **Already handled before Stage 7**: autosave on every change and when the page is hidden, all-or-nothing photo saves, partial AI results kept, Stop buttons, and persistent storage requested.

## Before deployment (checklist)

1. Choose a long random access code (at least 12 characters, ideally 20 or more). Share it only with staff.
2. On Cloudflare (approved for Stage 8), connect the GitHub repository on the free Workers plan.
   - The first deployment is demo-only: `AI_MODE` is `'demo'` and no secrets are declared.
   - Switching AI on later is a separate, approved step:
     1. Set the `ANTHROPIC_API_KEY` and `ACCESS_CODE` secret values in the dashboard (the key only after you decide to buy credits).
     2. Declare both in `cloudflare.config.ts`.
     3. Set `AI_MODE` to `'auto'`.
   - A declared secret without a value makes the deploy fail, which is also a safety net.
3. Before buying credits, set the monthly spend limit in the Claude Console.
4. After deploying: check the security headers on the live site, check that `/api/health` reports demo mode without the code, and run the browser checks against the live address.

## Known limits

- The rate limits are per Worker instance, not global.
- A determined attacker with many network addresses could still guess codes slowly. A long random code makes that impractical.
- The access code is shared, not per person, so there are no individual accounts or audit trail. That's enough for a small communications team, not for public sign-ups.
- Saved work on a shared computer is readable by anyone using that browser profile. The Dashboard explains how to delete it.
- Not tested on physical phones or real Safari, only on WebKit and phone-sized windows. Real iPhone and Android testing is still needed.
