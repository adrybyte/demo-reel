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

The installer already runs `npm install`. To check an installation, run:

```sh
node "<this skill's directory>/scripts/doctor.mjs"
```

If it reports missing packages, install them once:

```sh
cd "<this skill's directory>" && npm install --omit=dev
```

A browser is required. The recorder tries Chrome, then Edge, then Playwright's
bundled Chromium, and stops with a clear message if none work. The doctor checks
the same three and names the one it found.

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
5. Do not show the scenario before recording unless the flow is ambiguous. If
   the app is small and has one obvious happy path, record it and include the
   scenario in the final report so the user can ask for changes.

Ask one question first only when the choice is genuinely the user's:

- several unrelated flows compete for the hero GIF
- the app needs a login and no public route tells the story
- the start route is unclear

Never ask the user to choose a CSS selector or to understand step syntax. Use
`references/scenario.md` and the app source to decide.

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
how many issues were found. Include the `demo*.yaml` files so the user can see
what was recorded and ask for a different story.

## Talking to the user

The person asking may not know what Node, a selector or a dev server is. Report
outcomes, not internals:

- "Chrome is not installed. Download it from https://www.google.com/chrome/ and
  tell me when it is done." — not a Playwright launch stack trace.
- "The app did not start. The command failed with: <one line>." — not the full
  server log.
- "The GIF is in docs/demo.gif: 2.1 MB, 7 seconds, no runtime errors." — not the
  frame table.

Fix a failed recording yourself when the fix is mechanical: a selector that
moved, a missing `wait`, a detected port. Ask only when the decision belongs to
the user: which flow to show, what text should appear, whether a login is fine.

## Rules

- Never fabricate a demo. If the app does not start, report the error.
- Keep each GIF under 5 MB. Over budget: fewer steps, `viewport.width: 900`,
  `colors: 128`, `maxFrames: 60`.
- Prefer `type` over `fill` so the viewer sees the input happen.
- One hero GIF per project. If there are several flows, keep `demo.yaml` as the
  main story and let the gallery carry the rest.
- The app must be runnable locally with no login. If there is a login wall,
  record a public route or add the login steps to the scenario.
