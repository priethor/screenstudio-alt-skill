---
name: screenstudio-alt
description: Screen-Studio-style post-production for screen recordings, headless — PR demo videos, release highlight reels and long product walkthroughs, auto speed-up of idle, auto-zoom on click clusters, keystroke overlay chips, smoothed synthetic cursor, and 9:16 vertical export that follows the action; plus a scenes mode for motion-graphics product videos (floating UI captures, serif headlines, 16:9 and 9:16 from one script) and a component mode that records one live UI component isolated on an animated backdrop (Cortext circuit and synapse backdrops included). Use when polishing a screen recording / demo video for sharing, when the user mentions Screen Studio, auto-zoom, idle speed-up, or vertical/social video from a screen capture, and for any social-facing demo (vertical output is the default for those), and for release teasers or product videos built from UI captures and a scene script, or short clips of a single component floating on a dynamic background.
author: Conner K Ward
---

# screenstudio-alt

The skill's code lives in this directory (`polish.py`, `render.py`, `studio.py`,
`events-log.swift`, test fixtures, etc.). Published publicly as
`connerkward/screenstudio-alternative-skill`.

Two components:

- `events-log` (Swift) — capture-side input logger (cursor 60Hz, clicks, keys;
  drops keys during macOS secure input). Runs ONLY while recording. Needs
  Accessibility/Input Monitoring for the terminal. **Auto-zoom/keys/cursor need
  this data at capture time — it cannot be recovered from pixels later.**
- `polish.py` (Python, ffmpeg + PIL) — the post-production pass:

```bash
python3 src/polish.py in.mp4 --events in.events.jsonl \
  --speedup            # compress idle (input-gap ∩ frozen-pixels; animations stay 1x)
  --zoom               # eased auto-zoom on click clusters (zoompan)
  --keys               # accumulating keystroke chips (PIL overlays, no drawtext dep)
  --smooth-cursor      # synthetic eased cursor (best with sck-record --no-cursor)
  --vertical           # ALSO emit 1080x1920 following the action
```

`--speedup` works WITHOUT events (freezedetect only) — usable on the whole
existing dailies corpus.

- `render.py` — **high-quality non-destructive renderer** (preferred): single-pass
  spring-physics camera over the original high-res frames, LANCZOS into a smaller
  target (crisp zoom, ~1.3× sharper than the ffmpeg upscale path), 60fps, H + 9:16 V.
  Tunable `--freq`/`--zeta` (spring), `--fps`, `--width`. Takes explicit
  `--regions [{t0,t1,z,cx,cy}]` — plus optional `cx1,cy1,z1` end-keyframe per region:
  when present the camera **pans** (eases start→end across the held span, `ease_traj`).
  `polish.py` is the older ffmpeg-filter fallback.
- `studio.py [recording.mp4]` — local web UI, **NLE-style fixed-ruler timeline** (bar =
  source duration, never rescales → upstream always planted): zoom regions are draggable
  blocks (move / retime edges / click to add / double-click delete). Selecting a zoom
  shows a **draggable crop-rect overlay on the preview** (reframe where the zoom looks:
  drag body = move cx/cy, corner handle = zoom level). **＋ pan** adds a second END
  keyframe → a two-keyframe camera move: start rect (solid) + end rect (dashed) + a path
  arrow on the preview, a `[ Start | End ]` toggle picks which the drag edits, and
  scrubbing interpolates the pan live (same `ease_traj` as the export). Idle spans are
  **speed blocks with rate-only editing** — source range locked, rate set via inspector
  slider on select or right-edge **rate-stretch** drag (FCP retime / Premiere Rate
  Stretch); rate changes ripple downstream only. Camera easing is **smootherstep
  ease-in-out by default** (full ease, no constant-velocity middle — cinematic
  slow-start/smooth-middle/gentle-stop on zoom AND pan); Advanced section exposes an
  **easing curve** selector (Smooth · Snappy · Linear) + smoothness/ramp slider
  (`--curve`/`--ramp`, persisted in session.json, preview == export). Tunable default zoom,
  aspect, frame styling. Always-smooth synthetic cursor + click ripple + real recorded
  click sound (CC0 #735771). Export uses render.py. Free port, local. (Keystroke overlay
  exists in the engine but is off by default.)

