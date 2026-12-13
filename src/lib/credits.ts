/**
 * Credits for the free models and libraries that run inside Story Town (shown at /credits).
 * Each in-browser AI tool adds its model here (Job 43 Object selection first; Jobs 44+ follow the same shape).
 */
import { MAKER_GUIDE_PAGES } from '@/lib/maker-guides/pages';
export interface Credit {
    what: string;
    usedFor: string;
    by: string;
    licence: string;
    link: string;
}

export const CREDITS: Credit[] = [
    {
        what: 'SAM 2.1 Hiera Base+ (Segment Anything Model 2.1)',
        usedFor: 'Image editor → Object selection (runs on your computer; the picture never leaves it)',
        by: 'Meta AI (FAIR) — ONNX export by onnx-community',
        licence: 'Apache-2.0',
        link: 'https://github.com/facebookresearch/sam2',
    },
    {
        what: 'LaMa — Resolution-robust Large Mask Inpainting (big-lama)',
        usedFor: 'Image editor → Remove (runs on your computer; the picture never leaves it)',
        by: 'Samsung AI Center Moscow (Suvorov et al.) — ONNX export by Carve',
        licence: 'Apache-2.0',
        link: 'https://github.com/advimman/lama',
    },
    {
        what: 'BiRefNet lite — Bilateral Reference for High-Resolution Dichotomous Image Segmentation',
        usedFor: 'Image editor → Cut out / Remove background, “Free (on this computer)” (the picture never leaves it)',
        by: 'Zheng Peng et al. — ONNX export by onnx-community',
        licence: 'MIT',
        link: 'https://github.com/ZhengPeng7/BiRefNet',
    },
    {
        what: 'Depth Anything V2 Small',
        usedFor: 'Image editor → Depth (Depth blur, Depth → selection; runs on your computer; the picture never leaves it)',
        by: 'Lihe Yang, Bingyi Kang et al. (HKU / TikTok) — ONNX export by onnx-community',
        licence: 'Apache-2.0',
        link: 'https://github.com/DepthAnything/Depth-Anything-V2',
    },
    {
        what: 'Transformers.js',
        usedFor: 'Running the in-browser AI models',
        by: 'Hugging Face',
        licence: 'Apache-2.0',
        link: 'https://github.com/huggingface/transformers.js',
    },
    {
        what: 'ONNX Runtime Web',
        usedFor: 'The engine under Transformers.js and Remove (WebGPU / WebAssembly)',
        by: 'Microsoft',
        licence: 'MIT',
        link: 'https://github.com/microsoft/onnxruntime',
    },
    {
        what: 'Universal Animation Library (Standard) — the jointed mannequin and its 45 movements',
        usedFor: 'Movements for previs: each person\'s Action in a shot, played by the mannequin in the 3D room (file in public/motion, used unchanged); the same mannequin, re-proportioned by bone scales, is every body kind (adult, woman, teen, child, toddler, big, small creature); Play matches each walk clip\'s speed to the floor from the clip\'s own measured foot speed',
        by: 'Quaternius',
        licence: 'CC0 1.0',
        link: 'https://quaternius.com/packs/universalanimationlibrary.html',
    },
];


/* ── The full thank-you page (owner, 2026-11-05: "we have to be grateful to all those people, all of them").
   RULE: whenever we borrow code, use a model, or learn a pattern from someone, they go here in the same job. ── */

export interface Thanks {
    who: string;
    /** what it is / what they did for us, in plain words */
    note: string;
    licence?: string;
    link: string;
}

export const CREDITS_INTRO =
    'Storyi is possible because of the people below. We learned from them, we build on their work, and we are grateful.';

/** Licence 3.D (owner 2026-11-27): shown on /credits and the personal copy's first-launch screen. */
export const MUST_STAY_LINE =
    'The Story Town name, these credits, the licence and the Story Town sign-in must stay in every copy of Story Town.';

