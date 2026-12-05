// The reference frame is 1080 art-pixels tall, showing rows 120..1200, centred on X = 540.
// To fill a wide screen we keep that vertical framing and just let the field extend sideways.
const ART_VIEW_TOP = 120;
const ART_VIEW_HEIGHT = 1080;
const ART_CENTRE_X = 540;
// Each character covers 2x4 dots. Sized like an image-to-ASCII conversion of the cover,
// where the ball is about 21 characters wide and characters are about twice as tall as wide.
const DOT_W_ART = 4.2;
const DOT_H_ART = 3.8;
const BLOOM = 0.3;
const BLOOM_PUMP = 1.2;
// Characters from darkest (sparse) to brightest (dense), as image-to-ASCII converters use.
const GLYPHS = " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";
const DOTS_X = 2;
const DOTS_Y = 4;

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

function createTarget(texture) {
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return framebuffer;
}

// Draws every glyph once into a strip, one cell each.
function buildAtlas(cellW, cellH) {
  const atlas = document.createElement("canvas");
  atlas.width = cellW * GLYPHS.length;
  atlas.height = cellH;
  const ctx = atlas.getContext("2d");
  // Normal monospace characters, squeezed or stretched sideways just enough to fill the cell width.
  const size = cellH * 0.85;
  ctx.font = `${size}px Menlo, monospace`;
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

  const artPerPixel = ART_VIEW_HEIGHT / height;
  const pitchX = Math.max(Math.round(DOT_W_ART / artPerPixel), 2);
  const pitchY = Math.max(Math.round(DOT_H_ART / artPerPixel), 2);
  const artPerDot = [pitchX * artPerPixel, pitchY * artPerPixel];
  const cellW = pitchX * DOTS_X;
  const cellH = pitchY * DOTS_Y;
  const cols = Math.ceil(width / cellW);
  const rows = Math.ceil(height / cellH);
  const dotCols = cols * DOTS_X;
  const dotRows = rows * DOTS_Y;
  const origin = [ART_CENTRE_X - (dotCols * artPerDot[0]) / 2, ART_VIEW_TOP];

  const dotTexture = createTexture(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
  gl.texStorage2D(gl.TEXTURE_2D, 4, gl.RGBA8, dotCols, dotRows);
  const cellTexture = createTexture(gl.NEAREST, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, cols, rows);

  const atlas = buildAtlas(cellW, cellH);
  return {
    width, height, pitchX, pitchY, artPerDot, cellW, cellH, cols, rows, dotCols, dotRows, origin,
    dotTexture, dotTarget: createTarget(dotTexture),
    cellTexture, cellTarget: createTarget(cellTexture),
    atlas,
  };
}

const dotPass = createProgram(DOT_SHADER);
const cellPass = createProgram(CELL_SHADER);
const drawPass = createProgram(DRAW_SHADER);

gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

let surface = buildSurface();
window.addEventListener("resize", () => { surface = buildSurface(); });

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

function drawDots(time, now) {
  const { program, uniforms } = dotPass;
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, surface.dotTarget);
  gl.viewport(0, 0, surface.dotCols, surface.dotRows);
  gl.uniform2f(uniforms.uDots, surface.dotCols, surface.dotRows);
  gl.uniform2f(uniforms.uOrigin, surface.origin[0], surface.origin[1]);
  gl.uniform2f(uniforms.uArtPerDot, surface.artPerDot[0], surface.artPerDot[1]);
  gl.uniform1f(uniforms.uTime, time);
  gl.uniform1f(uniforms.uKick, kickFrom(audio));
  gl.uniform1f(uniforms.uPulse, pulseFrom(audio));
  gl.uniform1f(uniforms.uEnergy, audio.energy);
  gl.uniform2fv(uniforms["uRipples[0]"], rippleUniform(audio.ripples, now));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindTexture(gl.TEXTURE_2D, surface.dotTexture);
  gl.generateMipmap(gl.TEXTURE_2D);
}

function drawCells() {
  const { program, uniforms } = cellPass;
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, surface.cellTarget);
  gl.viewport(0, 0, surface.cols, surface.rows);
  bindTexture(0, surface.dotTexture, uniforms.uDotTex);
  gl.uniform1f(uniforms.uRampStart, 0);
  gl.uniform1f(uniforms.uRampLength, GLYPHS.length);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function drawScreen() {
  const { program, uniforms } = drawPass;
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, surface.width, surface.height);
  bindTexture(0, surface.cellTexture, uniforms.uCells);
  bindTexture(1, surface.atlas, uniforms.uAtlas);
  bindTexture(2, surface.dotTexture, uniforms.uDotTex);
  gl.uniform2f(uniforms.uCellSize, surface.cellW, surface.cellH);
  gl.uniform2f(uniforms.uDots, surface.dotCols, surface.dotRows);
  gl.uniform2f(uniforms.uDotPitch, surface.pitchX, surface.pitchY);
  gl.uniform1f(uniforms.uGlyphCount, GLYPHS.length);
  gl.uniform1f(uniforms.uBloom, BLOOM * (1 + BLOOM_PUMP * audio.energy));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function frame() {
  const now = performance.now() / 1000;
  const dt = Math.min(now - lastTime, 0.1);
  lastTime = now;

  audio = updateAudio(audio, now, dt);
  drawDots(now % (32 * BEAT_SECONDS), now);
  drawCells();
  drawScreen();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