## Easy path

`screencast.sh --demo` (screencast skill) does the whole chain: starts the event
logger, records, then polishes + emits the 9:16 vertical automatically. Vertical
is the DEFAULT for social-facing demos.

## Demo modes and house style

Every demo, whatever the project, uses the same look, then one of two modes. Ask which mode
only when the request doesn't make it clear: a PR demo or "video de muestra" is a highlight,
a release summary is several highlights in a row, a tour of many features is a walkthrough.

### House style (always on)

Blurred macOS wallpaper behind the window with a thin margin, rounded corners, shadow, and a
macOS cursor with real cursor types that grows with the zoom, squashes on click, moves on a
spring and hides when it stops. No click ripple (`--clickfx` off), no click sound.

The wallpaper is Ventura Graphic unless the user asks for another: `--wallpaper` takes any
name from macOS's Wallpaper settings (`Sonoma`, `"Big Sur Coastline"`...), and a wrong one
lists what's available.

```bash
# once per machine, needs Screen Studio installed: its macOS cursor set (arrow, hand, I-beam, resize)
python3 src/screenstudio-cursors.py ~/.cache/screenstudio-cursors
```

Style flags, used in every render below:

```bash
--fps 60 --cursor --cursor-scale 1.0 --cursor-zoom \
  --cursor-set "$HOME/.cache/screenstudio-cursors" --click-press --cursor-idle-fade 2.5 \
  --cursor-spring 470,70,3 --wallpaper "Ventura Graphic" --bg-blur 40 \
  --pad 0.025 --radius 12 --width 1920
```

The pointer must be visible with its clicks; a recording without them gets redone.

### Highlight (PR demos, release highlights)

Slow enough to follow one idea at a time.

- Real speed, no `--speedup`: pauses stay so the viewer sees things load and update. Cut dead
  time only at the ends (`--trim-in`/`--trim-out`) or by keeping the script tight.
- One action per step, then hold ~1-1.5 s on the result before the next move.
- Moderate zoom, hand-written regions at ~1.4-1.8x on the area being changed (auto-zoom tends
  to land at 2.6x and on sidebar clicks); a zoom either frames something or isn't there.
  Pull back out between
  unrelated steps.
- End on the wide shot. Once the camera pulls out to show the result (the page that opened,
  the list that changed), stay there; zooming back in for the last seconds reads as a twitch.
- `--keys` only when the typed text matters (a formula, a name the viewer must read).
- A short caption per step when the action alone doesn't explain itself ("The sum can't run
  on text anymore"), written as a `caption` event at the step (see below). A few words,
  sentence case, no trailing period on fragments.
- 15-45 s per clip. For a release summary, render each highlight separately with the same
  style and concatenate them.

```bash
python3 src/render.py src.mp4 --regions regions.json --events events.jsonl --out demo.mp4 \
  --fps 60 --cursor --cursor-scale 1.0 --cursor-zoom \
  --cursor-set "$HOME/.cache/screenstudio-cursors" --click-press --cursor-idle-fade 2.5 \
  --cursor-spring 470,70,3 --wallpaper "Ventura Graphic" --bg-blur 40 \
  --pad 0.025 --radius 12 --width 1920
```

### Walkthrough (long tours of many features)

Fast and dense, closer to a product video.

- The whole timeline at 2x: `--speed-segments '[{"t0":0,"t1":DUR,"speed":2}]'` with the
  source duration as `DUR`.
- Camera zoomed most of the time (~1.5-2x), following groups of clicks; short holds. Open on a
  zoomed hero shot, then pull out.
