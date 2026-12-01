---
name: Demo Reel
description: Record a short GIF demo of a web app and embed it in the repository README. Use when a web app is finished, or when the user asks for a demo, GIF, preview, recording, screencast, or a README showcase of a running app.
---

# Demo Reel

Record a real session of a web app with Playwright and turn it into an optimized
GIF embedded in the README. Supports several demos per repo.

The recording follows `demo*.yaml` in the app repo. It is deterministic: no
improvisation, no invented screenshots.

This skill is for **web apps only** (Vite, Next, Nuxt, Astro, SvelteKit, plain
HTML). Desktop and CLI apps are out of scope.

## Prerequisites

Check that `node_modules` exists in this skill's directory. If it does not:

```sh
cd "<this skill's directory>" && npm install
```

A browser is required. The recorder tries Chrome, then Edge, then Playwright's
bundled Chromium, and stops with a clear message if none work.

## Workflow

### 1. Find the app root

It is the directory with `package.json` or `index.html`. Confirm it with the user
if the repo has several.

### 2. Get or create the scenario files

Look for `demo*.yaml` at the app root.

- No file: copy `templates/demo.yaml` to `demo.yaml`.
- Several flows: one file each, `demo.yaml` plus `demo-<flow>.yaml`.

To fill a scenario in:

1. Read `package.json` (`scripts`, dependencies) and the app routes.
2. Pick the 3-6 actions that best explain the product. Short beats long.
3. Add `expect` after every state change that matters.
4. Write a `description`, it becomes the gallery caption.
5. Show the scenarios to the user before recording.

Read `references/scenario.md` for every step type, the runtime checks, port
detection and size tuning.

### 3. Detect the start command (optional sanity check)

```sh
node "<this skill's directory>/scripts/detect-app.mjs" "<app root>"
```

If the guess is wrong, set `url` and `start` in the YAML. Do not edit the detect
script for one project.

### 4. Record

One demo:

```sh
node "<this skill's directory>/scripts/record-web.mjs" --cwd "<app root>"
```

All demos in the repo (shared server, one context each):

```sh
node "<this skill's directory>/scripts/record-web.mjs" --cwd "<app root>" --all
```

`--all` keeps going when one demo fails and reports every result at the end. Fix
only the ones marked `fail`.

`--strict` (or `strict: true` in the YAML) turns every warning into a failure.

### 5. Verify — do not skip this

```sh
node "<this skill's directory>/scripts/inspect-gif.mjs" --cwd "<app root>" --all
```

It exits non-zero when:

- a preview frame is blank or nearly empty
- the first and last frames are identical (frozen page)
- the GIF is over the size budget
- the recording collected blocking runtime issues (uncaught exception, 5xx)

The recorder already prints `issues` with their kind: `pageerror`, `console`,
`request`, `network`, `dom`. Those are real problems in the app, not in the
scenario — fix the app, or relax the level in `checks` if the source is a
harmless third party.

If your model accepts image input, also open the four preview PNGs under
`<app root>/.demo/<name>/preview/`.

Retry at most 3 times per demo, then report the problem with the
`.demo/<name>/failure.png` screenshot.

### 6. Embed in the README

Single demo:

```sh
node "<this skill's directory>/scripts/embed-readme.mjs" --cwd "<app root>" --name demo --image docs/demo.gif --alt "Demo"
```

Several demos, as a gallery:

```sh
node "<this skill's directory>/scripts/embed-readme.mjs" --cwd "<app root>" --all
```

Use one style or the other, not both, or the same GIF appears twice. Both are
idempotent: running them again replaces the block instead of duplicating it.

### 7. Clean up and report

- Add `.demo/` to the app repo `.gitignore` if it is not there.
- Commit the GIFs and the `demo*.yaml` files; never commit `.demo/`.

Report to the user: one line per demo with its path, size in MB, duration and
how many issues were found.

## Rules

- Never fabricate a demo. If the app does not start, report the error.
- Keep each GIF under 5 MB. Over budget: fewer steps, `viewport.width: 900`,
  `colors: 128`, `maxFrames: 60`.
- Prefer `type` over `fill` so the viewer sees the input happen.
- One hero GIF per project. If there are several flows, keep `demo.yaml` as the
  main story and let the gallery carry the rest.
- The app must be runnable locally with no login. If there is a login wall,
  record a public route or add the login steps to the scenario.
