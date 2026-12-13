/** Shared facts about the on-device model, for the worker and the app's notices. */
export const DEVICE_MODEL_NAME = 'OpenAI CLIP ViT-B/32, 4-bit'
export const DEVICE_MODEL_DTYPE = 'q4'
/** Approximate one-time download, from the Hugging Face file listing (2026-12-12). */
export const DEVICE_MODEL_DOWNLOAD_MB = 64
/**
 * Share of photos placed in the right group in our 98-photo test of public sports
 * photos (2026-12-13; see docs/AI-PROVIDERS.md). The prompts were chosen using
 * these same photos, so new photos will likely score lower.
 */
export const DEVICE_TEST_ACCURACY = '83 of 98 (85%)'
export const DEVICE_MODEL_PAGE = 'https://huggingface.co/Xenova/clip-vit-base-patch32'
