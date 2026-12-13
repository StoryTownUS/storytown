/**
 * version.ts — the app's single source of truth for its build version.
 *
 * DIRECTIVE (the owner): the version shown next to "Story Town" in Settings is the
 * visual reference for which build is running. BUMP THIS on every merge to the served
 * branch so the app always SHOWS its build — no more guessing at git branches.
 *   v1.1 = AD unification + MuyBridge cohesion merged (integration/v1.1, 2026-09-11)
 *   v1.2 = Full video-provider roster via Studio Bridge (Seedance 2.0/2.5, Veo 3.1
 *          Standard/Fast/Lite, Wan 3.0, Flux 3, MiniMax H3, Grok Imagine 1.5, Kling
 *          v2.6, Happy Horse 1.1 — all AD-fireable), per-node provider selection,
 *          server-side image compression, text-to-video in the Output node, loud fal
 *          errors, and Finish/Studio pulled from the web header (→ desktop NLE). (2026-09-11)
 *   v1.3 = Linux box build (2026-10-09): media stored once, image editor (recipes, reuse
 *          prompt, Copy/Style/Character refs, delete-in-place), design system + glow cards,
 *          Bible card cleanup, Film Check button always visible, one bar-button style,
 *          no duplicate versions in the editor strip. Git tag: v1.3.
 *   v1.4 = Image editor Crop (shapes 16:9 / 2.39:1 / 4:3 / 1:1 / 4:5 / 9:16 / free, rotate 90°) and
 *          Adjust (exposure, contrast, highlights, shadows, saturation, warmth) — local, $0. (2026-10-09)
 *   v1.5 = Story Bible: right-click ON a card gives that card's menu (Details · Image editor —
 *          opens the editor directly); right-click on empty board keeps the Add menu. (2026-10-09)
 *   v1.6 = One entity palette (--st-character/location/prop/gold in st-design.css): Bible dock
 *          buttons + right-click menus now match the cards (outline + icon color, glow on hover). (2026-10-09)
 *   v1.7 = Crop fix: the crop box now matches the picture exactly (wide pictures were cut in the wrong
 *          place); Undo in the image editor (Ctrl+Z / ↶ Undo, Ctrl+Shift+Z redo). (2026-10-10)
 *   v1.8 = The screenplay is ONE thing: one record (every line's id + type + words) saved in the
 *          project and online; never re-guessed; anything that tries to reshape it is stopped
 *          loudly (toast + bell); failed saves ring the bell. (2026-10-10)
 *   v1.9 = Shot list ↔ script are one text: hover a shot lights ONLY its words; select words →
 *          only their shots; editing a shot edits the script; the writer's shots survive every
 *          directing style. Characters: speakers + CAPS-introduced (HERMES) + "Make character";
 *          "G..."/"GIVE IT!" are not characters; no "The consequence — partial" shots. (2026-10-10)
 *   v1.10 = Script breakdown: right-click → Mark as (Cast, Featured extra, Background, Prop, Set dressing,
 *          Wardrobe, Makeup/hair, Vehicle/animal, Sound/music) on exact words; Story day per scene;
 *          Breakdown on/off switch. Right-click is the only shot tool (floating pill removed); menus
 *          match the design system. Header: shimmering "Story Town" + version, small logo removed. (2026-10-10)
 *   v1.11 = Quiet header: the Assistant Director is one icon (panel drops down under it,
 *          Ctrl+J, gold dot = new); zoom moved to the bottom bar; side-panel toggle at the end
 *          of the icon row; AD panel 6px corners, grey border (orange only on hover), ⋯ menu. (2026-10-10)
 *   v1.12 = Department desks: Wardrobe / Makeup & Hair desk per character (look columns +
 *          Inspiration, pinned pictures/notes/script lines/links, director's ★ pick → a look,
 *          Compare, image editor as a slim right drawer). Character card: Cast #, scenes/lines/
 *          story days line; resolution + Generate removed; Story day row + script marks in the strip. (2026-10-11)
 *   v1.23 = Muybridge redesign: shot cards (Output node merged in), make-tools bottom bar with industry names,
 *          one change-this-clip menu (Reimagine, Restyle, Extend…), Iconly icons app-wide, house menu look. (2026-10-17)
 *   v1.88 = Timeline safety (no blank/foreign save over a cut, Earlier Saves), every notice in the Bell,
 *          linked shot ↔ sound move together + wire, storyboard pictures as shot first frames (link/swap). (2026-10-21)
 *   v1.89 = Offline media: clips whose file can't be opened are named (bar + Bell), Relink offline media by folder. (2026-10-21)
 *   v1.90 = Offline clips wear a red OFFLINE — click to relink tag on the timeline itself. (2026-10-21)
 *   v1.91 = Relink: Search Folder opens in the XML's folder; File + right-click Relink; amber allow-access vs red OFFLINE; Arrange keeps linked pictures with their videos. (2026-10-21)
 *   v1.92 = Takes show what made them (true size, prompt settings); sizes in the maker's words; FLUX 3 Max + MiniMax H3 Max wired; FLUX.1 Kontext Prompt strength/rewrite in the image tool + AD; Academy. (2026-10-22)
 *   v1.93 = Every picture model shows + always sends the settings that change the picture (image tool + AD); Nano Banana 2.1; Google video on Gemini Omni (Veo retired); Upscaler size really sent; real picture prices. (2026-10-22)
 *   v1.94 = Keyframes (3+ pictures per shot, markers on the shot); the AD: dock/float window fixes, adds on a NEW track (never overrides), project budget + real prices incl. sound + Look up price, Surprise me + land a treatment, Enter while busy is held; Earlier Saves keep 3; Academy Lessons 1.3, 1.4, 2.1. (2026-10-23)
 *   v1.95 = The top-bar AD button opens/closes the docked drawer properly (no overlay, no black gap); new AD personality Margaux. (2026-10-23)
 *   v1.96 = Security update: Next.js 16.4.3 (3 critical + high fixed), sharp 0.35.5, dependency audit fixes; Academy Lesson 2.2 + visual labs + Listen. (2026-10-24)
 *   v1.97 = Genjutsu motion transfer (1080p, real list prices, AD shows price first); image editor black screen fixed; shot Properties in the bottom corner with the existing tools; one Pictures input + gold chain dots, bigger dots; Fan/Row/Stack put pictures above their shot; AD says where results land and never denies a made clip. (2026-10-24)
 *   v1.98 = Honest AD (12-point check: reads before acting, checks every result, one Ctrl+Z per request, asks before deleting, lie check in EN/ES/FR); Ctrl+Z for shot + Bible deletes; Muybridge cable plug/scissors + cut-on-click, Send to timeline, Arrange Timeline/Grid/Stack/Fan; Muybridge crash fix. (2026-10-26)
 *   v1.99 = Coverage (floor plan, cast + camera staging per scene, Coverage page on top of the shot list); the shot list stays on Write as the place shots are made; screenplay import (top menu or the AD) makes scenes + shots tied to their script lines, no doubles; Writer's Room shots tied to script lines. (2026-10-27)
 *   v2.0 = Security release: sign-in required for the website's server, server can't be pointed at private addresses, your Google key never in web addresses, all 19 GitHub security alerts fixed; cloud copy always opens the newest version (sync between browsers); image tool keeps the header + Bin; all earlier takes show; script reader finds curly-quoted names; plus Coverage, Blocking, Prompt Composer, Writer's Room, Bible and Muybridge work since v1.99. (2026-11-02)
 *   v2.1 = Code cleanup (all GitHub code-quality findings: 18 reliability + ~2,100 lines of unused code removed, same behaviour); image tool true full screen, zoom/wheel, Space-drag pan, Download/Delete in the top bar; Storyboard shows your project without picture keys + 'No image engine' warning; Bin scrolls with whole pictures. (2026-11-02)
 * RULE: every version is a NUMBER, never a branch name. Bump the minor (v1.4, v1.5…) for each
 * shipped batch, and tag the commit with the same number (`git tag v1.4`).
 */
