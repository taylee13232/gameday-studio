# Free and local AI options for GameDay Studio

Researched 2026-12-12 from each provider's official documentation (sources at the end). Prices and free limits change often, so check them again before switching. Items marked **unverified** could not be confirmed in official docs.

**Question:** can a genuinely free AI vision service, or a model that runs locally, replace the paid Anthropic integration without buying credits?

**Short answer:** yes, partly.
- **For grouping photos**, a model running **in the user's browser** (CLIP) costs nothing, and photos never leave the device. It sorts photos into our six groups and can measure how similar two photos look. It can't write descriptions.
- **For a hosted model**, **Cloudflare Workers AI** has a daily free allowance and runs inside our existing Cloudflare setup with no extra API key. Whether that allowance is enough per game has to be measured first.
- **For captions**, the current templates are already free and can only use the user's own facts. AI would mainly make captions mention what's in the photos.

**Update (approved and built):** the in-browser CLIP mode now exists as an optional, experimental "On-device AI" option on the Organize page. Results are under [Prototype results](#prototype-results-in-browser-clip). Demo mode and the Claude integration are unchanged. Workers AI is still only researched; it will be measured in Stage 8 with one non-sensitive test image, after confirming the test stays within the free allowance.

## What GameDay Studio needs from AI

1. **Group photos** into game action, celebrations, coaching, bench, crowd and other, and put look-alike shots together. This is the core need.
2. **Short neutral descriptions** of each photo ("a player shoots over a defender"). These are optional and only make captions richer.
3. **Never identify athletes.** Prefer setups where photos of students go to as few companies as possible, and none that train on them.
4. **Zero cost** unless you approve spending.

## Options compared

| Option | Cost | Where photos go | Fits our needs | Main catch |
|---|---|---|---|---|
| **In-browser CLIP** (Transformers.js, `Xenova/clip-vit-base-patch32`, MIT license) | Free | Nowhere. Runs on the user's device | Grouping and similarity: good fit. Descriptions: no | One-time model download (size **unverified**); slower on older phones; accuracy on sports photos must be tested |
| **Cloudflare Workers AI** (vision models such as `llama-3.2-11b-vision-instruct`, `mistral-small-3.1-24b`, `llama-4-scout`) | 10,000 "Neurons" a day free (resets 00:00 UTC). Beyond that needs a paid Workers plan | Cloudflare, which already hosts the app. Not used for training, not retained | Grouping and descriptions: yes. Captions: yes (text models) | Neurons per photo unknown until measured. Llama vision models need their license accepted once |
| **Claude Haiku 5.5** (current, built) | About $0.024 per 100 photos; $5 minimum credit purchase | Anthropic. Deleted within 30 days; not used for training by default | Best expected quality; fully built and tested with mocks | Costs money; needs an account and credits |
| Google Gemini API, free tier | Free within rate limits | Google. **Free-tier data is used to improve Google's products and may be read by human reviewers** | Technically yes | **Not suitable** for photos of student athletes. Also: users must be 18+, and EEA/UK use needs the paid tier |
| Groq (vision model `qwen3.8-27b`) | Free plan exists; limits and card requirement **unverified** | Groq. No retention by default | Probably | Another company and account; free limits unconfirmed |
| OpenRouter free models | 50 requests/day (1,000 after buying $10 of credit) | Varies by underlying provider; logging policy for free models **unverified** | Unclear which free models take images | Too small and too unclear |
| Ollama (llava, llama3.2-vision, gemma3, qwen2.5vl, moondream) | Free | The computer running Ollama | Good for a developer's own testing | A website on Cloudflare **can't reach** a model on the user's computer, so it can't serve real users |
| WebLLM (in browser) | Free | User's device | No vision models listed | Text only |
| GitHub Models | n/a | n/a | n/a | Retired July 30, 2026 |
| Hugging Face Inference Providers | No free credits found | n/a | n/a | Pay as you go |
| Mistral API | No free plan found | n/a | n/a | Paid |

## The two realistic free options

### 1. In-browser CLIP ("on-device AI")
CLIP compares a photo with short text labels, such as "a photo of fans cheering in the stands" or "a coach talking to players". It picks the closest label without any training. This is called zero-shot classification. The same model also turns each photo into a list of numbers (an embedding), and photos with similar numbers look alike. That gives better look-alike grouping than our current attribute sort.

- **Privacy:** the strongest possible. Photos are never uploaded, and CLIP can't name people.
- **Cost:** none. The model is downloaded once from Hugging Face's CDN and then cached by the browser.
- **Limits:**
  - No sentences, so captions stay template-based. That is actually the safest choice for accuracy.
  - First use needs a download (size not yet measured).
  - Phones without WebGPU use a slower fallback.
  - Accuracy on our six categories is unknown.
- **Effort:** moderate. It would be a third mode next to demo and Claude, using the existing grouping interface. The Organize page, consent notice and tests need small changes.
- **How to decide:** a free experiment on about 30 real game photos. Measure accuracy per category, download size, and time per photo on a laptop and a phone.

### 2. Cloudflare Workers AI
- **Fit:** the Worker calls `env.AI.run(model, …)`. There's no API key to store and no new company, since Cloudflare already hosts the app. Our provider interface (`worker/ai/provider.ts`) was built so a second provider can be added without touching the app.
- **Free allowance:** 10,000 Neurons a day for the whole account. Llama 3.2 11B Vision is listed at 4,410 Neurons per million input tokens, but the docs don't say how many tokens one image uses. The real number of photos per day must be measured (one test photo, then check the dashboard).
- **Quality:** these are smaller open models than Claude. Expect usable categories and plainer descriptions. Our existing safeguards still apply: jersey-number filtering, "describe what, never who", and schema checks.
- **Requirements:**
  - Turning on Workers AI for the Cloudflare account. That counts as "connecting Cloudflare", which needs your approval.
  - Accepting the Llama license once, or choosing a non-Llama model.
- **When the daily allowance runs out:** the app would need to stop and say so. Continuing would need a paid plan, which we won't use without asking.

## Recommendation

1. **Keep Claude as an optional "best quality" mode,** off until you decide to buy credits. Nothing more needs building for it.
2. **Prototype in-browser CLIP next** as a free "On-device AI" mode for grouping. It fits our privacy rules best and never costs anything. If accuracy is acceptable, it can be the default instead of demo mode, and captions stay template-based and fact-safe.
3. **Measure Workers AI** (one photo, free) when Cloudflare is connected for deployment in Stage 8. If the daily allowance covers a typical game (30–100 photos), add it as a free hosted option that also writes descriptions and AI captions.
4. **Don't use** the Gemini free tier (training and human review of photos), OpenRouter free models (unclear logging, tiny limits), or Ollama for real users (it can't be reached from a hosted site).