/** Open-source software the app is built on (licences read from each package, 2026-11-05). */
export const OPEN_SOURCE: Thanks[] = [
    { who: 'LTX Desktop, by Lightricks', note: 'Muybridge’s timeline and editor began from their open-source video app. Thank you to the LTX team', licence: 'Apache-2.0', link: 'https://github.com/Lightricks/LTX-Desktop' },
    { who: 'LTX Trainer, by Lightricks', note: 'The Training Studio runs their trainer on your GPU, with their settings, their caption instructions, their resume and their own progress hooks (what the Training page shows live)', licence: 'Apache-2.0', link: 'https://github.com/Lightricks/LTX-2/tree/main/packages/ltx-trainer' },
    { who: 'Langfuse, by ClickHouse, Inc.', note: 'The owner’s Run map (Observability) is their open-source trace graph and timeline, copied unchanged where it could be (src/vendor/langfuse, commit 9f1f9a6; never their ee/ code)', licence: 'MIT', link: 'https://github.com/langfuse/langfuse' },
    { who: 'elkjs (Eclipse Layout Kernel), by Kiel University and the Eclipse ELK team', note: 'Lays out the boxes and arrows of the Run map (used unmodified)', licence: 'EPL-2.0', link: 'https://github.com/kieler/elkjs' },
    { who: 'd3-zoom and d3-selection, by Mike Bostock', note: 'Pan and zoom on the Run map', licence: 'ISC', link: 'https://github.com/d3/d3-zoom' },
    { who: 'Next.js', note: 'The framework the whole app and website run on, by Vercel', licence: 'MIT', link: 'https://github.com/vercel/next.js' },
    { who: 'React', note: 'The building blocks of every screen, by Meta', licence: 'MIT', link: 'https://github.com/facebook/react' },
    { who: 'Supabase', note: 'Sign-in, the cloud database and storage for your projects', licence: 'MIT', link: 'https://github.com/supabase/supabase-js' },
    { who: 'undici, by Matteo Collina and the Undici contributors (Node.js’s built-in fetch)', note: 'When the server’s connection to the cloud dies, it is replaced with a fresh one the way undici’s own setGlobalDispatcher does it (lib/global.js) — so no cost record waits for a restart', licence: 'MIT', link: 'https://github.com/nodejs/undici/blob/main/lib/global.js' },
    { who: 'Supabase OAuth 2.1 Server + UI Library “OAuth consent” block', note: '“Sign in with Story Town” for the personal copy: their sign-in server and their consent page, copied as they wrote it', licence: 'Apache-2.0', link: 'https://supabase.com/ui/docs/nextjs/oauth-consent' },
    { who: 'FFmpeg (ffmpeg.wasm)', note: 'Video and sound processing right in your browser — including the see-through copy of a cut-out (its alphamerge filter), a cut-out\'s grayscale matte (alphaextract), the Merge card\'s ProRes 422 HQ export master (prores_ks) and its Remove green spill + screen edge shrink (FFmpeg\'s own despill and erosion filters, at FFmpeg\'s default settings — ffmpeg.org/ffmpeg-filters.html#despill), and the 3D room\'s Print: each previs take (and its Motion guide) recorded to an H.264 MP4 (libx264), and a Change it take centre-cropped + scaled back to its shot\'s pixels (crop / scale filters)', licence: 'MIT (wrapper) · GPL-2.0-or-later (FFmpeg core)', link: 'https://github.com/ffmpegwasm/ffmpeg.wasm' },
    { who: 'Mediabunny', note: 'Reading and writing video files in the browser — and the timeline picture the AD looks at, see-through layers included', licence: 'MPL-2.0', link: 'https://github.com/Vanilagy/mediabunny' },
    { who: 'Slate', note: 'The engine under the screenplay editor', licence: 'MIT', link: 'https://github.com/ianstormtaylor/slate' },
    { who: 'Fountain.js', note: 'Reading screenplays written in Fountain', licence: 'MIT', link: 'https://github.com/jonnygreenwald/fountain-js' },
    { who: 'Three.js', note: '3D for blocking and camera views', licence: 'MIT', link: 'https://github.com/mrdoob/three.js' },
    { who: 'Okabe–Ito colour-blind-safe palette (Masataka Okabe & Kei Ito) + Paul Tol\'s olive', note: 'Each person\'s own colour in Blocking and in the 3D set (values copied as published)', licence: 'free to use (published colour values)', link: 'https://jfly.uni-koeln.de/color/' },
    { who: 'three.js GLTFLoader, SkeletonUtils and AnimationMixer', note: 'Reading a 3D set\'s room shape so walls hide the stand-ins in "See it in the room", and the mannequin + its movements (one skeleton per person); Play in the room sets each person\'s movement to the shot\'s moment with AnimationMixer.setTime', licence: 'MIT', link: 'https://github.com/mrdoob/three.js/blob/dev/examples/jsm/loaders/GLTFLoader.js' },
    { who: 'React Three Fiber and Drei (Poimandres)', note: '3D inside React', licence: 'MIT', link: 'https://github.com/pmndrs/react-three-fiber' },
    { who: 'camera-controls', note: 'Moving the 3D camera', licence: 'MIT', link: 'https://github.com/yomotsu/camera-controls' },
    { who: 'Spark', note: 'Showing 3D worlds (Gaussian splats) — and walking inside a location\'s 3D set with its own SparkControls (W A S D, drag to look)', licence: 'MIT', link: 'https://github.com/sparkjs-dev/spark' },
    { who: 'three.js CatmullRomCurve3', note: 'The 3D room\'s camera moves through more than two keys on one smooth curve (start → keys → end) when a shot plays', licence: 'MIT', link: 'https://github.com/mrdoob/three.js/blob/dev/src/extras/curves/CatmullRomCurve3.js' },
    { who: 'three.js MeshDepthMaterial', note: 'The Motion guide of a printed previs take: the same frames as depth (near = light), three\'s own depth material with its last line made linear', licence: 'MIT', link: 'https://github.com/mrdoob/three.js/blob/dev/src/renderers/shaders/ShaderLib/depth.glsl.js' },
    { who: 'three.js CameraHelper', note: 'In the 3D room\'s Free view, the thin frame outline of what the shot\'s camera sees at its start and end', licence: 'MIT', link: 'https://github.com/mrdoob/three.js/blob/dev/src/helpers/CameraHelper.js' },
    { who: 'three.js panorama example (webgl_panorama_equirectangular)', note: 'The 360° picture of a location\'s 3D set, seen from inside a sphere', licence: 'MIT', link: 'https://github.com/mrdoob/three.js/blob/dev/examples/webgl_panorama_equirectangular.html' },
    { who: 'React Flow (xyflow)', note: 'The node canvas', licence: 'MIT', link: 'https://github.com/xyflow/xyflow' },
    { who: 'wavesurfer.js', note: 'Sound waveforms on the timeline', licence: 'BSD-3-Clause', link: 'https://github.com/katspaugh/wavesurfer.js' },
    { who: 'Vercel AI SDK', note: 'Streaming AI replies into the app', licence: 'Apache-2.0', link: 'https://github.com/vercel/ai' },
    { who: 'fal.ai JavaScript client', note: 'Talking to the models on fal.ai with your own key', licence: 'MIT', link: 'https://github.com/fal-ai/fal-js' },
    { who: 'Radix UI', note: 'Menus, dialogs and tooltips that work with keyboard and screen readers', licence: 'MIT', link: 'https://github.com/radix-ui/primitives' },
    { who: 'Motion (Framer Motion)', note: 'Animations', licence: 'MIT', link: 'https://github.com/motiondivision/motion' },
    { who: 'Zustand and Zundo', note: 'Keeping the app’s state, and undo', licence: 'MIT', link: 'https://github.com/pmndrs/zustand' },
    { who: 'C2PA (Content Authenticity Initiative)', note: 'Proof of authorship on exported work', licence: 'MIT', link: 'https://github.com/contentauth/c2pa-js' },
    { who: 'noble cryptography (Paul Miller)', note: 'Signing your authorship records', licence: 'MIT', link: 'https://github.com/paulmillr/noble-curves' },
    { who: 'jose', note: 'Secure sign-in tokens', licence: 'MIT', link: 'https://github.com/panva/jose' },
    { who: 'sharp', note: 'Picture resizing on the server', licence: 'Apache-2.0', link: 'https://github.com/lovell/sharp' },
    { who: 'unpdf', note: 'Reading PDF scripts', licence: 'MIT', link: 'https://github.com/unjs/unpdf' },
    { who: 'jsPDF and JSZip', note: 'Exporting PDFs and zip files', licence: 'MIT', link: 'https://github.com/parallax/jsPDF' },
    { who: 'unified and react-markdown', note: 'Showing formatted text', licence: 'MIT', link: 'https://github.com/unifiedjs/unified' },
    { who: 'Tailwind CSS', note: 'The styling system', licence: 'MIT', link: 'https://github.com/tailwindlabs/tailwindcss' },
    { who: 'Lucide and Hugeicons', note: 'Icons', licence: 'ISC · MIT', link: 'https://github.com/lucide-icons/lucide' },
    { who: 'cmdk, Sonner and Vaul (Paco Coursey, Emil Kowalski)', note: 'The command menu, notices and drawers', licence: 'MIT', link: 'https://github.com/emilkowalski/sonner' },
    { who: 'cmdk (Paco Coursey)', note: 'The directing box: right-click a person and type an action — its search, scoring (defaultFilter) and ↑ ↓ Enter', licence: 'MIT', link: 'https://github.com/pacocoursey/cmdk' },
    { who: 'shadcn/ui Command (shadcn)', note: 'The type-to-search box component (components/ui/command.tsx), copied verbatim', licence: 'MIT', link: 'https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/command.tsx' },
    { who: 'react-rnd, react-resizable-panels, hello-pangea/dnd', note: 'Moving, resizing and dragging panels and cards', licence: 'MIT · Apache-2.0', link: 'https://github.com/bvaughn/react-resizable-panels' },
    { who: 'culori', note: 'Colour science for looks and palettes', licence: 'MIT', link: 'https://github.com/Evercoder/culori' },
    { who: 'react-turnstile (Marcos Sidev) + Cloudflare Turnstile', note: 'The “are you a person?” check on email sign-up and sign-in (their widget, used unmodified; Supabase checks the answer)', licence: 'MIT', link: 'https://github.com/marsidev/react-turnstile' },
    { who: 'modern-screenshot (qq15725)', note: 'The picture of the screen in “Report a bug”', licence: 'MIT', link: 'https://github.com/qq15725/modern-screenshot' },
];

