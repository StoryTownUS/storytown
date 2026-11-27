# Story Town

**Story Town is a story-first creative tool for telling longer stories, from a screenplay or a free-form script all
the way to a finished film, series or ad.**

It reads your script and builds your Story Bible (characters, places, props), then Coverage, the storyboard and every
shot. In **Muybridge** you create and animate: pictures, video, voices, sound and music-driven motion, with 150+ models
under their makers' own names. You run them on your own keys or your own GPU, train your own LoRAs, and cut it all
together with Premiere-style keys. Your Assistant Director works beside you with the same tools you use.

Live app: https://storytown.us

## Your keys, your GPU, no cut
- **Bring your own keys.** You connect your own AI provider accounts (fal, Google, OpenAI, ElevenLabs, …). Your keys
  stay in your browser and go straight to the provider for each run. Story Town takes no cut of what you spend.
- **Your own GPU, if you want one.** Rent a cloud GPU from the app, or connect your own ComfyUI, to run open models
  such as LTX and train your own LoRAs.

## Licence: source available
Story Town is released under the **Story Town Community License** (see `LICENSE`). It follows the model of
Lightricks' LTX community licence:
- **Free** for individual creators and small teams **under $1,000,000 a year in revenue**: use it, change it, run
  it, build on it.
- **Companies at $1M a year or more** need a paid licence for commercial use. Contact ale@thinkingmonkeys.us.
- **No competing products:** you may not use it to make a product that competes with Story Town without a paid licence.

It is "source available", not OSI open source, because of that revenue line.

## Security & transparency
<!-- Badges: ONLY GitHub's own live status of workflows that run in THIS repo. They show no status until the repo is
     public and each workflow has run once on main. No Scorecard badge (not set up), no OpenSSF Best Practices badge
     (the licence is not eligible). Add a badge only for a check that really runs here. -->
[![CodeQL](https://github.com/StoryTownUS/storytown/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/StoryTownUS/storytown/actions/workflows/codeql.yml)
[![Typecheck](https://github.com/StoryTownUS/storytown/actions/workflows/typecheck.yml/badge.svg?branch=main)](https://github.com/StoryTownUS/storytown/actions/workflows/typecheck.yml)

- **Found a security hole?** Please report it privately, never in a public issue: see `SECURITY.md`.
- **Software parts list in every release:** `sbom.cdx.json` (OWASP CycloneDX) lists every production npm package,
  and `THIRD-PARTY-NOTICES.md` gives each one's licence and repository, plus the models and code in `src/lib/credits.ts`.
- **Checked on GitHub:** CodeQL scans the code on every change and weekly; Dependabot watches the packages and the
  GitHub Actions for updates and known holes.
- **Source available, independent review welcome.** Read it, run it, test it, tell us what you find.
- **"Installed locally" does NOT mean "AI runs locally".** Story Town sends your prompts and media to the AI maker you
  pick, on your own keys. Only your own GPU / ComfyUI keeps everything on your machine.

## Not included (get your own)
- **Iconly Pro icons.** Story Town's icons are Iconly Pro, a paid set. Their licence does not allow sharing the files,
  so they are not in this copy. The app runs without them and shows plain placeholders. To use them, buy your own
  Iconly licence and put the files in `public/icons/iconly/` (the file names the app expects are in
  `src/components/icons/iconly-picks-data.ts`).
- **Voice samples.** The voice previews are made with provider voices and are not included. Make your own with your
  own key, into `public/voice-samples/`.
- **AI models.** Models are downloaded from their makers when you use them, under the makers' licences. Some are
  **non-commercial** (for example FLUX.1 [dev]); check each model's licence before commercial use.

Every outside piece of code, model and workflow Story Town uses is credited, with its licence, in
`src/lib/credits.ts` (shown in the app at `/credits`).

## Run it
Requires Node 22 or newer.

```bash
npm install
npm run dev        # then open http://localhost:3000
```

That's all. Story Town opens straight into your projects, and everything is saved on this computer. Add your own AI
keys in **Settings** (each maker bills you directly). No database or account setup is needed.

Checks: `npx tsc --noEmit` (required), `npm test`, `npm run check:locks`.

## Finding your way
Every folder has a `MAP.md` that says what is in it. `AGENTS.md` holds the house rules for anyone (human or AI) who
changes the code, and `LOCKS.md` lists decisions that tests keep from being undone.

## Credits
Story Town is made by Alejandro Renteria. It stands on the open work of many others: see `/credits`.
