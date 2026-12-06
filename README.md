# ASCII Wallpaper

A live macOS wallpaper that turns the *Currents* album cover into animated, colourful ASCII art that reacts to whatever your Mac is playing. It also comes with a slow, silent version for the lock screen and screen saver.

A fan project. It's not affiliated with Tame Impala. The album artwork is **not** included: by default the cover is re-drawn in code, from shapes and colours measured from it (see [Customising](#customising)).

## What it does

- **Desktop wallpaper:** the cover square sits in the middle of the screen, drawn in characters (`.` for dark, `$` for bright). Around it, an endless field of purple liquid carries on in the same style. Everything is animated:
  - the liquid swells and shimmers;
  - the red line stretches up to the top of the screen;
  - a molten tail runs down from the ball, and a lick of liquid laps underneath it.
- **Music reaction:** loud hits push the liquid away from the ball, send shockwave rings across it, and make the colours glow.
- **Lock screen & screen saver:** a slower, darker version with no music reaction, recorded to a seamlessly looping video.
- **Battery friendly:**
  - it stops drawing when windows completely cover it;
  - it drops to 30 fps on battery;
  - it only listens to audio while something is actually playing, so the Mac can still go to sleep.

## How it works

The app is two halves:

1. **A tiny Swift app** (`Sources/`). It opens a borderless window behind your desktop icons on every screen and loads a web page into it. It listens to system audio with a Core Audio *process tap*, which needs only the "System Audio Recording Only" permission and never records the screen. Sixty times a second it sends the page three numbers: overall loudness, bass and treble.
2. **A WebGL page** (`web/`) that draws everything on the GPU, in two passes:
   - **Cell pass:** one pixel per character cell. For each cell it works out what colour the scene is there, from the animated cover and the procedural liquid around it. It then picks a character from a ramp of 70, sorted from sparse to dense (`" .'^",:;Il!i><~+_-?…#MW&8%B@$"`), based on how bright that spot is.
   - **Draw pass:** one pixel per screen pixel. It stamps the chosen character from a pre-drawn font atlas, in the cell's colour, and adds a soft glow (bloom) from blurred copies of the cell pass.

The liquid's motion is a real fluid simulation run on the GPU (`web/currents.js`, the "stable fluids" method games use for smoke and water). At rest the liquid is straight lines converging on a vanishing point, and a current streams along them past the ball, as if the ball were rolling up them. The ball is solid, so the current has to flow round it: that bends the lines round the ball, and behind it the flow peels off into eddies, stirred up harder on each beat, which sweep and fold the lines and the molten tail. The current carries those swirls off downstream while the liquid slowly drifts back, so away from the ball the lines straighten out again. In front of the ball nothing stirs the liquid, so the lines there run straight. (With `stripes.straight: false` the liquid instead rests already bent and swirled like the cover, and the currents only stir it.) On each beat the ball also shoves the lines aside and a shockwave runs out from it; the liquid laps round the ball, and shimmer flows along the lines. (The photo version is bent about instead: its lines wiggle in the ball's wake and a slow swell runs across everything.)

The liquid never repeats, so the lock-screen video can't simply loop. Over its last 3 seconds it fades into a second run of the simulation, which started 3 seconds before the video does from the same state, so the end lands exactly on the start. Computers whose graphics can't run the simulation show the liquid at rest.

`web/audio.js` turns the raw loudness into "kicks" (sudden jumps that decay quickly) and an overall energy level. It adjusts to quiet and loud songs automatically.

## Building

Requires macOS 14.2+ on Apple silicon and the Xcode command-line tools.

```sh
./build.sh
open "build/ASCII Wallpaper.app"
```

The first time, macOS asks to let it record system audio. Allow it; that's how it hears your music. A `◍` icon in the menu bar lets you quit.

## Customising

