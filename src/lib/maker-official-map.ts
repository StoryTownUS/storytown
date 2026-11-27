/**
 * Which OFFICIAL Lightricks / ComfyUI file is "the maker" for each StoryTown LTX recipe (owner, 2026-11-14:
 * "they need to match one-to-one to what this manufacturer offers"; job maker-official-match).
 * The docs decide the file: beginner T2V / I2V guides = the ComfyUI templates, "Two-Stage Generation" = the 2.5 two-stage
 * example, each feature / VFX page = the workflow it links, each IC-LoRA = its catalog row or model card.
 *
 * Files are vendored unchanged under vendor/ltx-official/ (sources + revisions in its README.md).
 * Lock: src/__tests__/maker-official-match.test.ts compares every literal input, node by node; a difference passes only
 * when workflows/<recipe>/maker-diff.json lists it with a plain reason.
 *
 * NODE IDENTITY: an official node is matched to OUR node by id, never by position. Official ids are flattened the way
 * ComfyUI's own frontend converts a subgraph workflow to the API graph we run (`outer:inner`, nested `a:b:c`) — our
 * recipes were converted that way (scripts/ltx-recipes/convert.mjs), so the same id is the same node. `nodeMap` names
 * the exceptions: official id -> our id, where our builder gave the node another id.
 * Pure data: no imports, no fetch.
 */

export interface MakerOfficialPair {
    /** workflows/<recipe>/ folder. */
    recipe: string;
    /** Path under vendor/ltx-official/. */
    official: string;
    /** The doc page that names this file for this tool. */
    doc: string;
    /** official flattened node id -> our node id, when they differ (default: the same id). */
    nodeMap?: Record<string, string>;
}

const DOCS = 'https://docs.ltx.io/open-source-model';
const T2V_TPL = 'comfy-templates/video_ltx2_5_t2v.json';
const I2V_TPL = 'comfy-templates/video_ltx2_5_i2v.json';
const FLF_TPL = 'comfy-templates/video_ltx2_5_flf2v.json';
const TWO = '2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json';
const ONE = '2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json';
const V2V = '2.5/LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json';
const TFU = '2.5/LTX-2.5_V2V_TiledFusion_Upscale.json';
const ICL = `${DOCS}/integration-tools/ic-lo-ra-adapters`;
const EX25_README = 'https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows/2.5/README.md';