// v2.2 = image tool Photoshop basics (layers, selections, transform, brushes), free Object selection / Remove / Depth blur from models.storytown.us, Settings redesign, centered no-engine warning.
// v2.4 = API keys never pass to another person on the same browser + optional 'Also remove my keys' at sign-out; ONE fal.ai key box (no more maker boxes secretly holding the fal key); free, honest fal key check; Light theme: one background grey everywhere, top bar/menus/Coverage/AD/Settings light, dark unchanged. (2026-11-03)
// v2.4.1 = Light theme: Storyboard + Muybridge shot cards, model menu and FILM button light; shot numbers readable. Dark unchanged. (2026-11-03)
// v2.7.1 = One-door lock: an automatic check refuses any new AI call or key list outside the Studio Bridge (today's 662 old spots frozen, may only shrink); your Google key no longer in web addresses (5 spots); Sync lip-sync asks for the fal key it really uses. (2026-11-06)
// v2.9 = Storyi living artwork on the sign-in page; one model list for the shot Model menu and the AD (proven default, maker names, real pixel sizes); owner-only Models tab; new models proven on real keys (Kling 4.0 + Flash, Omni 1.2, Ray 3.2, GPT Image 2.5/2.6, Gen-4.5, Aleph 2.0, Seedance 2.5, Flux 3, Grok 1.5, Hailuo 3); X-Ray house rules for the team. (2026-11-07)
// v2.10 = Muybridge Tools on the canvas (Merge, Alpha Gen/Matte, Refine Details, Upscale, Decompression, Grade) built to the owner's node mockup, engines from the one model grid, Output incl. ProRes 4444; ProRes 4444 export; cloud save brings shots + media back; honest model grid. (2026-11-08)
// v2.11 = Muybridge live-checked via the AD; Preview keeps canvas + AD doors + autosave alive; clip drag by picture, clip-move/relink; AD thinking never the reply, real size names, export save-window lines; X-Ray tab. (2026-11-10)
// v2.12 = Cloud GPU stage 0+1 (your GPU connected right, RunPod key), Lightricks LTX tools on your GPU as full AD tools (exact sizes, 4K/8K, SDR→HDR 16-bit EXR incl. 4K, Matte, Clean Plate, Day to Night, Relight, Colorize, Restore, Sound Effects, New Lines, Ingredients, user LoRA), named-take runs, export names, voice vault/remake, honesty doc. (2026-11-13)
// v2.13 = Training Studio (Pro): train an actor or a look on your cloud GPU from a Story Bible character, checklist + honest settings, training files in your Pro storage, AD training tools. (2026-11-13)
// v2.14 = LTX on your GPU, proven live: Draft → Finish in high quality, Two-Stage + Dev, Extend, Long shot, 4K, Restore/Colorize/Relight; GPU menu redesign with real setup + usual times and a too-long check; AD drawer with LTX tools ▾ and Put in timeline at the playhead; AD honesty fixes + save to cloud. (2026-11-15)
// v2.15 = Script → storyboard from a first real user run: scenes + shots on import, one entry per character/prop/location, First frame | Ingredients as two locked tabs (each sends only its own pictures), real sizes + waits, AD honesty checks tied to the app's facts, no prices outside Usage, spend alarm in the Bell; Give Pro in Observatory; GitHub runs every test + a deploy gate; Next.js security patch. (2026-11-18)
// v2.16 = Finish the film (one Sequence menu action finishes every shot into a second "— Finished" timeline) + Topaz Precision / Creative upscales and Topaz SDR to HDR on the cards; Training Studio (music → picture, previews, captions); Learn docs; every screenplay gets a script read; out-of-credits AI switches over with a plain reason (2026-11-24)
// v2.17 = AD lookup + reads Storyboard notes, Story Bible picture versions + boxes that save, real sizes (no resolution labels), shape per project (4:5, 2.39:1), model names = pay card, Storyboard tidy-up, Run map (owner), personal version ready (sign-in once + licence tick, update notice, security front door). (2026-11-26)
// v2.18 = Green screen through the Merge card (LTX Alpha Gen cut-out, green-spill removal, merged shot = new version, green clip switched off), Premiere/Resolve package with merged master + switched-off layers (ProRes 4444 cut-out, matte), Wan 2.2 Animate Replace + Kling O3 Edit with honest sizes/prices, same model through another vendor, First frame vs Ingredients picked from what the shot has, stable shot letters, security hardening (CSP enforced, rate limits, SSRF guard), useful error pop-ups, personal-copy + Licence 1.1 prep. (2026-11-28)
// v2.20 = Draft to 8K for every video model through one finish door; Change it cards (one face, each model's own settings, honest failures) + AD Change it doors; clip right-click menu redesigned (Take row with model + real size, Label dots, Copy+/Flip, Delete vs Ripple Delete); every take knows its maker + measured size, "↺ Reuse this recipe", one-time repair of takes pointing at another take's file; Bin in real pixels; LTX to latest on fal (2.3 22B, 2.5 Shot Edit); GPT Image 2.6 on fal; weekly fal check + Models page filters. (2026-12-13)
export const APP_VERSION = 'v2.20';
