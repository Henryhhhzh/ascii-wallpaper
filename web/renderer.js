// Same scale as before (the screen is 1080 art pixels tall, the ball's radius is 90), with
// the cover square centred on screen and the old field carrying on around it.
const ART_VIEW_HEIGHT = 1080;
const ART_PER_UV = 90 / 0.114;
const ROWS_PER_SCREEN = 162 / 1.85;
const BLOOM = 0.3;
const BLOOM_PUMP = 1.2;
const CHAR_ASPECT = 1.85;
// each character is a 2x4 grid of dots for the liquid's lines, as in the first video
const DOTS_X = 2;
const DOTS_Y = 4;
// marks a liquid cell, drawn from the dots rather than as a character
const DOTS_GLYPH = 254;
// Characters from darkest (sparse) to brightest (dense), as image-to-ASCII converters use.
const GLYPHS = " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

const canvas = document.getElementById("screen");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });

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
  const cellH = Math.max(Math.ceil(height / ROWS_PER_SCREEN / DOTS_Y) * DOTS_Y, 8);
  const cellW = Math.max(Math.round(cellH / CHAR_ASPECT / DOTS_X) * DOTS_X, 4);
  const cols = Math.ceil(width / cellW);
  const rows = Math.ceil(height / cellH);
  const dotPitch = [cellW / DOTS_X, cellH / DOTS_Y];

  const dotTexture = createTexture(gl.NEAREST, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, cols * DOTS_X, rows * DOTS_Y);
  const dotTarget = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, dotTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dotTexture, 0);

  const cellTexture = createTexture(gl.LINEAR_MIPMAP_LINEAR, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 3, gl.RGBA8, cols, rows);
  const cellTarget = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, cellTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cellTexture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return {
    width, height, cellW, cellH, cols, rows, cellTexture, cellTarget, dotPitch, dotTexture, dotTarget,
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

const dotPass = createProgram(DOT_SHADER);
const cellPass = createProgram(CELL_SHADER);
const drawPass = createProgram(DRAW_SHADER);

gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

const cover = loadCover();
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
});

let audio = createAudioState();
let lastTime = performance.now() / 1000;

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

// the cover, the motion and the music, as both the dot and the cell passes need them
function setSceneUniforms(uniforms, now) {
  bindTexture(0, cover, uniforms.uCover);
  gl.uniform2f(uniforms.uCellSize, surface.cellW, surface.cellH);
  gl.uniform2f(uniforms.uScreen, surface.width, surface.height);
  gl.uniform2f(uniforms.uCoverOrigin, surface.coverOrigin[0], surface.coverOrigin[1]);
  gl.uniform1f(uniforms.uCoverSize, surface.coverSize);
  gl.uniform1f(uniforms.uTime, now);
  gl.uniform1f(uniforms.uKick, kickFrom(audio));
  gl.uniform1f(uniforms.uPulse, pulseFrom(audio));
  gl.uniform1f(uniforms.uEnergy, audio.energy);
  gl.uniform2fv(uniforms["uRipples[0]"], rippleUniform(audio.ripples, now));
}

function drawDots(now) {
  const { program, uniforms } = dotPass;
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, surface.dotTarget);
  gl.viewport(0, 0, surface.cols * DOTS_X, surface.rows * DOTS_Y);
  setSceneUniforms(uniforms, now);
  gl.uniform2f(uniforms.uDotPitch, surface.dotPitch[0], surface.dotPitch[1]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function drawCells(now) {
  const { program, uniforms } = cellPass;
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, surface.cellTarget);
  gl.viewport(0, 0, surface.cols, surface.rows);
  setSceneUniforms(uniforms, now);
  gl.uniform1f(uniforms.uRampLength, GLYPHS.length);
  gl.uniform1f(uniforms.uDotsGlyph, DOTS_GLYPH);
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
  bindTexture(2, surface.dotTexture, uniforms.uDots);
  gl.uniform2f(uniforms.uCellSize, surface.cellW, surface.cellH);
  gl.uniform2f(uniforms.uDotPitch, surface.dotPitch[0], surface.dotPitch[1]);
  gl.uniform1f(uniforms.uDotsGlyph, DOTS_GLYPH);
  gl.uniform2f(uniforms.uCells2, surface.cols, surface.rows);
  gl.uniform1f(uniforms.uGlyphCount, GLYPHS.length);
  gl.uniform1f(uniforms.uBloom, BLOOM * (1 + BLOOM_PUMP * audio.energy));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function frame() {
  const now = performance.now() / 1000;
  const dt = Math.min(now - lastTime, 0.1);
  lastTime = now;

  audio = updateAudio(audio, now, dt);
  drawDots(now);
  drawCells(now);
  drawScreen();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
