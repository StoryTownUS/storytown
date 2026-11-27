/* ═══════════════════════════════════════════════════════════════
   Assistant Director — what the skill pages don't cover YET (owner 2026-11-24)
   ───────────────────────────────────────────────────────────────
   Audit ~/StoryTown/internal/ad-status-2026-11-24/1-code.md: 298 AD tools,
   176 named on no skill page. DATA ONLY — every list here may only SHRINK:
   a page written later names a tool / fills a section / fixes a model name,
   and the lock (__tests__/ad-pages-current-lock.test.ts) then demands the
   line be deleted here. A NEW tool/section/model gap can't be added silently.
   ═══════════════════════════════════════════════════════════════ */

/** AD tool keys backticked on NO skill page (2026-11-24), by department (`ADTool.area`). */
export const KNOWN_UNPAGED: Readonly<Record<string, readonly string[]>> = {
    project: [ // 22
        'setDirectorStyle', 'setProjectBudget', 'readProjectBudget', 'readActionLog',
        'planJob', 'exportProject', 'authorshipStatus', 'switchPersonality', 'rememberInProductionBook',
        'rememberInMyNotes', 'proposeForDirectorSheet', 'forgetLine', 'listProjects', 'createProject', 'openProject',
        'showBinItem', 'renameBinItem', 'listModels', 'reportBug', 'deleteBinItem', // lookAtPicture: storyboard page 2026-11-25; readProject / renameProject / exportScreenplay: write page 2026-11-26
        'saveProjectToCloud', 'setApproval',
    ],
    // write + story: every write / story tool is named on the write page (write-page 2026-11-26: 30 left this list)
    // bible: every bible tool is named on the bible page (bible-page 2026-11-26: 18 left this list)
    // coverage: every coverage tool is named on the coverage page (coverage-page 2026-11-25: 65 left this list)
    // muybridge: moveClips / relinkShotClip are named on the muybridge-timeline page (muybridge-page 2026-11-26: 2 left this list)
    // sound: sendSoundToCanvas / bringSoundToTimeline are named on the muybridge-timeline page (muybridge-page 2026-11-26: 2 left this list)
    guests: [ // 2
        'addGuestBudget', 'setGuestOn',
    ],
    training: [ // 6
        'readTrainingStudio', 'explainTrainingSetting', 'startTraining', 'stopTraining', 'captionTrainingClips', 'continueTraining',
    ],
    cloudgpu: [ // 4
        'rentCloudGpu', 'cloudGpuStatus', 'extendCloudGpu', 'stopCloudGpu',
    ],
};

/** AD_PAGES sections whose SECTION_SKILLS slot is empty — no page written yet (2026-11-24). */
export const PAGES_TO_WRITE: readonly string[] = ['training']; // coverage written 2026-11-25; bible 2026-11-26; develop (write) 2026-11-26

/** Skill pages the app never attaches (reachable only from the index + openSkill), each with its reason. Empty 2026-11-24. */
export const INDEX_ONLY_PAGES: Readonly<Record<string, string>> = {};

/**
 * Model names on the model-list page's table that match no model in the Studio Bridge registry
 * (model name / maker + model name, as the app's menus show them) — 2026-11-24. Page text is the
 * owner's (never reworded here); fixing a name on the page removes its line.
 */
export const KNOWN_MODEL_MISMATCH: readonly string[] = [
    // EMPTY since model-names-docs (2026-11-24): the page names = the makers' names in the registry. Lock: model-names-docs-lock.
];