/** The AI makers whose models our users run with their own keys. */
export const AI_MAKERS: Thanks[] = [
    { who: 'fal.ai', note: 'Hosts most of the picture, video and sound models in Storyi, and published the skills our AD learned from', link: 'https://fal.ai' },
    { who: 'Google (Gemini, Nano Banana, Veo)', note: 'Language, picture and video models (Gemini Omni Flash 1.2 Upscale on the Upscale card, via fal.ai), the Nano Banana prompting guide, and the Gemini thinking guide (how much room a thinking answer needs)', link: 'https://ai.google.dev/gemini-api/docs/thinking' },
    { who: 'OpenAI', note: 'Language, picture and voice models (GPT Image 2.6 Sunburst / Flare also via fal.ai; fields, sizes and price copied from fal.ai/gpt-image-2.6 and its openapi schemas), the Agents SDK we learned from, and the reasoning guide (the 25,000-token reasoning reserve)', link: 'https://developers.openai.com/api/docs/guides/reasoning' },
    { who: 'Anthropic (Claude)', note: 'Language models for the AD, and the Agent Skills format', link: 'https://www.anthropic.com' },
    { who: 'OpenRouter', note: 'One key for many models', link: 'https://openrouter.ai' },
    { who: 'ElevenLabs', note: 'Voices, sound effects and music, and their published skills', link: 'https://elevenlabs.io' },
    { who: 'Lightricks (LTX)', note: 'Open video models, LTX Alpha Gen (the Matte card\'s cut-out with see-through, on fal.ai or your LTX key), LTX 2.5 Upscale (the Upscale card, up to 8K, via fal.ai), LTX 2.5 Shot Edit / SDR to HDR, LTX-2.3 22B Video to Video and the LTX 2.3 Quality Day to Night / Clean Plate / Water Simulation / Render to Real effects (the Change it and HDR cards, via fal.ai; fields, defaults and prices copied from each fal schema + llms.txt, 2026-12-10), and LTX Desktop, the app our Muybridge timeline grew from', link: 'https://ltx.io' },
    { who: 'Black Forest Labs (FLUX)', note: 'Picture models, including fill and expand, Flux Video Upscale (the Upscale card, via fal.ai), and FLUX 3 draft mode + Draft Enhance (the Finish row, via fal.ai; endpoints and prices copied from fal.ai/models/blackforestlabs/flux-3)', link: 'https://bfl.ai' },
    { who: 'Kuaishou (Kling)', note: 'Video models', link: 'https://klingai.com' },
    { who: 'ByteDance (Seedance, Seedream)', note: 'Video and picture models — Seedance 2.5 draft mode and its Draft Complete finish (same take, up to 4K), via fal.ai; the ByteDance Upscaler (the Upscale card, up to 8K, via fal.ai); sizes, prices and the 14-day draft rule copied from fal.ai/models/bytedance/seedance-2.5 and BytePlus docs', link: 'https://seed.bytedance.com' },
    { who: 'MiniMax (Hailuo)', note: 'Video models', link: 'https://www.minimax.io' },
    { who: 'Alibaba (Wan, Qwen)', note: 'Open video and picture models — Wan 2.2 Animate Replace (Replace Character) runs on fal.ai or Replicate, the same model on either key', link: 'https://github.com/Wan-Video' },
    { who: 'Runway', note: 'Video models', link: 'https://runwayml.com' },
    { who: 'Luma AI', note: 'Video models', link: 'https://lumalabs.ai' },
    { who: 'Bria AI', note: 'Background removal and picture expand', link: 'https://bria.ai' },
    { who: 'Recraft', note: 'Picture models', link: 'https://www.recraft.ai' },
    { who: 'Topaz Labs', note: 'Upscaling (Precision, Creative / Astra 2, Starlight), clean-up, colour and SDR to HDR (Hyperion), via fal.ai', link: 'https://www.topazlabs.com' },
    { who: 'OpenImagingLab (FlashVSR+)', note: 'FlashVSR+ clip upscaling (the Upscale card, via fal.ai)', link: 'https://github.com/OpenImagingLab/FlashVSR' },
    { who: 'Clarity AI (Crystal Upscaler)', note: 'Crystal Upscaler [Video] (the Upscale card, via fal.ai)', link: 'https://fal.ai/models/clarityai/crystal-video-upscaler' },
    { who: 'Kandinsky', note: 'Kandinsky Video SR 2.0 clip upscaling (the Upscale card, via fal.ai)', link: 'https://fal.ai/models/kandinsky/video-sr/v2' },
    { who: 'Real-ESRGAN (Xintao Wang et al.)', note: "fal's Video Upscaler runs Real-ESRGAN on each frame (the Upscale card, via fal.ai)", licence: 'BSD-3-Clause', link: 'https://github.com/xinntao/Real-ESRGAN' },
    { who: 'World Labs', note: '3D worlds from a picture', link: 'https://www.worldlabs.ai' },
    { who: 'ComfyUI', note: 'Running open models on your own computer', licence: 'GPL-3.0', link: 'https://github.com/comfyanonymous/ComfyUI' },
];

