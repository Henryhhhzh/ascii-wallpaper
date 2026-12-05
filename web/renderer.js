// Same scale as before (the screen is 1080 art pixels tall, the ball's radius is 90), with
// the cover square centred on screen and the old field carrying on around it.
const ART_VIEW_HEIGHT = 1080;
const ART_PER_UV = 90 / 0.114;
const ROWS_PER_SCREEN = SCENE.rows;
const BLOOM = 0.3;
const BLOOM_PUMP = 1.2;
const CHAR_ASPECT = 1.85;
// Characters from darkest (sparse) to brightest (dense), as image-to-ASCII converters use.
const GLYPHS = " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

// Lock-screen mode (index.html?lockscreen), for recording a looping video: slower, no music,
// and the cover's liquid dimmed to the same dark purple as the field. Frames are drawn on
// request by the recorder rather than in real time.
const IS_LOCKSCREEN = new URLSearchParams(location.search).has("lockscreen");
const LOCKSCREEN_SPEED = 0.35;
const LOCKSCREEN_COVER_TONE = 0.55;
const LOOP_SECONDS = 32 * BEAT_SECONDS;

const canvas = document.getElementById("screen");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: IS_LOCKSCREEN });

function compile(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

function createProgram(fragmentSource) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
  gl.bindAttribLocation(program, 0, "aPos");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(program, i).name;
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}

function createTexture(minFilter, magFilter) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