export const MAKER_OFFICIAL_MAP: MakerOfficialPair[] = [
    { recipe: 'text-image-to-video', official: T2V_TPL, doc: `${DOCS}/usage-guides/text-to-video`, nodeMap: {'75': '4852', '405:341': '4976', '405:371': '5577', '405:340': '4969', '405:348': '4975', '405:368': '4971', '405:369': '4973', '405:360': '360', '405:372': '372', '405:353': '353', '405:355': '355', '405:380': '5014:5549', '405:367': '5516:4845', '405:356': '5514:3059', '405:374': '5518:5538', '405:376': '5508', '405:393': '5004:5545', '405:395': '4985', '405:338': '4967', '405:385': '5004:5571', '405:358': '5518:4848', '405:370': '5518:4849', '405:386': '5004:5570', '405:344': '5516:4829', '405:382': '5014:5556', '405:404': '5516:4984', '405:352': '5516:4831', '405:339': '5516:4832', '405:377': '5514:4528', '405:364': '5014:2483', '405:366': '5514:3980', '405:381': '5544', '405:373': '5014:2612', '405:365': '5014:1241', '405:384': '5004:5569', '405:387': '5004:5572'} },
    { recipe: 'image-to-video', official: I2V_TPL, doc: `${DOCS}/usage-guides/image-to-video`, nodeMap: {'75': '4852', '395': '2004', '398:371': '5577', '398:396': '4985', '398:341': '4976', '398:348': '4975', '398:349': '4970', '398:340': '4969', '398:368': '4971', '398:369': '4973', '398:372': '372', '398:360': '360', '398:353': '353', '398:355': '355', '398:380': '5014:5549', '398:385': '5004:5571', '398:367': '5516:4845', '398:356': '5514:3059', '398:393': '5004:5545', '398:376': '5508', '398:374': '5518:5538', '398:338': '4967', '398:350': '5514:3336', '398:358': '5518:4848', '398:357': '5514:3159', '398:370': '5518:4849', '398:351': '5014:4990', '398:386': '5004:5570', '398:382': '5014:5556', '398:344': '5516:4829', '398:377': '5514:4528', '398:352': '5516:4831', '398:397': '5516:4984', '398:364': '5014:2483', '398:381': '5544', '398:339': '5516:4832', '398:366': '5514:3980', '398:373': '5014:2612', '398:365': '5014:1241', '398:384': '5004:5569', '398:387': '5004:5572'} },
    { recipe: 'first-last-frame', official: FLF_TPL, doc: `${DOCS}/usage-guides/image-to-video (First-Frame / Last-Frame)`, nodeMap: {'31': '2004', '39': '2005', '251:215': '215', '251:216': '216', '251:206': 'F0', '251:203': 'F5', '251:247': '5014:5549', '251:213': '5014:4990', '251:204': 'F3', '251:201': '5514:3059', '251:214': 'F1', '251:246': '5004:5545', '251:252': '5508', '251:199': '5514:3336', '251:229': '5004:5571', '251:195': 'F2', '251:200': 'F4', '251:219': '5518:5538', '251:210': '5514:4528', '251:248': '5014:5556', '251:218': '5518:4849', '251:221': '5516:4845', '251:197': '5514:3980', '251:211': '5516:4829', '251:222': '5014:2483', '251:249': '5544', '68': '4852', '251:220': '5518:4848', '251:239': '5516:4984', '251:202': '5014:1241', '251:208': 'F6', '251:196': '5516:4832', '251:217': '5014:2612', '251:230': '5004:5569', '251:227': '5004:5570', '251:228': '5004:5572'} },
    { recipe: 'video-two-stage-hires', official: TWO, doc: `${DOCS}/usage-guides/two-stage-generation`, nodeMap: {'5575:5570': '5004:5570', '5575:5571': '5004:5571', '5575:5572': '5004:5545', '5575:5574': '5004:5572', '5516:4828': '4828', '5517:4964': '4964', '5517:4973': '4973', '5516:4829': '4829', '5517:4970': '4970', '5575:5569': '5004:5569', '5516:4831': '4831', '5516:4984': '4984', '5575:5577': '5577', '5517:4985': '4985', '5517:4976': '4976', '5516:4845': '4845', '5517:4975': '4975', '5517:4969': '4969', '5517:4971': '4971', '5516:4832': '4967', '5517:4967': '4967b'} },
    { recipe: 'text-image-to-video-draft', official: ONE, doc: `${EX25_README} (T2V_I2V_Single_Stage row: "one distilled pass, faster")` },
    { recipe: 'image-to-video-draft', official: ONE, doc: `${EX25_README} (T2V_I2V_Single_Stage row: "one distilled pass, faster")` },
    { recipe: 'ltx-cinemagraph', official: ONE, doc: 'https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph (card: the single-stage I2V graph + this LoRA)' },
    { recipe: 'ltx-slow-motion', official: 'hf/LTX-2.5-22b-LoRA-Slow-Motion-Control/LTX-2.5_I2V_Speed_Control_flow.json', doc: 'https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control' },
    { recipe: 'video-audio-t2a', official: '2.5/LTX-2.5_T2A_Single_Stage_Distilled.json', doc: `${DOCS}/usage-guides/text-to-audio`, nodeMap: {'6': '5508', '7': '5509', '10': '5511', '11': '5512', '1:31': '31', '1:32': '32', '1:27': '27', '2:5549': '5549', '2:5556': '5556', '2:5017': '5017', '2:4988': '4988', '1:28': '28', '2:5561': '5561', '4:5568': '5568', '4:5569': '5569', '1:30': '30', '3:5563': '5563', '3:5565': '5565', '3:5564': '5564', '3:5562': '5562', '5:5573': '5573', '2:5507': '5507', '2:1241': '1241', '2:2483': '2483', '2:2612': '2612', '4:5571': '5571', '4:5567': '5567', '4:5566': '5566', '4:5570': '5570'} },
    { recipe: 'audio-t2a-foley-23', official: '2.3/LTX-2.3_T2A_Single_Stage_Distilled.json', doc: `${DOCS}/feature-guides/audio/video-to-audio-foley ("Text-to-Audio workflow")` },
    { recipe: 'ltx-foley', official: 'hf/LTX-2.3-22b-LoRA-Foley-V2A/ltx-2.3-foley-v2a.json', doc: `${DOCS}/feature-guides/audio/video-to-audio-foley` },
    { recipe: 'video-lipsync-ltx25', official: '2.5/LTX-2.5_A2V_Two_Stage_Distilled.json', doc: `${DOCS}/usage-guides/audio-to-video`, nodeMap: {'5600': '6000', '5601': '6010', '5575:5571': '5004:5571', '5575:5570': '5004:5570', '5575:5574': '5004:5572', '5575:5572': '5004:5545', '5514:6001': '6001', '5514:6004': '6004', '5516:4829': '4829', '5517:4973': '4973', '5514:6003': '6003', '5517:6005': '6005', '5575:5569': '5004:5569', '5516:4831': '4831', '5516:4984': '4984', '5517:4985': '4985', '5517:4976': '4976', '5575:5577': '5577', '5514:6002': '6002', '5516:4828': '4828', '5516:4845': '4845', '5517:4975': '4975', '5517:4970': '4970', '5517:4969': '4969', '5517:4964': '4964', '5517:4971': '4971', '5517:6006': '6006', '5516:4832': '4967', '5517:4967': '4967b'} },
    { recipe: 'ltx-dub-it', official: '2.3/LTX-2.3_ICLoRA_DubIt_Two_Stage_Distilled.json', doc: `${DOCS}/feature-guides/audio/dub-it-beta` },
    { recipe: 'video-union-control', official: '2.5/LTX-2.5_ICLoRA_Union_Control_Distilled.json', doc: `${DOCS}/feature-guides/structural-control/union-control`, nodeMap: {'5549': '5013', '5014:2612': '2612', '5014:2483': '2483', '5014:9004': '9004', '5014:5546': '5546', '5004:5606': '5004:5572', '5004:5600': '5004:5570', '5004:5601': '5004:5571', '5014:5556': '5556', '5548:4986': '4986', '5518:4849': '4849', '9002:5012': '5012', '5548:5000': '5000', '5548:5061': '5061', '5548:4991': '4991', '5548:5026': '5026', '5014:5019': '5019', '5548:5028': '5028', '5014:5506': '5506', '5548:5060': '5060', '5548:5062': '5062', '5548:5034': '5034', '5516:4832': '4832', '5516:4831': '4831', '5516:4984': '4984', '5517:4985': '4985', '5517:4967': '4967', '5014:5555': '5555', '5014:1241': '1241', '9002:4528': '4528', '9002:3059': '3059', '9002:3159': '3159', '9002:3980': '3980', '5548:5029': '5029', '5518:4848': '4848', '5516:4828': '4828', '5516:4829': '4829', '5516:4845': '4845', '5517:4975': '4975', '5517:4970': '4970', '5517:4969': '4969', '5517:4976': '4976', '5517:4964': '4964', '5517:4973': '4973', '5517:4971': '4971', '5014:4990': '5035', '5518:5538': '4851', '5004:5607': '5011', '5004:5604': '5577', '5004:5602': '5004:5569'} },
    { recipe: 'video-reimagine-combined', official: '2.5/LTX-2.5_ICLoRA_Union_Control_Distilled.json', doc: `${DOCS}/feature-guides/structural-control/union-control`, nodeMap: {'5549': '5013', '5014:2612': '2612', '5014:2483': '2483', '5014:9004': '9004', '5014:5546': '5546', '5004:5606': '5023', '5004:5600': '5004:5570', '5004:5601': '5004:5571', '5014:5556': '5556', '5548:4986': '4986', '5518:4849': '4849', '9002:5012': '5012', '5548:5000': '5000', '5548:5061': '5061', '5548:4991': '4991', '5548:5026': '5026', '5014:5019': '5019', '5548:5028': '5028', '5014:5506': '5506', '5548:5060': '5060', '5548:5062': '5062', '5548:5034': '5034', '5516:4832': '4832', '5516:4831': '4831', '5516:4984': '4984', '5517:4985': '4985', '5517:4967': '4967', '5014:5555': '5555', '5014:1241': '1241', '9002:4528': '4528', '9002:3059': '3059', '9002:3159': '3159', '9002:3980': '3980', '5548:5029': '5029', '5518:4848': '4848', '5516:4828': '4828', '5516:4829': '4829', '5516:4845': '4845', '5517:4975': '4975', '5517:4970': '4970', '5517:4969': '4969', '5517:4976': '4976', '5517:4964': '4964', '5517:4973': '4973', '5517:4971': '4971', '5014:4990': '5035', '5518:5538': '4851', '5004:5607': '5011', '5004:5604': '5577', '5004:5602': '5004:5569'} },
    { recipe: 'video-motion-track', official: '2.5/LTX-2.5_ICLoRA_Motion_Track_Distilled.json', doc: `${DOCS}/feature-guides/structural-control/motion-control`, nodeMap: {'9004': '5040', '9006': '5052', '9007': '5045', '5014:2612': '2612', '5014:2483': '2483', '5014:5546': '5546', '5004:5605': '5004:5572', '5004:5600': '5004:5570', '5004:5601': '5004:5571', '5014:5556': '5556', '5518:4849': '4849', '9002:5012': '5012', '5516:4832': '4832', '5516:4831': '4831', '5516:4984': '4984', '9002:3159': '3159', '5516:4828': '4828', '5516:4829': '4829', '5516:4845': '4845', '9002:4528': '4528', '9002:3059': '3059', '5518:4848': '4848', '5014:1241': '1241', '5014:4990': '5049', '5518:5538': '4851', '5014:5562': '5053', '5516:5000': '5013', '9002:9011': '5054', '5004:5606': '5011', '9002:9009': '3980', '9002:9012': '5034', '5014:4988': '5044', '5014:5563': '5056', '9002:9013': '5051', '5004:5602': '5004:5569'} },
    { recipe: 'ltx-ingredients', official: '2.5/LTX-2.5_ICLoRA_Ingredients_Single_Stage_Distilled.json', doc: `${ICL} (Ingredients row)` },
    { recipe: 'ltx-outpaint-25', official: '2.5/LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json', doc: `${DOCS}/feature-guides/editing-effects/in-outpainting` },
    { recipe: 'ltx-outpaint', official: '2.3/LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json', doc: 'https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-In-Outpainting (the 2.3 card; the docs page now links the 2.5 graph)' },
    { recipe: 'ltx-relight', official: 'hf/LTX-2.3-22b-IC-LoRA-Relight/LTX-2.3_Relight_ICLoRA_SingleStage_Distilled.json', doc: `${DOCS}/feature-guides/editing-effects/relight` },
    { recipe: 'ltx-layout-to-render', official: 'hf/LTX-2.5-22b-IC-LoRA-Layout-To-Render/LTX-2.5_ICLoRA_Layout_To_Render_Two_Stage_Distilled.json', doc: `${DOCS}/vfx-post-production/layout-to-render` },
    { recipe: 'ltx-alpha-gen', official: V2V, doc: `${DOCS}/vfx-post-production/alpha-gen` },
    { recipe: 'ltx-tiled-fusion-4k', official: '2.5/LTX-2.5_V2V_TiledFusion_Native_4K_8K.json', doc: `${DOCS}/vfx-post-production/native-resolution` },
    { recipe: 'ltx-refine-details', official: TFU, doc: `${DOCS}/vfx-post-production/refine-and-restore` },
    { recipe: 'ltx-restore', official: TFU, doc: `${DOCS}/vfx-post-production/refine-and-restore (the Restore card on the same graph)` },
    { recipe: 'ltx-upscale-2x', official: TWO, doc: `${DOCS}/usage-guides/two-stage-generation (its Upscale + 3-step refine stage, run on a finished LTX take)`, nodeMap: {'5575:5570': '5004:5570', '5575:5571': '5004:5571', '5575:5572': '5004:5545', '5575:5574': '5004:5572', '5517:4964': '4964', '5517:4973': '4973', '5517:4970': '4970', '5575:5569': '5004:5569', '5575:5577': '5577', '5517:4975': '4975', '5517:4969': '4969', '5517:4985': '4985', '5517:4976': '4976', '5517:4971': '4971', '5517:4967': '4967b'} },
    { recipe: 'ltx-sdr-to-hdr', official: '2.5/HDR_workflows/LTX-2.5_ICLoRA_SDR_to_HDR_Distilled.json', doc: `${DOCS}/vfx-post-production/sdr-to-hdr` },
    { recipe: 'ltx-sdr-to-hdr-4k', official: '2.5/HDR_workflows/LTX-2.5_V2V_TiledFusion_SDR_to_HDR.json', doc: `${DOCS}/vfx-post-production/sdr-to-hdr ("For larger output canvases")` },
    { recipe: 'ltx-upscale-x2', official: V2V, doc: `${ICL} (Pixel Spatial Upscaler row: the 2.5 card, no dedicated graph -> the generic V2V graph)` },
    { recipe: 'ltx-upscale-x4', official: '2.3/LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json', doc: `${ICL} (Pixel Spatial Upscaler, 4x = LTX-2.3)` },
    { recipe: 'ltx-water', official: V2V, doc: `${ICL} (Water Simulation row) + ${DOCS}/usage-guides/ic-lo-ra (generic V2V workflow)` },
    { recipe: 'ltx-colorize', official: V2V, doc: `${ICL} (Colorization row) + ${DOCS}/usage-guides/ic-lo-ra (generic V2V workflow)` },
    { recipe: 'ltx-deblur', official: V2V, doc: `${ICL} (Deblurring row) + ${DOCS}/usage-guides/ic-lo-ra (generic V2V workflow)` },
    { recipe: 'ltx-decompress', official: V2V, doc: `${ICL} (Decompression row) + ${DOCS}/usage-guides/ic-lo-ra (generic V2V workflow)` },
    { recipe: 'ltx-day-to-night', official: V2V, doc: `${ICL} (Day to Night row) + ${DOCS}/usage-guides/ic-lo-ra (generic V2V workflow)` },
    { recipe: 'ltx-clean-plate', official: V2V, doc: `${ICL} (Clean Plate row) + ${DOCS}/usage-guides/ic-lo-ra (generic V2V workflow)` },
    // maker-length-builds (2026-11-15): the catalog's IC-LoRAs that ship no graph of their own -> the generic V2V graph + the card
    { recipe: 'ltx-instant-shave', official: V2V, doc: `${ICL} (Instant Shave row) + https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave (card) + ${DOCS}/usage-guides/ic-lo-ra (generic V2V workflow)` },
    { recipe: 'ltx-cross-eyed', official: '2.3/LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled.json', doc: `${ICL} (Cross-Eyed row) + https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Cross-Eyed (card: LTX-2.3 only) + the 2.3 generic V2V workflow` },
];