## Decisions (made 2026-12-12)

- In-browser CLIP prototype: **approved and built** (below).
- Workers AI: **approved for Stage 8**, one non-sensitive test image, only after confirming the test is inside the free allowance. No real student-athlete photos.

## Prototype results: in-browser CLIP

> **Update 2026-12-13:** on-device AI is now the default organizer. The category descriptions were aligned with the app's definitions (venue and atmosphere count as Crowd) and a group can have several prototypes. On a 98-photo labeled set: 62/98 (63%) before, 83/98 (85%) after; crowd placed in Other dropped from 21 to 1. The prompts were chosen using these photos, so expect lower on new ones. Details in [PLAN.md](PLAN.md).

**What was built**
- Model: `Xenova/clip-vit-base-patch32` (MIT), image half only, 4-bit weights (`q4`), pinned to one revision. Library: Transformers.js 4.3.2 (Apache-2.0).
- The text side of CLIP isn't shipped. The label prompts are turned into embeddings ahead of time by `scripts/clip-prompts.mjs`, which writes `src/lib/device/clipPrompts.json` (73 KB). The browser only runs the image model.
- The model runs in a Web Worker using WebAssembly. The WebAssembly runtime (14 MB) is served by the app itself. WebGPU isn't used, because its runtime file (27 MB) is over Cloudflare's 25 MiB per-file limit. `npm run build` now fails if any file exceeds that limit.
- Each photo gets a group plus shot type, setting and group size. It gets no description: CLIP can't write sentences.

**Measured** (on a MacBook, headless Chrome, production build)

| Check | Result |
|---|---|
| Accuracy, 41 hand-labeled test photos | 33 of 41 (80%), the same in Chrome as in Node (first prompts; see the update below) |
| Model download, first use | 63.7 MB from Hugging Face, then cached |
| Time per photo | about 270 ms (single thread) |
| 41 photos, first use, including download | about 13 s |
| 41 photos, model cached | about 11 s |
| Data sent anywhere | none: only GET requests, to this app and Hugging Face's model files |

Earlier comparison in Node across weight formats: 8-bit 33/41, 4-bit 33/41, bnb4 34/41, 16-bit 32/41. 4-bit was chosen as the smallest download without losing accuracy.

**Typical mistakes:** busy game action sometimes reads as a celebration, fans near a bench read as bench, and empty stadiums or signs (labeled "other") read as crowd.

**Test photos:** freely licensed Wikimedia Commons photos of adult and professional athletes, kept on the development machine only and never committed. No student-athlete photos were used.

**Not yet tested:** phones and tablets, Safari, Firefox, and real game photos from our own events. Speed on older phones will be slower.

**Where it stands:** it's offered as an experimental option, with a notice before first use. It doesn't replace demo mode as the default, and it never overwrites Claude results. Making it the default is a decision for later, once it has been tried on real game photos and on phones.

## Sources (official, checked 2026-12-12)

- Cloudflare Workers AI: [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [models](https://developers.cloudflare.com/workers-ai/models/), [Llama 3.2 11B Vision](https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/), [privacy](https://developers.cloudflare.com/workers-ai/privacy/)
- Google Gemini API: [pricing](https://ai.google.dev/gemini-api/docs/pricing), [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [terms](https://ai.google.dev/gemini-api/terms)
- Groq: [vision](https://console.groq.com/docs/vision), [rate limits](https://console.groq.com/docs/rate-limits), [your data](https://console.groq.com/docs/your-data)
- OpenRouter: [limits](https://openrouter.ai/docs/api-reference/limits)
- GitHub Models: [prototyping with AI models](https://docs.github.com/en/github-models/use-github-models/prototyping-with-ai-models)
- Hugging Face: [Inference Providers pricing](https://huggingface.co/docs/inference-providers/pricing), [Transformers.js](https://huggingface.co/docs/transformers.js/index), [WebGPU guide](https://huggingface.co/docs/transformers.js/guides/webgpu), [CLIP model card](https://huggingface.co/Xenova/clip-vit-base-patch32)
- Mistral: [pricing](https://docs.mistral.ai/inference/pricing), [models](https://docs.mistral.ai/models), [image analysis](https://docs.mistral.ai/inference/quickstarts/analyze-an-image)
- Ollama: [model library](https://ollama.com/library)
- WebLLM: [repository](https://github.com/mlc-ai/web-llm)
- Anthropic pricing and data policy: see [PLAN.md](PLAN.md), Stage 4 notes.