// Draws every glyph once into a strip, one cell each, in a normal monospace font.
function buildAtlas(cellW, cellH) {
  const atlas = document.createElement("canvas");
  atlas.width = cellW * GLYPHS.length;
  atlas.height = cellH;
  const ctx = atlas.getContext("2d");
  ctx.font = `bold ${cellH * 0.85}px Menlo, monospace`;
  const scaleX = cellW / ctx.measureText("M").width;
  ctx.fillStyle = "#fff";
  [...GLYPHS].forEach((ch, i) => {
    ctx.save();
    ctx.translate(i * cellW, cellH * 0.78);
    ctx.scale(scaleX, 1);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  const texture = createTexture(gl.NEAREST, gl.NEAREST);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  return texture;
}

function buildSurface() {
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(innerWidth * dpr);
  const height = Math.round(innerHeight * dpr);
  canvas.width = width;
  canvas.height = height;

  const pixelsPerArt = height / ART_VIEW_HEIGHT;
  const coverSize = ART_PER_UV * pixelsPerArt;
  const coverOrigin = [(width - coverSize) / 2, (height - coverSize) / 2];
  const cellH = Math.max(Math.round(height / ROWS_PER_SCREEN), 8);
  const cellW = Math.round(cellH / CHAR_ASPECT);
  const cols = Math.ceil(width / cellW);
  const rows = Math.ceil(height / cellH);

  const cellTexture = createTexture(gl.LINEAR_MIPMAP_LINEAR, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 3, gl.RGBA8, cols, rows);
  const cellTarget = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, cellTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cellTexture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return {
    width, height, cellW, cellH, cols, rows, cellTexture, cellTarget,
    coverSize, coverOrigin,
    atlas: buildAtlas(cellW, cellH),
  };
}

function loadCover() {
  const texture = createTexture(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
  const image = new Image();
  image.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
  };
  image.src = COVER_IMAGE;
  return texture;
}

// The traced swirls are measurements: 16-bit floats, base64-encoded.
function loadMeasurements(data, width, height, channels) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const [internalFormat, format] = channels === 1 ? [gl.R16F, gl.RED] : [gl.RG16F, gl.RG];
  const texture = createTexture(gl.LINEAR, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, gl.HALF_FLOAT, new Uint16Array(bytes.buffer));
  return texture;
}

const cellPass = createProgram(CELL_SHADER);
const drawPass = createProgram(DRAW_SHADER);
// the currents draw into float textures; without them the liquid rests as the cover
const currentsPasses = IS_CODED && gl.getExtension("EXT_color_buffer_float") ? compileCurrentsPasses() : null;

gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

const cover = IS_CODED ? null : loadCover();
const steady = HAS_TRACED_SWIRLS
  ? loadMeasurements(TRACED_SWIRLS.steady.data, TRACED_SWIRLS.steady.width, TRACED_SWIRLS.steady.height, 1)
  : null;
const ripples = HAS_TRACED_SWIRLS
  ? loadMeasurements(TRACED_SWIRLS.ripples.data, TRACED_SWIRLS.ripples.size, TRACED_SWIRLS.ripples.size, 2)
  : null;
if (ripples) {
  // beyond the square the ripples carry on mirrored (and fade out), so there's no edge
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
}
// The album's titles, drawn as real text so they stay readable, at exactly the position and
// size they have on the cover (measured from it, as fractions of the square): a wide,
// extended bold face in the cover's yellow.
const LABELS = [
  { text: "TAME IMPALA", left: 0.041, right: 0.245 },
  { text: "CURRENTS", left: 0.794, right: 0.955 },
];
const LABEL_TOP = 0.021;
const LABEL_BOTTOM = 0.036;
const LABEL_COLOUR = "#f2cc3d";
const labelCanvas = document.getElementById("labels");

function drawLabels() {
  labelCanvas.width = surface.width;
  labelCanvas.height = surface.height;
  if (!SCENE.titles) return;
  const ctx = labelCanvas.getContext("2d");
  const size = surface.coverSize;
  const [x0, y0] = surface.coverOrigin;
  const capHeight = (LABEL_BOTTOM - LABEL_TOP) * size;
  ctx.fillStyle = LABEL_COLOUR;
  ctx.shadowColor = "rgba(255, 170, 40, 0.6)";
  ctx.shadowBlur = capHeight * 0.4;
  for (const label of LABELS) {
    ctx.font = `bold 100px "Helvetica Neue", Helvetica, sans-serif`;
    const m = ctx.measureText(label.text);
    const scaleY = capHeight / m.actualBoundingBoxAscent;
    const scaleX = ((label.right - label.left) * size) / (m.actualBoundingBoxRight + m.actualBoundingBoxLeft);
    ctx.save();
    ctx.translate(x0 + label.left * size + m.actualBoundingBoxLeft * scaleX, y0 + LABEL_BOTTOM * size);
    ctx.scale(scaleX, scaleY);
    ctx.fillText(label.text, 0, 0);
    ctx.restore();
  }
}

let surface = buildSurface();
drawLabels();
window.addEventListener("resize", () => {
  surface = buildSurface();
  drawLabels();
  currents = IS_LOCKSCREEN ? null : startCurrents(performance.now() / 1000);
  recording = null;
});

let audio = createAudioState();
let lastTime = performance.now() / 1000;

// the part of the scene the screen shows, as [left, top, right, bottom] in cover squares
function screenArea() {
  const [x, y] = surface.coverOrigin;
  const size = surface.coverSize;
  return [-x / size, -y / size, (surface.width - x) / size, (surface.height - y) / size];
}

function music() {
  return { kick: kickFrom(audio), energy: audio.energy };
}

// the currents start a few seconds early, so the liquid is already moving
function startCurrents(time) {
  if (!currentsPasses) return null;
  const started = createCurrents(screenArea(), time - CURRENTS_WARM_UP);
  runCurrentsTo(started, time, music());
  return started;
}

// what the cell pass shows of the currents: one run, or a fade from it to another
function currentsView(shown, next = null, fade = 0) {
  return {
    area: shown ? shown.area : [0, 0, 1, 1],
    carried: shown ? shown.carried.read.texture : null,
    next: next ? next.carried.read.texture : null,
    fade,
  };
}

let currents = IS_LOCKSCREEN ? null : startCurrents(lastTime);

// The recording has to loop, but the currents never repeat. So over its last LOOP_FADE
// seconds it fades into a second run of them, which started LOOP_FADE seconds before the
// recording does, from the state the first run was in then: by the end it's exactly where the
// recording began. Both run in the same fixed steps, so they match exactly.
const LOOP_FADE = 3;
// one frame of the recording (tools/record-lockscreen.swift records at 240 fps)
const RECORDING_STEP = LOCKSCREEN_SPEED / 240;
let recording = null;

function recordingView(time) {
  if (!currentsPasses) return currentsView(null);
  if (!recording || time < recording.time) {
    const first = createCurrents(screenArea(), -CURRENTS_WARM_UP - LOOP_FADE);
    runCurrentsTo(first, -LOOP_FADE, music(), RECORDING_STEP);
    recording = { first, second: copyCurrents(first), time };
  }
  recording.time = time;
  runCurrentsTo(recording.first, time, music(), RECORDING_STEP);
  const fadeStart = LOOP_SECONDS - LOOP_FADE;
  if (time < fadeStart) return currentsView(recording.first);
  runCurrentsTo(recording.second, time - LOOP_SECONDS, music(), RECORDING_STEP);
  const fade = Math.min((time - fadeStart) / LOOP_FADE, 1);
  return currentsView(recording.first, recording.second, fade * fade * (3 - 2 * fade));
}

function rippleUniform(ripples, now) {
  const data = new Float32Array(8);
  ripples.forEach((r, i) => {
    data[i * 2] = now - r.start;
    data[i * 2 + 1] = r.strength;
  });
  return data;
}

function bindTexture(unit, texture, location) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(location, unit);
}

