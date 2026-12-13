// Precomputes CLIP text embeddings for the on-device organizer.
//
// The browser only needs CLIP's image half. The text half (64+ MB) is used here,
// once, to turn the fixed descriptions below into vectors that are committed
// to src/lib/device/clipPrompts.json. Rerun after changing any description:
//   node scripts/clip-prompts.mjs
// Downloads the model from Hugging Face on first run (free, about 250 MB).
import { AutoTokenizer, CLIPTextModelWithProjection } from '@huggingface/transformers'
import { writeFileSync } from 'node:fs'

export const MODEL = 'Xenova/clip-vit-base-patch32'
export const REVISION = '6b7c523703ae26e39be4b03774966f8571c7f523'

// Descriptions of what is happening, never who. No names, numbers or teams.
// They follow the category definitions in shared/analysis.ts and the AI prompt
// (worker/ai/claude.ts): crowd covers fans AND the venue and atmosphere; other
// is warm-ups, posed photos, details and travel.
// A key like 'crowd#venue' is a second prototype for the same group (see
// labelOf in src/lib/device/classify.ts): fans and empty-venue shots look very
// different, and one averaged vector for both matched neither well.
// Measured on a labeled set of public photos before changing these; see
// docs/PLAN.md (On-device AI accuracy).
const SETS = {
  category: {
    'game-action': ['a sports photo of athletes playing a game', 'players competing for the ball during a game', 'an athlete shooting, passing or jumping in a game', 'a player in action during a match'],
    celebration: ['athletes celebrating together', 'players hugging and cheering after scoring', 'a team celebrating a victory with raised arms', 'an athlete celebrating with joy'],
    coaching: ['a coach giving instructions to players', 'a team huddle during a timeout', 'coaches standing on the sideline', 'a coach talking to the team'],
    bench: ['substitute players sitting on the bench', 'players sitting on the sideline bench watching', 'a player sitting and watching the game', 'teammates reacting from the bench'],
    crowd: ['fans cheering in the stands', 'a crowd of spectators watching a game', 'the student section cheering at a game', 'spectators sitting in the bleachers', 'a packed stadium full of fans'],
    'crowd#venue': ['a wide view of a stadium or arena', 'the outside of a stadium or arena', 'fans gathering outside a stadium on game day'],
    other: ['athletes warming up before a game', 'a posed team photo', 'a close-up of a trophy, ball or other detail', 'a team bus or travel to a game'],
    'other#detail': ['a close-up of a sign, plaque or trophy', 'a close-up of a ball, shoes or equipment'],
  },
  shotType: {
    wide: ['a wide shot showing the whole field or court', 'a wide view of a sports venue'],
    medium: ['a medium shot of a few people from the waist up', 'a photo of a small group at medium distance'],
    'close-up': ['a close-up photo of one person', 'a tight close-up of a face or hands'],
  },
  setting: {
    'playing-area': ['the playing field or court during a game', 'athletes on the field of play'],
    sideline: ['the sideline next to the field', 'people standing along the sideline'],
    bench: ['the team bench area', 'players seated on a team bench'],
    stands: ['the spectator stands and bleachers', 'rows of seats with fans'],
    other: ['a place away from the playing area', 'a hallway, entrance or outside a venue'],
  },
  groupSize: {
    one: ['a photo of one person', 'a single person alone'],
    few: ['a photo of two to five people', 'a small group of people'],
    many: ['a photo of a large group of people', 'a big crowd of people'],
  },
}

const norm = (v) => {
  const n = Math.hypot(...v)
  return v.map((x) => x / n)
}

const tok = await AutoTokenizer.from_pretrained(MODEL, { revision: REVISION })
const text = await CLIPTextModelWithProjection.from_pretrained(MODEL, { revision: REVISION, dtype: 'fp32' })
const out = { model: MODEL, revision: REVISION, sets: {} }
for (const [set, labels] of Object.entries(SETS)) {
  out.sets[set] = {}
  for (const [label, prompts] of Object.entries(labels)) {
    const { text_embeds } = await text(tok(prompts, { padding: true, truncation: true }))
    const rows = text_embeds.tolist().map(norm)
    const mean = norm(rows[0].map((_, i) => rows.reduce((s, r) => s + r[i], 0) / rows.length))
    out.sets[set][label] = mean.map((x) => Math.round(x * 1e5) / 1e5)
  }
}
writeFileSync(new URL('../src/lib/device/clipPrompts.json', import.meta.url), JSON.stringify(out) + '\n')
console.log('wrote', Object.entries(out.sets).map(([k, v]) => `${k}: ${Object.keys(v).length}`).join(', '))