/** People and projects whose ideas shaped Storyi, even where we wrote our own code. */
export const LEARNED_FROM: Thanks[] = [
    { who: 'OpenAI Agents SDK', note: 'How an assistant uses tools, hands off work and checks itself: the shape of our AD’s tools and loop', licence: 'MIT', link: 'https://github.com/openai/openai-agents-python' },
    { who: 'Letta (MemGPT)', note: 'How an assistant remembers: the shape of the AD’s notebooks and summaries', licence: 'Apache-2.0', link: 'https://github.com/letta-ai/letta' },
    { who: 'Vercel AI SDK', note: 'Streaming replies and tool calls', licence: 'Apache-2.0', link: 'https://github.com/vercel/ai' },
    { who: 'Anthropic Agent Skills', note: 'The skill format the AD’s craft playbooks follow', link: 'https://agentskills.io' },
    { who: 'fal.ai community skills', note: 'Which model for which job, cinematography, storytelling and character design', licence: 'MIT', link: 'https://github.com/fal-ai-community/skills' },
    { who: 'Replicate skills', note: 'How to word picture and video requests', licence: 'Apache-2.0', link: 'https://github.com/replicate/skills' },
    { who: 'ElevenLabs skills', note: 'Voice, sound effects and music craft', licence: 'MIT', link: 'https://github.com/elevenlabs/skills' },
    { who: 'Google DeepMind', note: 'The Nano Banana prompt guide for picture edits', link: 'https://deepmind.google/models/gemini-image/prompt-guide/' },
    { who: 'Nano Banana image skill (Emily2040)', note: 'Picture prompting craft', licence: 'Apache-2.0', link: 'https://github.com/Emily2040/nano-banana-image-skill' },
    { who: 'each::labs genmedia skills', note: 'Picture, video and sound job playbooks', licence: 'MIT', link: 'https://github.com/awesome-genmedia/skills' },
    { who: 'Video prompt skills (mikefluff)', note: 'How to word video shots for Kling, Veo and Seedance', licence: 'MIT', link: 'https://github.com/mikefluff/skills' },
    { who: 'Kling 3.0 prompting skill (aedev-tools)', note: 'How to word Kling 3.0 shots: beats, camera and sound', licence: 'MIT', link: 'https://github.com/aedev-tools/kling-3-prompting-skill' },
    { who: 'OpenRouter skills', note: 'Ideas on choosing models', link: 'https://github.com/OpenRouterTeam/skills' },
    { who: 'AI Toolkit (Ostris)', note: 'Ideas for the Training Studio: picking up a training where it stopped, a queue, a clip library, merging LoRAs and notes', licence: 'MIT', link: 'https://github.com/ostris/ai-toolkit' },
    { who: 'Fountain (John August, Stu Maschwitz)', note: 'The plain-text screenplay format', link: 'https://fountain.io' },
    { who: 'Puppeteer (Google)', note: 'How our how-to videos film the app tab (its ScreenRecorder: Chrome screencast → ffmpeg)', licence: 'Apache-2.0', link: 'https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/node/ScreenRecorder.ts' },
];

