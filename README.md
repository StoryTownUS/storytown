# Story Town

**Story Town is a story-first creative tool for telling longer stories, from a screenplay or a free-form script all
the way to a finished film, series or ad.**

It reads your script and builds your Story Bible (characters, places, props), then Coverage, the storyboard and every
shot. In **Muybridge** you create and animate: pictures, video, voices, sound and music-driven motion, with 120+ models
under their makers' own names. You run them on your own keys or your own GPU, train your own LoRAs, and cut it all
together with Premiere-style keys. Your Assistant Director works beside you with the same tools you use.

Live app: https://storytown.us

## The open alternative

Most AI video apps start with a prompt and sell you credits. **Story Town starts with your story.**

Develop an idea, script, or creative brief into a connected visual story. Story Town carries your creative direction
through characters, places, scenes, and shots, helping the pieces work together instead of becoming a pile of
unrelated generations.

**Your authorship stays at the center.** The ideas and creative decisions are yours; AI helps you bring them to life.
Story Town keeps your story connected throughout the process, so what you create reflects your vision.

**No credits. No markup. No lock-in.** Connect your own AI provider keys and pay providers directly, or run open-source
models on your own hardware or on cloud computers. Choose where your models run and which tools you use.

The code is open to inspect, run, and adapt. Shape Story Town around your process. It keeps evolving, on the side of
the people making the work.

| What you need | Usually done in… | In Story Town |
|---|---|---|
| **From script to screen** (films, ads, vertical videos, series as episodes in one script) | Utopai PAI, invideo, Martini, M Studio, Katalist, Saga, Dreamina, ImagineArt, Figma Weave | Write → Story Bible → Coverage → storyboard → timeline, with your Assistant Director |
| **Cast, places and directing each shot** | Artlist Studio, Higgsfield | Story Bible picture versions, shot-by-shot directing |
| **Many models on one canvas** | Krea, Freepik Spaces, FLORA, Morphic, Luma | The Muybridge canvas, 120+ models under their makers' names |
| **One maker's own video app** | Runway, Kling, Google Flow, Moonvalley | The same makers (Runway, Kling, Google's Gemini and Veo), on your own keys, side by side (Moonvalley coming) |
| **Music videos and motion** | Kaiber, OpenArt | Audio-to-video models that move to your music, plus beat-synced shots |
| **Voices, sound and music** | ElevenLabs | ElevenLabs, on your own key |
| **Finishing** | Adobe Firefly → Premiere | Premiere-style keys and a hand-off package for Premiere or DaVinci Resolve |

**Only in Story Town: proof that the work is yours, and each AI maker's own published price, with no cut.**

Names belong to their owners. Story Town isn't connected to any of them.

## Proof of authorship
In a world full of AI content, Story Town can prove the work is yours.
- **Every creative step is recorded** as you work: your writing, your choices, what you asked the AI and what it
  gave back. The record lives on your computer and is signed by it. It holds **fingerprints only, never your story**.
- **Sealed and stamped.** When you export, the record is sealed, confirmed by Story Town's server through your free
  account, and stamped on the **Bitcoin** blockchain (OpenTimestamps; the stamp completes within a few hours), so the
  date can't be faked later, by anyone,
  including us.
- **Built into your files.** Exported files carry **Content Credentials** (the C2PA standard), signed by Story Town's server through your free
  account, saying who made them
  and how.
- **Anyone can check it**, at storytown.us/verify or with the open checker in `tools/authorship-verify/`. No account
  needed to check.

None of the AI video apps we compared offers this.

## Your keys, your GPU, no cut
- **Bring your own keys.** You connect your own AI provider accounts (fal, Google, OpenAI, ElevenLabs, …). Your keys
  stay on your computer and go from it straight to the provider for each run. Story Town takes no cut of what you spend.
- **Your own GPU, if you want one.** Rent a cloud GPU from the app, or connect your own ComfyUI, to run open models
  such as LTX and train your own LoRAs.

## Licence: source available
Story Town is released under the **Story Town Community License** (see `LICENSE`). In short:
- **Free, one person, one account.** Everyone who uses Story Town signs in once with their own free Story Town
  account and accepts the licence. Read it, run it on your own computer, change it.
- **Schools and teachers: free**, as long as every student uses their own account.
- **Needs a paid licence, at any size:** hosting Story Town for other people (a website, an online service or a shared
  server), or several people sharing one copy or one sign-in.
- **Companies at $1M a year or more** need a paid licence for work use. Contact ale@thinkingmonkeys.us.
- **No competing tools** without a paid licence: you may not turn Story Town, or any part of its code, into another
  story-making tool or service, and a renamed copy counts. **What you make with Story Town is always yours**, to sell too.
- **Must stay in every copy:** the Story Town name, the credits page (`/credits`) and `THIRD-PARTY-NOTICES.md`, the
  licence, and the Story Town sign-in. They may not be removed, hidden or bypassed.

It is "source available", not OSI open source, because of these limits.

## Security & transparency
<!-- Badges: ONLY GitHub's own live status of workflows that run in THIS repo. They show no status until the repo is
     public and each workflow has run once on main. No Scorecard badge (not set up), no OpenSSF Best Practices badge
     (the licence is not eligible). Add a badge only for a check that really runs here. -->
[![CodeQL](https://github.com/StoryTownUS/storytown/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/StoryTownUS/storytown/actions/workflows/codeql.yml)
[![Typecheck](https://github.com/StoryTownUS/storytown/actions/workflows/typecheck.yml/badge.svg?branch=main)](https://github.com/StoryTownUS/storytown/actions/workflows/typecheck.yml)

- **Found a security hole?** Please report it privately, never in a public issue: see `SECURITY.md`.
- **Software parts list in every release:** `sbom.cdx.json` (OWASP CycloneDX) lists every production npm package,
  and `THIRD-PARTY-NOTICES.md` gives each one's licence and repository, plus the models and code in `src/lib/credits.ts`.
- **Checked on GitHub:** CodeQL scans the code every week and on request; Dependabot watches the packages and the
  GitHub Actions for updates and known holes.
- **Source available, independent review welcome.** Read it, run it, test it, tell us what you find.
- **"Installed locally" does NOT mean "AI runs locally".** Story Town sends your prompts and media to the AI maker you
  pick, on your own keys. Only your own GPU / ComfyUI keeps everything on your machine.

## Not included (get your own)
- **Iconly Pro icons.** This copy comes with free icons (Lucide). Story Town's own icons are Iconly Pro, a paid set
  whose licence does not allow sharing the files.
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
npm run build      # once (and again after each update) — takes a minute or two
npm start          # then open http://localhost:3000
```

The first time it opens, tick the licence and **sign in once with your free Story Town account** (create one at
storytown.us). After that it opens straight into your projects, and your work is saved on this computer. No database
setup is needed. Add your own AI keys in **Settings** (each maker bills you directly). The account is how you get
updates and your proof of authorship.

### For developers
`npm run dev` runs Story Town in development mode: it picks up code changes as you save, but each page is built the
first time you open it, so pages can take many seconds to appear. For everyday use, `npm run build` + `npm start`.

Checks: `npx tsc --noEmit` (required), `npm test`, `npm run check:locks`.

## Finding your way
Every folder has a `MAP.md` that says what is in it. `AGENTS.md` holds the house rules for anyone (human or AI) who
changes the code, and `LOCKS.md` lists decisions that tests keep from being undone.

## Credits
Story Town is made by Alejandro Renteria. It stands on the open work of many others: see `/credits`.
