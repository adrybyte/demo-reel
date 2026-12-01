# Scenario reference

`demo.yaml` is the script the recorder follows. It is committed to the app repo
and is deterministic: the same file produces the same recording.

## One file per demo

| File | Name | GIF |
| --- | --- | --- |
| `demo.yaml` | `demo` | `docs/demo.gif` |
| `demo-checkout.yaml` | `checkout` | `docs/demo-checkout.gif` |
| anything + `name: onboarding` | `onboarding` | `docs/demo-onboarding.gif` |

Any `demo*.yaml` in the repo root is picked up by `--all`. Files are sorted by
`order`, and the default demo always goes first.

## Top-level keys

| Key | Default | Meaning |
| --- | --- | --- |
| `name` | from filename | Demo id. Also used for the README markers. |
| `description` | empty | Caption used in the README gallery. |
| `order` | `0` for `demo`, `100` otherwise | Gallery order. |
| `url` | auto-detected | Where the app is served. Set it when the port is unusual. |
| `start` | auto-detected | Command that starts the app. Use `{port}` if the command needs the port. |
| `output` | `docs/<name>.gif` | GIF path, relative to the repo root. |
| `strict` | `false` | Promote every warning to a blocking issue. |
| `viewport.width` | `1000` | Capture width in CSS pixels. This is the GIF width. |
| `viewport.height` | `640` | Capture height. Content below the fold is not recorded. |
| `colors` | `256` | GIF palette size. `128` shrinks the file noticeably. |
| `maxMb` | `5` | Budget. Above it the recorder prints a warning. |
| `maxSeconds` | `25` | Recording stops here even if steps remain. |
| `maxFrames` | `90` | Frames above this are merged. Lower it to shrink the file. |
| `timeout` | `60000` | Milliseconds to wait for the app to respond. |
| `elementTimeout` | `10000` | Milliseconds to wait for a selector before failing. |
| `settle` | `900` | Milliseconds of quiet after the first page load. |
| `stepDelay` | `320` | Pause after every action, in milliseconds. |
| `typeDelay` | `45` | Delay between keystrokes. |

## Runtime checks

While recording, the skill listens for problems and reports them at the end.
`fail` blocks the run (exit code 1); `warn` only reports.

```yaml
checks:
  pageErrors: fail # uncaught exception
  serverErrors: fail # 5xx response
  clientErrors: warn # 4xx response
  consoleErrors: warn # console.error
  dom: ["application error", "cannot read propert"] # page text at the end
  ignore: ["*analytics*", "*/favicon.ico"] # url patterns to skip
```

`favicon.ico`, `*.map` and `net::ERR_ABORTED` are ignored by default.

`strict: true` turns every warning into a failure — useful right before you
publish.

## Steps

Every step is a map with one key. They run in order.

```yaml
steps:
  - goto: /dashboard
  - click: "text=New item"
  - type: { selector: "#title", value: "First task" }
  - expect: "text=First task"
```

| Step | Example | Notes |
| --- | --- | --- |
| `goto` | `goto: /settings` | Relative to the server URL. |
| `click` | `click: "button:has-text('Save')"` | The cursor moves first, then clicks. |
| `type` | `type: { selector: "#q", value: "demo" }` | Visible typing, keystroke by keystroke. |
| `fill` | `fill: { selector: "#q", value: "demo" }` | Instantly sets the value. Use for long text. |
| `press` | `press: Enter` | Keyboard key. Playwright key names. |
| `hover` | `hover: ".card"` | Moves the cursor over the element. |
| `scroll` | `scroll: 500` or `scroll: "#footer"` | Pixels or into view. |
| `wait` | `wait: 700` | Milliseconds. |
| `expect` | `expect: "text=Saved"` | **Fails the recording** if the element never appears. |
| `caption` | `caption: "Create a booking"` | Label shown at the bottom of the frame. |

Selectors are Playwright selectors. `text=`, `role=`, `data-testid=`, CSS and
`>>` chaining all work.

## Why `expect` matters

`expect` turns the demo into a smoke test. If the flow breaks, the recorder
exits non-zero and writes `.demo/<name>/failure.png` instead of publishing a
broken GIF. Put an `expect` after every meaningful state change.

## Port detection

| Framework | Port |
| --- | --- |
| Vite, SvelteKit, Solid | 5173 |
| Next, Nuxt, Remix, CRA | 3000 |
| Astro | 4321 |
| Angular | 4200 |
| Vue CLI | 8080 |
| Plain `index.html` | a free port chosen at runtime |

The recorder parses the start command output for a `localhost:PORT` URL and
prefers it over the guess, so a wrong guess is usually recovered.

If nothing works, set both `url` and `start` in `demo.yaml`.

## README blocks

Each demo owns a marker pair, so several GIFs coexist:

```md
<!-- demo:start -->                     <!-- demo:checkout:start -->
![Demo](docs/demo.gif)                  ![Checkout](docs/demo-checkout.gif)
<!-- demo:end -->                       <!-- demo:checkout:end -->
```

Or one gallery with every demo:

```md
<!-- demo:gallery:start -->
## Demos

### Add a task
![Add a task](docs/demo.gif)
<!-- demo:gallery:end -->
```

Use one style or the other, not both, or the same GIF appears twice.

## Making the GIF smaller

In order of impact:

1. Cut steps. Eight seconds of story beats fifty seconds of scrolling.
2. `viewport.width: 900` (or `800`).
3. `colors: 128`.
4. `maxFrames: 60`.
5. Remove long `wait` steps. Static frames are merged automatically, so a long
   `wait` costs almost nothing — but avoid animations during idle time.

## Common problems

| Symptom | Fix |
| --- | --- |
| Blank or white preview frames | Raise `settle`, add `wait: 600` after the first step. |
| Cursor in the corner, no clicks | The overlay failed to mount; the step selector never resolved. |
| GIF cuts off mid-action | Raise `maxSeconds`. |
| "app not reachable" | The dev server failed. Check the printed log, then set `url` and `start`. |
| `pageerror ... Unable to find an element` | The app really is throwing. Fix the app, not the scenario. |
| Noise from a third-party embed | Add it to `checks.ignore`. |
| Recording fails on a login wall | Add steps that log in first, or point `url` at a public demo route. |
| Very slow recording | Long `wait` steps dominate. Shorten them. |