- No `--keys`: the chips overwhelm at this pace. Captions only to name each feature as it
  starts, with a longer `dur` so they're readable at 2x.

```bash
python3 src/render.py src.mp4 --regions regions.json --events events.jsonl --out walkthrough.mp4 \
  --speed-segments '[{"t0":0,"t1":DUR,"speed":2}]' \
  --fps 60 --cursor --cursor-scale 1.0 --cursor-zoom \
  --cursor-set "$HOME/.cache/screenstudio-cursors" --click-press --cursor-idle-fade 2.5 \
  --cursor-spring 470,70,3 --wallpaper "Ventura Graphic" --bg-blur 40 \
  --pad 0.025 --radius 12 --width 1920
```

### Release finish (social and launch posts)

Options that work with either mode, for a clip that goes out with a release or on social. They
change the finish, not the pacing: a release highlight is still a highlight.

- **Full bleed.** Leave out `--wallpaper`, `--bg`, `--pad` and `--radius`: the recording fills
  the frame edge to edge, no window on a backdrop. Size the zoom to what's being shown: small
  targets (a menu, a button, a badge) take ~1.6-2x; a large surface (a modal, the command
  palette, a whole panel) gets the zoom that makes it fill the frame with a little margin
  (~1.4-1.6x), or none at all. Never a token ~1.1-1.2x: it doesn't show anything new, it just
  makes the picture drift.
- **One shot per chapter.** `--chain-gap 1.0` joins regions less than a second apart into one
  continuous shot: the camera glides from one framing to the next instead of pulling out and
  back in, which reads as pumping when it happens at every step. Pull out between chapters.
- **Wide when a view opens, close when acting on it.** When a click opens a new view (a list,
  a document, a section), hold the wide shot for a beat so the viewer sees where they are,
  then zoom as the cursor heads for the button. Leave a pause in the script for that beat; a
  cursor that leaves right away gives the wide shot only a few frames.