/**
 * Recipes with NO official LTX file (searched 2026-11-15: ComfyUI-LTXVideo example_workflows 2.5 / 2.3, the HF cards,
 * Lightricks/LTX-2 — scripts/ltx-recipes/maker/extend.py names what was searched). They are BUILT FROM THE NODE DOCS:
 * the lock accepts them ONLY with manifest.source.basis 'node-docs', and checks every setting's makerDefault against the
 * node's own documented default read from the pinned node source (vendor/ltx-official/nodes/node-defaults.json,
 * scripts/ltx-recipes/node-defaults.py), never a workflow.
 * `defaults`: setting key -> where its maker default comes from:
 *   { node, input }        the node class's default for that input (`perFps`: the setting is in seconds, × fps = frames);
 *   { official, nodeId, input }  a value in a vendored official file (e.g. the templates' negative prompt);
 *   { value, doc }         a documented value that is not a node default (the docs' distilled CFG rule, BF16 files).
 */
export type NodeDocsDefault =
    | { node: string; input: string; perFps?: number }
    | { official: string; nodeId: string; input: string }
    | { value: unknown; doc: string };

export interface MakerNodeDocsRecipe {
    recipe: string;
    /** The node doc page. */
    doc: string;
    /** The node this recipe is built around (must be in the graph and in node-defaults.json). */
    node: string;
    defaults: Record<string, NodeDocsDefault>;
}

