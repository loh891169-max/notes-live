# CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

---

# This project: Notes Live

A drawing and note-taking web app. Notebooks live in the browser (IndexedDB); there is no backend. Optional sync uploads notebooks to the user's own GitHub repo.

**Stack:** Vite, React 19, TypeScript (strict, unused code is an error), zustand, idb.

**Commands**
- `npm run dev`: local server
- `npm run build`: type-check, then build
- `npm test`: unit tests (vitest, `src/test/`, Node with no DOM, so pass plain objects rather than DOM types)
- `npm run test:e2e`: browser tests (Playwright, `e2e/`)

**Where things are**
- `src/canvas/`: drawing, geometry, pages, zoom and text measuring. Reuse what is here (`zoomAt`, `zoomBy`, `keepOnPage`, `pageRect`, `TEXT_FONT`) instead of writing the maths again.
- `src/components/notebook/`: the editor. `CanvasStage.tsx` handles pointers (pen, touch, palm rejection), `useShortcuts.ts` handles keys.
- `src/state/`: zustand stores (`editor.ts` holds the open notebook and undo history).
- `src/db/`: IndexedDB access and the data types.
- `src/lib/`: backup files, GitHub sync, text drafts and routing.

**Rules that are easy to break**
- Opening a notebook must not save it: a save marks it as changed for GitHub sync on every device.
- Palm rejection in `CanvasStage` `onPointerDown` is delicate. Run `e2e/pencil.spec.ts` after touching it.
- The GitHub token stays in localStorage and is only ever sent to api.github.com.
- Fonts are bundled (`@fontsource-variable/instrument-sans`). Do not load anything from third-party hosts.

**Deploy:** pushing to `main` builds and deploys the site with Cloudflare Workers Builds.