Everything about the coded cover is in `web/config.js`. That covers:
- the character size (`rows`): smaller characters show the stripes as streaks rather than noise;
- the stripes' angle, density, colours and shine. The cover has 98.4 stripes; the default 65.6 draws fewer, wider ones, which read more clearly in characters;
- the ball's size, position and shine;
- the red line, the pink pool's outline, and the tail's path, widths and colours;
- whether the liquid rests as straight lines or as the cover's swirls, the marbling, and the currents: how fast the liquid streams, how hard it's stirred, and how quickly it settles back;
- how much the scene dims away from the square.

Save the file and the wallpaper reloads within a second. The shapes, lighting and the ball's shading were measured from the cover, so the defaults recreate it.

## Tracing the swirls (optional)

The marbled swirls behind the ball are a painting, so a formula can only imitate them. To match them exactly, trace them from your own copy of the cover (a square JPEG):

```sh
tools/trace-cover.sh path/to/cover.jpg
```

This numbers the cover's stripes (which stripe every point is on) and writes `web/traced-swirls.js`, which git ignores. The first run installs numpy and Pillow into `tools/.venv`. The stripes still take their colours, thickness and shine from `config.js`. Because they're numbered, any `density` keeps the swirls' shape: half the cover's draws every second stripe, twice as wide. Without the file, or with `marbling.traced: false`, the swirls are made up from the `marbling` settings instead. These swirls are only used with `stripes.straight: false`.

## Using the real cover instead

Set `cover: "photo"` in `web/config.js` to animate the actual artwork instead. It isn't in this repo, so use your own copy, as a square JPEG:

```sh
tools/make-cover.sh path/to/cover.jpg
```

This writes `web/cover.js`, which git ignores.

## Lock screen and screen saver (macOS 26)

macOS only plays video on the lock screen for Apple's own *aerial* wallpapers. This trick swaps one of those videos for ours:

1. In **System Settings → Wallpaper**, pick an aerial and let it download.
2. Find its ID: it's the newest file in `~/Library/Application Support/com.apple.wallpaper/aerials/videos/`.
3. Record the video. This takes a few minutes and writes `~/Movies/currents-lockscreen.mov`:
   ```sh
   swift tools/record-lockscreen.swift web ~/Movies/currents-lockscreen.mov
   ```
4. Swap it in. The original is backed up to `~/Movies/aerial-backup`.
   ```sh
   tools/install-lockscreen.sh <aerial id>
   ```
5. For the screen saver too, turn on **"Show as screen saver"** in the Wallpaper settings.

Undo with `tools/install-lockscreen.sh --undo`. A macOS update can put Apple's video back; if so, just run step 4 again.

The video has to look like Apple's or the lock screen shows black or a frozen frame:
- 4K, 240 fps, 10-bit HEVC, tagged as Rec. 709;
- a keyframe every second;
- HEVC *temporal layers*, so the player can drop frames to play in slow motion;
- at least 6 minutes long, so the loop is repeated.

The recorder handles all of this. Credit to [ToyChak/custom-aerial](https://github.com/ToyChak/custom-aerial) for working out the temporal-layer requirement.

## Files

| Path | What it is |
|---|---|
| `Sources/main.swift` | wallpaper windows, power and visibility checks, sending audio levels to the page |
| `Sources/AudioMeter.swift` | system audio via a Core Audio process tap |
| `web/config.js` | the settings: coded or photo cover, and every shape and colour of the coded one |
| `web/coded-cover.js` | draws the cover in code (GLSL) from those settings |
| `tools/trace-cover.sh` | traces the cover's swirls into `web/traced-swirls.js` (optional) |
| `web/shaders.js` | the motion, lighting and ASCII conversion (GLSL) |
| `web/currents.js` | the fluid simulation that moves the liquid |
| `web/renderer.js` | WebGL setup, the frame loop, titles, lock-screen mode |
| `web/audio.js` | turns loudness into kicks, pulses and shockwaves |
| `tools/record-lockscreen.swift` | records the looping lock-screen video |
| `tools/install-lockscreen.sh` | swaps it into an aerial slot |
| `tools/make-cover.sh` | turns your cover image into `web/cover.js` |