const NODE_DOCS_NOTE = 'built from node docs — no official LTX example';
const BF16 = { value: 'bf16', doc: `${DOCS}/reference/workflow-asset-compatibility ("Standard ComfyUI model files (BF16)")` };
const CFG1 = { value: '1', doc: `${DOCS}/usage-guides/text-to-video (distilled: "CFG 1 for both video and audio")` };
const TPL_NEG = { official: T2V_TPL, nodeId: '405:373', input: 'text' };
const LTXV = 'https://github.com/Lightricks/ComfyUI-LTXVideo/blob/ced6bad92b82f90028e1e1fd5a37527302550fc5';

export const MAKER_NODE_DOCS: MakerNodeDocsRecipe[] = [
    { recipe: 'ltx-extend', doc: `${LTXV}/easy_samplers.py LTXVExtendSampler`, node: 'LTXVExtendSampler', defaults: {
        modelBuild: BF16, cfg: CFG1, negativePrompt: TPL_NEG,
        extendSeconds: { node: 'LTXVExtendSampler', input: 'num_new_frames', perFps: 24 },
        frameOverlap: { node: 'LTXVExtendSampler', input: 'frame_overlap' },
        overlapStrength: { node: 'LTXVExtendSampler', input: 'strength' },
    } },
    { recipe: 'ltx-long-shot', doc: `${LTXV}/looping_sampler.md LTXVLoopingSampler`, node: 'LTXVLoopingSampler', defaults: {
        modelBuild: BF16, cfg: CFG1, negativePrompt: TPL_NEG,
        seconds: { node: 'LTXVDurationPredictor', input: 'max_seconds' },     // one run's ceiling (the looping sampler has no length)
        fps: { official: T2V_TPL, nodeId: '405:361', input: 'value' },          // the template's Frame Rate 24
        temporalTileSize: { node: 'LTXVLoopingSampler', input: 'temporal_tile_size' },
        temporalOverlap: { node: 'LTXVLoopingSampler', input: 'temporal_overlap' },
        overlapCondStrength: { node: 'LTXVLoopingSampler', input: 'temporal_overlap_cond_strength' },
        condImageStrength: { node: 'LTXVLoopingSampler', input: 'cond_image_strength' },
        adainFactor: { node: 'LTXVLoopingSampler', input: 'adain_factor' },
        horizontalTiles: { node: 'LTXVLoopingSampler', input: 'horizontal_tiles' },
        verticalTiles: { node: 'LTXVLoopingSampler', input: 'vertical_tiles' },
        spatialOverlap: { node: 'LTXVLoopingSampler', input: 'spatial_overlap' },
    } },
];

