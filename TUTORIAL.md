<p align="center">
  <img src="demo-reel/assets/logo.svg" width="72" alt="Demo Reel">
</p>

# Tutorial

From zero to a GIF in your README. Ten minutes the first time, three the rest.

## 1. What you need

- Node 18 or newer.
- Chrome or Edge installed. The skill drives one of them; it does not download a browser.
- A web app that starts locally with one command.

Nothing else: no ffmpeg, no gifsicle, no vhs, no video file.

## 2. Install the skill

Pick one location:

```sh
~/.config/opencode/skills/demo-reel     # every project
.opencode/skills/demo-reel              # one project
```

Copy the `demo-reel` folder there and install its dependencies:

```sh
cd ~/.config/opencode/skills/demo-reel && npm install
```

On Windows, a junction keeps a single copy in sync with this repo:

```powershell
New-Item -ItemType Junction `
  -Path "$env:USERPROFILE\.config\opencode\skills\demo-reel" `
  -Target "F:\path\to\this\repo\demo-reel"
```

Skills are discovered on save, so no restart is needed. If the skill does not
show up, run `/reload` in OpenCode.

## 3. Use it from OpenCode

Open OpenCode in the app you want to record — the folder with `package.json`:

```sh
cd ~/code/my-app
opencode
```

Then ask for it in plain language:

```
I just finished this app. Use demo-reel to record a GIF of the main flow and
put it in the README.
```

Or name the skill explicitly if the agent does not pick it up:

```
@demo-reel record a GIF of the checkout flow and embed it
```

What happens next:

1. The agent reads `package.json` and your routes, and proposes a `demo.yaml`.
2. It shows you the scenario **before** recording. This is where you say "click
   Filters first" or "start at /demo".
3. It asks permission to run commands. Accept: without a shell it cannot start
   your app.
4. It records, verifies, and updates the README.

You do one thing at the end: **open the GIF and look at it**. The skill checks
frames and errors automatically, but only you can judge whether the demo tells
the story well.

## 4. Use it by hand

Same thing, four commands. Run them from your app folder.

Create the scenario the first time:

```powershell
Copy-Item "$env:USERPROFILE\.config\opencode\skills\demo-reel\templates\demo.yaml" .\demo.yaml
```

Edit it. A minimal working file:

```yaml
description: "Create a task"
steps:
  - goto: /
  - wait: 500
  - click: "#new-task"
  - type: { selector: "#title", value: "My first task" }
  - click: "button[type=submit]"
  - expect: "text=My first task"
  - wait: 800
```

Record:

```powershell
node "$env:USERPROFILE\.config\opencode\skills\demo-reel\scripts\record-web.mjs"
```

```
demo-reel: starting "npm run dev"
demo-reel: app responding at http://localhost:5173
demo-reel: recording with chrome at http://localhost:5173

demo-reel: demo
  file      F:\...\docs\demo.gif
  size      0.68 MB (budget 5 MB)
  frames    40 GIF / 78 captured
  duration  7.4s
  issues    none
```

Verify:

```powershell
node "$env:USERPROFILE\.config\opencode\skills\demo-reel\scripts\inspect-gif.mjs"
```

`checks passed` means the frames are not blank, the recording is not frozen, the
file is under budget, and no blocking runtime issue was found.

Embed:

```powershell
node "$env:USERPROFILE\.config\opencode\skills\demo-reel\scripts\embed-readme.mjs" --image docs/demo.gif --alt "Demo"
```

Commit:

```powershell
Add-Content .gitignore ".demo/"
git add docs/demo.gif demo.yaml .gitignore README.md
git commit -m "docs: demo gif"
```

## 5. Several demos

One file per flow. Every `demo*.yaml` in the repo root is a demo:

| File | Name | GIF |
| --- | --- | --- |
| `demo.yaml` | `demo` | `docs/demo.gif` |
| `demo-checkout.yaml` | `checkout` | `docs/demo-checkout.gif` |

```powershell
node "...\record-web.mjs" --all
node "...\inspect-gif.mjs" --all
node "...\embed-readme.mjs" --all
```

`--all` starts the app once, records each demo in a fresh browser context, and
keeps going when one fails. You get one summary at the end, so you fix every
broken demo in a single pass.

`--all` on the embed step writes a gallery instead of a single image:

```md
<!-- demo:gallery:start -->
## Demos

### Create a task
![Create a task](docs/demo.gif)

### Checkout
![Checkout](docs/demo-checkout.gif)
<!-- demo:gallery:end -->
```

Order comes from `order`, captions from `description`. Use a gallery or single
blocks, not both, or the same GIF appears twice.

## 6. Reading the output

| Path | What it is |
| --- | --- |
| `docs/demo.gif` | The GIF. Commit it. |
| `demo.yaml` | The scenario. Commit it. |
| `.demo/demo/preview/*.png` | Four frames (start, ⅓, ⅔, end) to check quality. |
| `.demo/demo/meta.json` | Size, frames, duration, issues. |
| `.demo/demo/issues.json` | Runtime problems found while recording. |
| `.demo/demo/failure.png` | Only on failure: the page at the moment it broke. |

`.demo/` is scratch space. Ignore it in git; the skill tells you to add it.

## 7. Troubleshooting

| Message | Meaning | Fix |
| --- | --- | --- |
| `app not reachable after 60000ms` | The dev server never answered. | Read the printed log, then set `url` and `start` in the YAML. |
| `step 5 failed: {"click":...}` | The selector was not found. | Fix the selector, or add a `wait` before it. |
| `Timeout ... waitFor` | Same, after `elementTimeout` (10 s). | Inspect the element in your browser and copy a stable selector. |
| `fail pageerror ...` | The app throws a real exception. | Fix the app. The scenario is not the problem. |
| `looks blank` | A preview frame is empty or still loading. | Raise `settle`, add `wait: 600` after the first step. |
| `over the 5 MB budget` | The GIF is too heavy. | `viewport.width: 900`, `colors: 128`, fewer steps. |
| `Unable to find element` in the overlay log | The page navigated and lost the overlay. | Add a `wait` after the navigation. |
| A 40 KB GIF of nothing | The page barely changes. | The scenario has no story: add real actions. |

A blocking issue writes the GIF anyway and exits with code 1. You can look at
the result, but CI or the agent will refuse to call it done.

## 8. The logo

`assets/logo.svg` is the mark used in this README, and `assets/social-preview.png`
is the 1280×630 image for the repository's social preview.

Regenerate the PNG after changing the wordmark:

```powershell
node demo-reel/scripts/render-social.mjs
```

It uses the same installed Chrome as the recorder and verifies the output size
and that the image is not blank. Uploading it is manual: repository
**Settings → Social preview**. GitHub has no API for that field.

## 9. What to commit

```
docs/*.gif          yes   the result
demo*.yaml          yes   the scenario, so the demo is reproducible
README.md           yes
.demo/              no    scratch: previews, metadata, failure shots
```
