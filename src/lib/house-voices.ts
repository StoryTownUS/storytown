/* THE house voice list (S24, owner 2026-11-16: "the same list Muybridge uses — one list"). Moved here unchanged from
   components/vpb/SegmentSettings.tsx so the Muybridge voice shot AND the Story Bible character card read ONE list.
   ElevenLabs names = fal-ai/elevenlabs/tts/eleven-v3's `voice` input (fal schema examples + its default Rachel,
   re-checked 2026-11-16: https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/elevenlabs/tts/eleven-v3).
   That schema has NO style / tone input → a tone note in the script is never sent (lib/line-reads.ts spokenWords). */

/** The 20 ElevenLabs voices fal offers (fal-ai/elevenlabs/tts/eleven-v3 schema, 2026-10-18) + its default. */
export const ELEVEN_VOICES = ['Rachel', 'Aria', 'Roger', 'Sarah', 'Laura', 'Charlie', 'George', 'Callum', 'River', 'Liam', 'Charlotte', 'Alice', 'Matilda', 'Will', 'Jessica', 'Eric', 'Chris', 'Brian', 'Daniel', 'Lily', 'Bill'];
/** GPT-4o mini TTS's 13 built-in voices, verbatim from OpenAI's text-to-speech guide (2026-11-24):
 *  https://developers.openai.com/api/docs/guides/text-to-speech#voice-options ("For best quality, we recommend marin or cedar"). */
export const OPENAI_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse', 'marin', 'cedar'];
/** Accent + character per voice. ElevenLabs = their own voice-library labels; OpenAI doesn't publish accents —
 *  these are how they sound (American English unless noted). */
export const VOICE_ACCENT: Record<string, string> = {
    Rachel: 'American · calm woman', Aria: 'American · expressive woman', Roger: 'American · confident man',
    Sarah: 'American · soft woman', Laura: 'American · upbeat woman', Charlie: 'Australian · casual man',
    George: 'British · warm man', Callum: 'Transatlantic · intense man', River: 'American · neutral',
    Liam: 'American · young man', Charlotte: 'Swedish · smooth woman', Alice: 'British · confident woman',
    Matilda: 'American · friendly woman', Will: 'American · friendly man', Jessica: 'American · expressive woman',
    Eric: 'American · friendly man', Chris: 'American · casual man', Brian: 'American · deep man',
    Daniel: 'British · newsreader man', Lily: 'British · warm woman', Bill: 'American · older man',
    alloy: 'American · neutral', ash: 'American · warm man', coral: 'American · bright woman', echo: 'American · calm man',
    fable: 'British · storyteller', onyx: 'American · deep man', nova: 'American · bright woman',
    sage: 'American · calm woman', shimmer: 'American · soft woman',
};

/** The house voice engine for character voices: ElevenLabs Eleven v3 via fal (the grid cell; sound-cell SOUND_WIRES). */
export const HOUSE_VOICE_CELL = 'fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3';

/** A house voice name, matched loosely ("aria" → "Aria"), or null. */
export function houseVoice(v: unknown): string | null {
    const s = String(v ?? '').trim().toLowerCase();
    return ELEVEN_VOICES.find((x) => x.toLowerCase() === s) ?? null;
}