/** manifest.source for a node-docs recipe (the vendored defaults table is the file the lock reads). */
export const NODE_DOCS_FILE = 'vendor/ltx-official/nodes/node-defaults.json';
export const nodeDocsSource = (r: MakerNodeDocsRecipe) =>
    ({ file: NODE_DOCS_FILE, revision: LTXV.split('/').pop()!, doc: r.doc, basis: 'node-docs' as const, note: NODE_DOCS_NOTE });

/** Where each vendored folder came from (also in vendor/ltx-official/README.md). */
export const OFFICIAL_SOURCES: { prefix: string; repo: string; revision: string }[] = [
    { prefix: '2.3/', repo: 'https://github.com/Lightricks/ComfyUI-LTXVideo/tree/master/example_workflows', revision: 'ced6bad92b82f90028e1e1fd5a37527302550fc5' },
    { prefix: '2.5/', repo: 'https://github.com/Lightricks/ComfyUI-LTXVideo/tree/master/example_workflows', revision: 'ced6bad92b82f90028e1e1fd5a37527302550fc5' },
    { prefix: 'comfy-templates/', repo: 'https://github.com/Comfy-Org/workflow_templates/tree/main/templates', revision: '79b02f4a79e233c07ec4923e39f40be27448549d' },
    { prefix: 'hf/LTX-2.3-22b-LoRA-Foley-V2A/', repo: 'https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A', revision: '4f42751a30658d79595a27258ea9fb4f4308dcb5' },
    { prefix: 'hf/LTX-2.3-22b-IC-LoRA-Relight/', repo: 'https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Relight', revision: 'aa64fa30f382cc507bfe40ece59d37c1fc9d2d92' },
    { prefix: 'hf/LTX-2.5-22b-IC-LoRA-Layout-To-Render/', repo: 'https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render', revision: 'bd765d5592f0ae78457162852a353b6a375cb00f' },
    { prefix: 'hf/LTX-2.5-22b-LoRA-Slow-Motion-Control/', repo: 'https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Slow-Motion-Control', revision: '5a5465f02d2a8f3a72d437cca60f159dd4a00ccb' },
];

export function officialSource(file: string): { repo: string; revision: string } {
    const s = OFFICIAL_SOURCES.find((x) => file.startsWith(x.prefix));
    if (!s) throw new Error(`maker-official-map: no source/revision for vendor/ltx-official/${file}`);
    return s;
}
