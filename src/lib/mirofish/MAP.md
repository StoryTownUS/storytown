# src/lib/mirofish — MiroFish (writers' room / crew persona simulation) helpers

- `index.ts` — barrel export.
- `seed-serializer.ts` — `serializeProjectForMiroFish`: the project → MiroFish seed text.
- `persona-configs.ts` — WRITERS_ROOM_PERSONAS / FILM_CREW_PERSONAS, `getPersonasForMode`, `getPersonaById`.
- `types.ts` — MiroFishMode and friends.
- `simulation-id.ts` — `isMirofishSimulationId` (`/^[\w-]{1,64}$/`) + `BAD_SIMULATION_ID_LINE`.

Connects: `src/app/api/mirofish/{start,status,report,chat}` call the MiroFish server (`MIROFISH_URL`).

## Traps
- A simulation id goes into the MiroFish URL PATH: every route checks `isMirofishSimulationId` first (400 otherwise).
  Lock: `src/__tests__/security-hardening-lock.test.ts`. Route files may export only Next's names — helpers live here.