/** Built with the help of. */
export const BUILT_WITH: Thanks[] = [
    { who: 'Claude, by Anthropic (Opus and Sonnet)', note: 'The AI developers who write, review and test Storyi’s code alongside us', link: 'https://www.anthropic.com/claude' },
    { who: 'ChatGPT, by OpenAI', note: 'Helped think through, design and build Storyi', link: 'https://chatgpt.com' },
    { who: 'Gemini, by Google', note: 'Helped think through, design and build Storyi', link: 'https://gemini.google.com' },
    { who: 'Hermes Agent, by Nous Research', note: 'The workspace our team of AI developers runs in', link: 'https://hermes-agent.nousresearch.com' },
    { who: 'GitHub', note: 'Where Storyi’s code lives, is reviewed and checked before every release', link: 'https://github.com' },
    { who: 'Vercel', note: 'Hosts storytown.us and puts every release live', link: 'https://vercel.com' },
    { who: 'Cloudflare', note: 'Keeps storytown.us fast and protected', link: 'https://www.cloudflare.com' },
];

/** maker-guides (owner GO 2026-12-10): one row per maker prompt guide the AD reads, word for word — built from the
 *  guide list itself (maker-guides/pages.ts), never a hand copy. Link = the page's first source. */
export const MAKER_GUIDES: Thanks[] = MAKER_GUIDE_PAGES.map((p) => ({
    who: `${p.maker} — ${p.name.replace(/^maker-/, '')}`,
    note: `The maker's own prompt guide our AD reads before writing a prompt for ${p.engines.join(', ') || p.maker}`,
    licence: p.licenceLine.replace(/\s*—\s*licence: (open|maker-reserved)\s*$/, '') || p.licence,
    link: p.sources[0] ?? '',
}));