function drawCells(now, shownCurrents) {
  const { program, uniforms } = cellPass;
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, surface.cellTarget);
  gl.viewport(0, 0, surface.cols, surface.rows);
  bindTexture(0, cover, uniforms.uCover);
  bindTexture(2, steady, uniforms.uTracedSteady);
  bindTexture(3, ripples, uniforms.uTracedRipples);
  bindTexture(4, shownCurrents.carried, uniforms.uCurrents);
  bindTexture(5, shownCurrents.next, uniforms.uCurrentsNext);
  gl.uniform1f(uniforms.uCurrentsFade, shownCurrents.fade);
  gl.uniform4fv(uniforms.uCurrentsArea, shownCurrents.area);
  gl.uniform2f(uniforms.uCellSize, surface.cellW, surface.cellH);
  gl.uniform2f(uniforms.uScreen, surface.width, surface.height);
  gl.uniform2f(uniforms.uCoverOrigin, surface.coverOrigin[0], surface.coverOrigin[1]);
  gl.uniform1f(uniforms.uCoverSize, surface.coverSize);
  gl.uniform1f(uniforms.uTime, now);
  gl.uniform1f(uniforms.uCoverTone, IS_LOCKSCREEN ? LOCKSCREEN_COVER_TONE : 1);
  gl.uniform1f(uniforms.uKick, kickFrom(audio));
  gl.uniform1f(uniforms.uPulse, pulseFrom(audio));
  gl.uniform1f(uniforms.uEnergy, audio.energy);
  gl.uniform2fv(uniforms["uRipples[0]"], rippleUniform(audio.ripples, now));
  gl.uniform1f(uniforms.uRampLength, GLYPHS.length);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindTexture(gl.TEXTURE_2D, surface.cellTexture);
  gl.generateMipmap(gl.TEXTURE_2D);
}

function drawScreen() {
  const { program, uniforms } = drawPass;
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, surface.width, surface.height);
  bindTexture(0, surface.cellTexture, uniforms.uCells);
  bindTexture(1, surface.atlas, uniforms.uAtlas);
  gl.uniform2f(uniforms.uCellSize, surface.cellW, surface.cellH);
  gl.uniform2f(uniforms.uCells2, surface.cols, surface.rows);
  gl.uniform1f(uniforms.uGlyphCount, GLYPHS.length);
  gl.uniform1f(uniforms.uBloom, BLOOM * (1 + BLOOM_PUMP * audio.energy));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// To save battery the app tells the page when the wallpaper is completely hidden (it stops
// drawing) and when the Mac is on battery (it draws every other frame, 30 instead of 60 a second).
let isPaused = false;
let isOnBattery = false;
let isSkippedFrame = false;

window.setPaused = (paused) => {
  if (paused === isPaused) return;
  isPaused = paused;
  if (!paused) {
    lastTime = performance.now() / 1000;
    requestAnimationFrame(frame);
  }
};
window.setOnBattery = (onBattery) => { isOnBattery = onBattery; };

function frame() {
  if (isPaused) return;
  requestAnimationFrame(frame);
  isSkippedFrame = isOnBattery && !isSkippedFrame;
  if (isSkippedFrame) return;

  const now = performance.now() / 1000;
  const dt = Math.min(now - lastTime, 0.1);
  lastTime = now;

  audio = updateAudio(audio, now, dt);
  if (currents) {
    // after a pause the liquid carries on from where it was, rather than catching up
    currents.time = Math.max(currents.time, now - dt);
    runCurrentsTo(currents, now, music());
  }
  drawCells(now, currentsView(currents));
  drawScreen();
}

if (IS_LOCKSCREEN) {
  // the recorder asks for each frame by its time in the video
  window.lockscreenLoopSeconds = LOOP_SECONDS / LOCKSCREEN_SPEED;
  window.renderAt = (videoSeconds) => {
    const time = videoSeconds * LOCKSCREEN_SPEED;
    drawCells(time, recordingView(time));
    drawScreen();
  };
} else {
  requestAnimationFrame(frame);
}
