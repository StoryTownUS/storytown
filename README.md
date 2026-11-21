# Story Town

A story-first creative tool for telling longer stories: films, series and ads. You start from a screenplay or a
free-form script. Story Town reads it, breaks it down (characters, locations, props), and helps you build it into a
story bible, coverage, a storyboard, shots and a cut, with an assistant director (the AD) that uses the same tools you do.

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
cp .env.example .env.local   # then fill in your own values (see below)
npm run dev                  # http://localhost:3000
```

The app runs on your own **Supabase** project (sign-in, cloud saving and storage) and, optionally, **Stripe** for
paid plans. The names it reads from `.env.local` include `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_ADMIN_EMAILS` and `NEXT_PUBLIC_APP_URL`. Database migrations are in
`supabase/migrations/`. AI provider keys are NOT set here: each user adds their own in the app's Settings.

Checks: `npx tsc --noEmit` (required), `npm test`, `npm run check:locks`.

## Finding your way
Every folder has a `MAP.md` that says what is in it. `AGENTS.md` holds the house rules for anyone (human or AI) who
changes the code, and `LOCKS.md` lists decisions that tests keep from being undone.

## Credits
Story Town is made by Thinking Monkeys. It stands on open work by many others (see `/credits`), especially
Lightricks (LTX), ComfyUI and fal.
