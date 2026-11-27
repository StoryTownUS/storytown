# src/components/open-thought — Open Thought host (AD's eyes + shortcuts)

The standalone Open Thought floating panel/orb is RETIRED (archived in
`src/_legacy/open-thought/`). What remains is only the host that keeps the AD's context and
shortcuts alive.

## Files
- `OpenThoughtProvider.tsx` — the AD host mounted once in `src/app/layout.tsx`. It:
  (1) keeps `PageContext` in sync with the route (`useADPageContextSync`),
  (2) installs the Bin auto-indexer + the AD research record host,
  (3) an EMPTY project opens the AD with the welcome (AD-F3: `welcomeEmptyProject`, once per project per
      session, also on reload; `suppressAutoOpen` only keeps it shut on projects WITH work),
  (4) wires the global shortcuts — Cmd/Ctrl+Shift+T toggles the AD overlay, Escape closes it,
  (5) renders `<AssistantDirectorOverlay />` inside the workspace.
  It opens the AD via `useADConversationStore` (`openOverlay`/`closeOverlay`) — never
  `open-thought-store.isOpen`.
- `MarkdownContent.tsx` — markdown renderer used by the AD thread.

## Connections
- Reads `useOpenThoughtStore((s) => s.pageContext.page)` only — the store is page-context only.
- The AD's thread/overlay state is `useADConversationStore` (`src/stores/ad-conversation-store.ts`).

## Traps
- Do NOT re-add a second Open Thought panel/orb here — the AD is the single face (owner rule,
  "no second competing presence on screen"). Any deep-tools renderer belongs INSIDE the AD overlay
  and should read `ad-conversation-store`, not a revived `open-thought-store`.
