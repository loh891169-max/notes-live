# AGENTS.md

## How to work

- **Think first.** State assumptions. If a request has several readings or something is unclear, ask instead of picking silently. Say when a simpler approach exists.
- **Keep it simple.** No features, abstractions, options or error handling beyond what the task needs. If 200 lines could be 50, rewrite it.
- **Change only what you must.** Match the existing style; don't reformat or refactor nearby code. Remove what your change made unused; mention other dead code rather than deleting it. Every changed line should trace to the request.
- **Verify.** Turn the task into a check (a failing test for a bug, tests passing before and after a refactor) and loop until it passes. For multi-step work, give a short plan with a check per step.

# This project: Notes Live

A drawing and note-taking web app. Notebooks live in the browser (IndexedDB); there is no backend. Optional sync uploads notebooks to the user's own GitHub repo.

**TypeScript is strict:** unused code is an error.

**Commands**
- `npm test`: unit tests (vitest, `src/test/`, Node with no DOM, so pass plain objects rather than DOM types)
- `npm run test:e2e`: browser tests (Playwright, `e2e/`)

**Where things are**
- `src/canvas/`: drawing, geometry, pages, zoom and text measuring. Reuse what is here (`zoomAt`, `zoomBy`, `keepOnPage`, `pageRect`, `TEXT_FONT`) instead of writing the maths again.
- `src/components/notebook/`: the editor. `CanvasStage.tsx` handles pointers (pen, touch, palm rejection), `useShortcuts.ts` handles keys.

**Rules that are easy to break**
- Opening a notebook must not save it: a save marks it as changed for GitHub sync on every device.
- The canvas keeps its picture between frames (`src/canvas/layer.ts`) and redraws only what changed. Never change an object in place, and add anything drawn outside its `bbox` to `overhang`. Run `e2e/layer.spec.ts` after touching drawing.
- Palm rejection in `CanvasStage` `onPointerDown` is delicate. Run `e2e/pencil.spec.ts` after touching it.
- The GitHub token stays in localStorage and is only ever sent to api.github.com.
- Fonts are bundled (`@fontsource-variable/instrument-sans`). Do not load anything from third-party hosts.

**Deploy:** pushing to `main` builds and deploys the site with Cloudflare Workers Builds.