- **Chapter captions.** One caption per section, held for the whole section (`dur` on the
  caption event), large and bold: `--caption-size 0.05 --caption-bold`. Wrap the second half
  in stars to paint it in the accent colour: `Done with it? *Archive it*`. `--accent` sets the
  colour (`#ff7a45` by default; use the product's brand colour when it has one).
- **Title cards.** `--intro` and `--outro` take `{"title", "subtitle", "url", "icon", "dur",
  "bg", "fg"}` (inline JSON or a file) and crossfade into and out of the demo. The title takes
  the same star markup: `Cortext *0.4*`. Defaults: 2.5 s, off-white background.

```bash
python3 src/render.py src.mp4 --regions regions.json --events events.jsonl --out release.mp4 \
  --fps 60 --cursor --cursor-scale 1.0 --cursor-zoom \
  --cursor-set "$HOME/.cache/screenstudio-cursors" --click-press --cursor-idle-fade 2.5 \
  --cursor-spring 470,70,3 --width 1920 \
  --caption-size 0.05 --caption-bold --accent "#2b6cee" \
  --intro intro.json --outro outro.json
```

For the 9:16 version, render again with `--aspect 9:16` and regions framed for the narrow crop.

### Scripted browser demos

`events-log` reads OS input, so a browser driven by an agent leaves it empty. Instead, drive
the flow with a throwaway Playwright script (`video: { mode: 'on', size }`, 1920x1080) and
write `events.jsonl` from the same script: header `{type:'header',display:{w,h},scale:1}`,
eased `move` events at ~60 Hz with `cursor` set from `getComputedStyle(el).cursor` of the
hovered element, `down`/`up` with the element's `bbox`, `key` events while typing, and a
`{type:'caption', text}` event at each step that needs an explanation (optional `dur` in
seconds, `anchor`). The renderer shows captions at the right moment after trims and
speed-ups, one at a time.
Timestamps relative to the start of the test line up with the video. Convert the webm to
mp4 (`ffmpeg -i in.webm -r 25 src.mp4`) before rendering, and trim the page load with
`--trim-in`.

What made the difference in practice:

- **Helpers.** Three small ones carry the whole script: `travel(x, y, ms)` moves the mouse
  along an eased path and logs a `move` per step; `clickOn(locator, action)` travels to the
  element's center, pauses briefly, logs `down` with its `bbox`, runs the action and logs
  `up`; `rest(ms)` holds so loading stays visible. Log each `move` *after*
  `page.mouse.move`, so the cursor type read for it is the one under the pointer.
- **Only `travel` moves the pointer.** Never call Playwright's `hover()`, `click()` or any
  locator action that moves the mouse: it teleports the real pointer, so hover states,
  tooltips and row actions show up while the drawn cursor is still on its way, and the
  video reads as keyboard navigation with a fake mouse. Hover by travelling to the element
  and resting; click with `page.mouse.down()`/`up()` where `travel` left the pointer.
- **Drive `travel` by the wall clock.** Compute each step's position from the time elapsed
  since the move started, and read the cursor type at most every ~120 ms. Awaiting a
  `page.evaluate` on every step stretches the move and makes it stutter.
- **Sync the clocks.** Right before the demo starts, cover the page with a black `div` for
  ~400 ms and log the time. The first black frame in the video gives the offset between
  the recording and `events.jsonl`; shift every event by it (about 0.1 s in practice).
- **Every step shows its result.** An action with no visible effect (typing into a
  read-only page to "prove" it's locked) looks like a glitch. Show the evidence instead:
  a badge, its tooltip, a notice. Open a menu, rest, then travel to the item; wait for the
  state the next click depends on (the document loaded, the notice shown), not a fixed time.
- **Cursor type.** Resolve it with `page.evaluate` + `document.elementFromPoint`, and descend
  into same-origin iframes (editor canvases live in one) by subtracting the iframe's rect.
  `auto` means the browser decides: report `text` over inputs, textareas and
  contenteditable, `default` elsewhere. Read it again ~120 ms after each click, so a menu or
  popover opening under the pointer updates the type.
- **Seed through the API, not the UI.** Create the data the demo needs before recording
  starts, so the video opens on the interesting state. Write presentable content: sample
  data written for tests reads badly on screen. For an "it's gone from search" beat, pick a
  term that appears nowhere else in the data. Change seeded records through the same API;
  rewriting content from the outside (`wp post update --post_content`) can drop structure
  the app adds, and `wp post meta delete ID --all` deletes every meta key, not one.
- **External assets.** A sandboxed browser may not reach CDNs (emoji images, avatars), so
  they render broken. Route those URLs through a small cache filled with `curl`.
- **Mark the start.** Write the time the first real frame is ready (after the page settles)
  and pass it as `--trim-in`.
- **Regions use recording time.** Read click times from `events.jsonl` and write regions
  around each group of clicks. Merge groups less than ~2 s apart into one region; zooming
  out and back in between them reads as a jolt.
- **Review the motion, not just stills.** A contact sheet checks framing and captions only.
  For every click, also pull 8 frames from 0.8 s before to 0.6 s after, cropped around the
  target, and check the order: the cursor arrives, then the hover state, then the click,
  then the change. Then ask for the video-model critique below; when no video model is
  available, say it was skipped and that the motion check was frame-based.
- **Clean up.** The spec, its artifacts and any test environment started for it are
  throwaway; remove them once the video is rendered.

## Scenes mode (motion-graphics product videos)

For release videos and product announcements that should feel designed rather than recorded:
short scenes on a brand background, pieces of real UI floating large, headlines in a display
serif, a narrative device that carries the story, and an end card. Everything above (highlight,
walkthrough) polishes one linear screen recording; scenes mode composes a video from separate
UI captures and a script, so the next video is a new script and new captures, not new code.

Use it when the video sells an idea in 15-60 s (release teaser, social clip, feature launch).
Use a highlight or walkthrough when the viewer needs to see the real flow, pointer and all
(PR demos, tutorials, anything where "how do I do it" matters more than "what is it").

Engine: [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0) renders HTML +
GSAP deterministically, frame by frame in headless Chrome. Remotion was the other candidate but
needs a paid company license above 3 employees. Versions are pinned in `scenes/package.json`.

```bash
cd scenes && npm install                      # once
node scenes/capture-element.mjs steps.mjs --out pieces --state state.json --scale 2
node scenes/build.mjs scenes.json --out out --fps 60 --quality high   # both 16x9 and 9x16
python3 src/flashes.py out/<name>-16x9.mp4    # 1-3 frame flashes; must print 0
```

`build.mjs` sets `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1`: HyperFrames sends usage
telemetry otherwise. Run renders through it, not `npx hyperframes render` by hand.

### Capture: one element at a time

`scenes/capture-element.mjs` drives a Playwright page and saves only the elements you point
at, at 2x. A `steps.mjs` module default-exports `async ({ page, ctx, shot, clip, frame, css, boxOf }) => {}`:

- `shot(target, name, { pad, transparent })` saves `name.png` once two screenshots in a row
  are identical, so hover fades, popovers opening and notices never land in a layer. A target
  is a locator, an array of locators (their union) or a page box `{x, y, width, height}`.
- `clip(target, name, action, { fps })` records the element while `action` runs, as VP9 with
  alpha (`name.webm`), timed by wall clock.
- `frame(selector)` reaches into same-origin iframes (the block editor canvas); `css(text)`
  injects CSS into the page and every frame (hide toolbars, carets).

What worked:

- **States, not recordings.** For an interaction (typing `#Meet`, a dropdown filtering, a value
  filling in), take a stable `shot` of every state with the **same box** and let the script
  step or fade between them. Recording the same interaction showed 1-3 frame intermediate
  states (dropdowns, date pickers, hover highlights, notices); states can't.
- **Fixed clock.** `page.clock.install()` before loading, and `page.clock.setSystemTime()` right
  before anything that stamps the time, so dates read "10:00 AM" instead of the real time.
- **Recreate the data each run** through the REST API at the start of `steps.mjs`: the run
  changes it (adds a trait, fills a date), so a second run would otherwise start from the end.
- **Mind where popovers open.** Autocomplete opened *above* the line; size the box to include it.
- **Don't capture parts that move while the app loads** (sidebars with favorites, recents):
  boxes measured mid-layout came out offset. Draw those labels in the script instead.

### The script

`scenes.json`: `brand` (bg, accent, accent2, display font file, optional `mark` logo in the
corner) and `scenes`, each with `dur`, `transition` (`blur`, `scale` or `cut`) and `pieces`.
`scenes/example/scenes.json` shows every piece (`example/make-assets.sh` makes its placeholder
layers). Every piece takes:

- `at`: one position per format, `{"16x9": {...}, "9x16": {...}}`, both required, so the
  vertical cut is composed rather than cropped. `x`/`y` are fractions of the frame, `anchor`
  (`center`, `left`, `top-left`...) says which point of the piece sits there, `w` is its width
  as a fraction of the frame; headlines take `size` in px.
- `in` (seconds from the scene start), `until` (a later scene id to stay on screen through),
  `enter` (`rise`, `fade`, `pop`, `drop`, `none`), `exit`, `move` (`[{in, dur, at}]`), and
  `on` (another piece's id: position inside it, as fractions of its box, and move with it).

Pieces:

- `headline`: `lines`, `*word*` in the accent color, words enter one by one; `lineAt` times.
- `float`: a captured layer (`src`, png or webm) or `states: [{src, in}]` with `fade`
  (0 = step, for typing). `crop: {top, right, bottom, left}` as fractions of the source; crop
  generously, UI text must read at least ~20 px in the output.
- `type`: typewriter text (`text`, `cps`, `font`, `size`).
- `value`: `values` + `times`; each change rolls the old value out and the new one in. Two
  value pieces with the same times change "in several places at once".
- `rails`: the narrative device. `lanes` (label, emoji or image icon, `cards`), `drops`
  (`{lane, src, in}`: a card falls into a lane) and `glow` (`{src: [..], in}`: the same item
  lights up in every lane at once). `at` takes `card` (width fraction) and `dir` (`row`/`column`).
- `endcard`: `logo`, `title`, `url` pill.

Layout that matched the reference level: headline in the left third and the piece in the right
two thirds for 16:9, headline on top and the piece below at ~90% width for 9:16. Scenes of
2.5-4 s; pieces of the next scene start 0.15 s before the previous exit ends.

### Review

Contact sheet of 5-6 frames per format, a strip at 10 fps across each scene change, and
`src/flashes.py` on both renders. Then the video-model critique below.

Cost, for a 21 s pilot on an M-series Mac: both formats at 60 fps render in ~40 s, drafts
(`--fps 30 --quality draft`) in ~20 s. The next video is a script and a capture steps file.

## Component mode (one live component, floating)

Short clips (8-15 s, one feature each) that show a single piece of the real app, such as a
composer, a command palette or a document header, floating large on an animated backdrop, with
its real interaction: menus open with their own animation, text types, the piece grows. No
captions; the copy goes in the post. Use it for release threads and feature teasers where the
whole window would be noise. Use highlight mode when the viewer needs the surrounding UI to
follow, and scenes mode when the video needs headlines and a story across several pieces.

```bash
cd scenes && npm install                                               # once
node scenes/component/record.mjs recipe.mjs --out rec --state state.json # live app → rec/component.webm (alpha)
node scenes/component/compose.mjs clip.json                              # → mp4; --size 1080x1920, --backdrop name, --zoom calm
python3 src/flashes.py clip.mp4
```

`scenes/component/example/` runs without any app (`app.html`, `recipe.mjs`, `clip.json`).

### Recording: the recipe

`record.mjs` opens the app in Playwright at 2x (viewport 1280x1000 by default) and runs a recipe
module, `export default async (api) => {}`:

- `api.isolate({ show, hide, card, frame })` hides everything but the `show` selectors (and
  their descendants) and makes the page transparent. Include `.components-popover` or the
  app's menu class so menus survive. `card: { selector, radius }` rounds the piece. `frame`
  works inside an editor iframe: `{ name: 'editor-canvas', show: [children of the root to
  keep], card: { width, top, padding } }` turns the root container into a white card that grows
  with its content.
- `api.record(target, { pad, grow })` starts capturing the target's box plus `grow`
  (`{ bottom: 400 }` for a menu that opens below). The target also sets the camera's default
  framing. For something that only exists while open (a modal), open it, take its
  `boundingBox()`, close it and pass the box.
- `api.travel(locatorOrPoint, { s, at })`, `api.click()`, `api.type(text, delay)`,
  `api.press(key)`, `api.rest(s)`, `api.hidePointer()`, `api.mark(name)`. The pointer is hidden
  until the first `travel` (keyboard-only clips have none) and enters from below the piece.

**What changed since last time.** Each mark is also a state: `record.mjs` keeps a still of it
(0.6 s after the mark, in `rec/marks/`) and, when it records over an earlier take, compares
them state by state: `unchanged`, `nearly the same` (a caret, antialiasing) or `CHANGED`, with
how much of the piece differs, where, and `rec/marks/<state>.diff.png` with the change
outlined. Re-recording a clip for a new release then says which screens moved; look at every
`CHANGED` one before publishing, and if the recipe fails, a control moved or was renamed and
the clip's story may need updating. Put state marks after the UI has settled (after waiting
for the results, not before typing the query); a mark that only times the camera takes
`api.mark(name, { compare: false })`. Two takes of the same app report `unchanged`.

Captures are PNG with alpha while the app runs in real time: ~50 fps for a composer, ~30 for a
document header, ~18 for a full palette. The pointer, camera and backdrop are synthetic and
always run at 60 fps.

### Composing: clip.json

```json
{ "clip": "rec", "out": "clip.mp4", "size": [1080, 1080], "backdrop": "circuit",
  "camera": { "zoom": [[0, "fit*0.9"], ["open+1.3", "fit"], ["end", "fit*1.04"]],
              "look": [{ "from": "menu-0.3", "to": "props", "dx": -60, "dy": 150 }],
              "nudge": 0.12 } }
```

- The camera centers on the target and follows a spring, so it never stops and never snaps.
  The pointer nudges it (`nudge`, 0 for keyboard clips) and a `look` points it at a spot for a
  while (absolute `x`/`y` or `dx`/`dy` from the center). Times are seconds, mark names
  (`"menu-0.3"`) or `"end-1"`; `fit` is the target filling ~82% of the frame.
- Defaults: a slow push from `fit*0.88` to `fit`, a touch closer at the end.
- How much the camera moves is one setting, `"level"` in `camera` or `--zoom`: `none` (still
  camera on the piece), `calm` (half the zoom, slower follow), `standard` (as written) or
  `lively` (1.6x the zoom, quicker). Write zooms for `standard`; use `calm` when the person
  asks for less movement, `none` when motion could bother viewers, `lively` for short social
  clips, and check at `lively` that what is being used stays in the frame.
- The pointer fades out after a second still (typing, reading) and comes back when it moves.
- Backdrops (`scenes/backgrounds.js`), deterministic, with their own shadow under the piece:
  `circuit` (Cortext banner: traces with 45° bends and ring terminals, cyan pulses), `synapse`
  (a drifting neural mesh with signals hopping between nodes), `aurora` (soft blue and cyan
  light on navy) and `dots` (light paper, a bending dot grid). `palette` in clip.json
  overrides colors (`night`, `glow`, `trace`, `node`, `pulse`, `accent`, `paper`, `dot`).

What made the difference:

- **Isolate in the live app, don't cut out afterwards.** CSS `visibility` keeps the layout but
  hides the rest; menus are portals, so list them in `show`.
- **Inject iframe CSS after load.** Gutenberg writes the editor canvas itself, so styles added
  at document creation get lost; `isolate` adds them to the loaded frame.
- **Same `color-scheme` on page and iframe**, or Chrome paints an opaque backdrop behind the
  iframe.
- **Keep shadows out of the capture.** The composition adds them (`drop-shadow` on the alpha
  clip), so the capture box can stay tight and fast, and shadows never get cut by its edge.
- Hide transient notices (`.components-snackbar-list`) in `hide`; cut off in a corner they
  read as a glitch.

Dead ends, so they're not retried: Chrome's virtual time (frames stall once the editor takes
focus), the screencast API (always 1x), and CSS `zoom: 2` on the page (Floating UI menus land
in the wrong place).

## Changing this skill

- Checks for the render options: `python3 test/test_cursor.py` (no extra dependencies).
  Validate visual changes on the fixture (`test/make-fixture.py`) before real footage.
- Commit straight to `main`. The installed plugin only updates when
  `.claude-plugin/plugin.json`'s `version` changes: bump it, push, then
  `claude plugin marketplace update screenstudio-alt` and
  `claude plugin update screenstudio-alt@screenstudio-alt` (takes effect in new sessions).
- Commands in this file run in zsh, which doesn't split `$VARS` into words: write flags out
  in full instead of collecting them in a variable.
- Never commit Screen Studio's or Apple's artwork; read it from the local apps at render
  time (as `src/screenstudio-cursors.py` and `--wallpaper` do).

## Gotchas (learned the hard way, kept here so they're not relearned)

- ffmpeg CANNOT do animated `scale=eval=frame` → `crop` (link reinit wedges crop's
  per-frame exprs). That's why zoom uses `zoompan` (no `t` var there — use `on/FPS`).
- This machine's ffmpeg lacks `drawtext`; all text/cursor overlays are PIL-rendered
  PNGs + `overlay`.
- Test rig: `make-fixture.py` synthesizes a fake screen recording + ground-truth
  events.jsonl — validate any change against it before trusting real footage.
- Do NOT use Playwright `recordVideo` to capture the studio demo — its VFR→CFR
  conversion judders on the auto-zoom (a frozen frame wedged mid-motion); use
  `test/record-demo.js` instead. This is about
  capturing the studio's own animated zoom. Recording an app with Playwright's video for a
  scripted demo is fine: that footage has no camera moves, and `render.py` adds them later
  on a steady clock.

## Recording the demo

- `test/record-demo.js` is the canonical smooth demo recorder: it steps the studio's
  logical timeline frame-by-frame against the live page (not `recordVideo`), so every
  output frame is captured exactly once → perfect CFR, no judder. See
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for mechanism + usage.

## Text callouts / keystroke chips — NEVER overlap or crowd

Callouts are read one at a time. **Two text callouts must never overlap in output time, and
must not be closely spaced** — only one on screen at a time, with a clear gap (~0.3s+) between
them so each is legible before the next appears. Rules:

- **Anchor callouts CLEAR of the content they describe** — don't park them on top of the search
  bar, nav, or the result/image being shown. A callout covering the thing it points at is worse
  than none.
- **On long enough to read** — ≥~1s of *output* time at the playback rate. Over a sped-up span,
  **extend the callout's window** so it survives the compression (a callout inside a 5× block is
  gone in a blink otherwise).
- Time the callout to **lead or coincide with** the moment it labels, never trail it.

(Burn 2026-06-18: five callouts set with overlapping windows, sitting on top of the results, too
brief over a sped-up idle — read as clutter; the features didn't register.)

## Get an objective critique — send the rendered demo to a VIDEO model (don't iterate blind)

Before handing a demo over, **stop judging it from stills — send the actual rendered mp4 to a
video-understanding model and act on its critique.** Repeatedly, demos shipped with broken
framing/pacing/loop because they were judged frame-by-frame, not as motion. Standing practice:

1. Render the cut (`render.py`).
2. **Pick the model dynamically — do NOT hardcode one.** At this moment, list the current
   video-understanding (video-to-text) models with `fal search_models category="video-to-text"`
   (use this, NOT `recommend_model` — that one is popularity-ranked and returns video *generators*
   for a "video" task), look at what's actually available right now, and choose the
   strongest one for *this* job (a critique needs temporal/motion reasoning, so prefer a
   reasoning-capable VLM; e.g. `openrouter/router/video` pointed at the latest Gemini, or a
   native reasoning VLM like `nvidia/nemotron-3-nano-omni/video`). The right model changes over
   time — decide from the live list, not from a name written here. **Bias slightly toward SOTA:**
   when options are close, prefer the newest-generation / most-capable model (cost here is pennies,
   so favor capability over the cheap/older pick).
3. Upload the mp4 and run the chosen model with a **harsh-critique `prompt`** that states the
   demo's PURPOSE + the 4 features + the region/speed/callout spec and asks for a **blunt,
   timestamped, prioritized fix list** covering: each zoom's framing (on the right thing? on dead
   UI?), pan smoothness (eased vs hard-cut), speed-up legibility (feature vs glitch), callout
   placement/timing/overlap, overall pacing, and **clean loop (last frame ≈ first)**. A stills-only
   fallback (image VQA on a labeled contact sheet) **cannot judge motion**, so it's a weak
   substitute, not the check.

This loop catches what self-review misses (e.g. Gemini flagged a broken loop + a hard-cut "pan" +
a zoom landing on the Search button, all of which had passed self-inspection). Don't skip it for a
demo that's going public.
