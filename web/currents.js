// The currents: a small fluid simulation of the liquid, run on the GPU (Jos Stam's "stable
// fluids", as games use for smoke and water).
//
// The resting picture is the liquid as seen from the ball: a current runs along its stripes,
// away from the vanishing point, so the stripes themselves stay where they are. On top of that
// the liquid is stirred, gently everywhere and hard in the ball's wake (harder on each beat),
// and its eddies are kept lively ("vorticity confinement"). The eddies push the stripes
// sideways, and the current carries those pushes on along the stripes, where they slowly
// settle back: so ripples keep forming and running off downstream, and the picture keeps
// returning to rest.
//
// It runs on a grid over the whole screen. What the cell pass reads is "pushed": how far the
// stripes have been pushed at each point, in stripes, and how far the liquid there has been
// carried, in squares (for things floating in it).

const CURRENTS_CELLS_PER_SQUARE = 128;
const CURRENTS_LONGEST_STEP = 1 / 30;
const PRESSURE_ITERATIONS = 20;
// how much the liquid's own motion dies away each second, and how lively its eddies are kept
const CURRENTS_DAMPING = 1.5;
const CURRENTS_CONFINEMENT = 2.0;
// how far apart the stirring's pushes are, in squares, and how fast they change
const STIRRING_SIZE = 0.16;
const STIRRING_CHANGE = 0.6;
// seconds of currents run before the first frame, so the liquid starts already moving
const CURRENTS_WARM_UP = 6;

const CURRENTS_SHADER = (main) => SCENE_SHADER + `
uniform sampler2D uVelocity;
uniform sampler2D uPushed;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform sampler2D uCurl;
uniform sampler2D uRestSlope;
uniform vec4 uArea;
uniform vec2 uGrid;
uniform float uStep;

const float CURRENT_SPEED = ${glslFloat(SCENE.currents.speed)};
const float STIRRING = ${glslFloat(SCENE.currents.stirring)};
const float WAKE_STIRRING = ${glslFloat(SCENE.currents.wakeStirring)};
const float SETTLING = ${glslFloat(SCENE.currents.settling)};
const float DAMPING = ${glslFloat(CURRENTS_DAMPING)};
const float CONFINEMENT = ${glslFloat(CURRENTS_CONFINEMENT)};
const float STIRRING_SIZE = ${glslFloat(STIRRING_SIZE)};
const float STIRRING_CHANGE = ${glslFloat(STIRRING_CHANGE)};

// this grid cell's place in its textures, and in the scene (fractions of the cover square)
vec2 here() { return gl_FragCoord.xy / uGrid; }
vec2 sceneAt(vec2 place) { return uArea.xy + place * (uArea.zw - uArea.xy); }
vec2 placeOf(vec2 uv) { return (uv - uArea.xy) / (uArea.zw - uArea.xy); }
// the size of a grid cell, in squares
float cell() { return (uArea.z - uArea.x) / uGrid.x; }

// The steady current: away from the vanishing point, turned to run along the resting stripes
// (even where they fold into swirls), so it carries pushes along them without moving them.
vec2 current(vec2 uv) {
  vec2 slope = texture(uRestSlope, placeOf(uv)).xy;
  vec2 along = vec2(-slope.y, slope.x) / (length(slope) + 1e-3);
  return CURRENT_SPEED * dot(normalize(uv - VANISHING_POINT), along) * along;
}

${main}
`;

const CURRENTS_PASSES = {
  // how steeply the resting stripes climb here, in stripes per square (worked out once)
  restSlope: `void main() {
    vec2 uv = sceneAt(here());
    vec2 e = vec2(0.5 * cell(), 0.0);
    vec2 slope = vec2(restStripes(uv + e.xy).x - restStripes(uv - e.xy).x,
                      restStripes(uv + e.yx).x - restStripes(uv - e.yx).x) / (2.0 * e.x);
    outCell = vec4(slope, 0.0, 1.0);
  }`,

  // how much the liquid is spinning at each cell
  curl: `void main() {
    vec2 p = here(), d = 1.0 / uGrid;
    float right = texture(uVelocity, p + vec2(d.x, 0.0)).y, left = texture(uVelocity, p - vec2(d.x, 0.0)).y;
    float below = texture(uVelocity, p + vec2(0.0, d.y)).x, above = texture(uVelocity, p - vec2(0.0, d.y)).x;
    outCell = vec4((right - left - below + above) / (2.0 * cell()), 0.0, 0.0, 1.0);
  }`,

  // the stirring, and a nudge that keeps each eddy spinning
  stir: `void main() {
    vec2 p = here(), d = 1.0 / uGrid, uv = sceneAt(p);
    vec2 velocity = texture(uVelocity, p).xy;
    float spin = texture(uCurl, p).x;
    vec2 towardsSpin = vec2(abs(texture(uCurl, p + vec2(d.x, 0.0)).x) - abs(texture(uCurl, p - vec2(d.x, 0.0)).x),
                            abs(texture(uCurl, p + vec2(0.0, d.y)).x) - abs(texture(uCurl, p - vec2(0.0, d.y)).x));
    towardsSpin /= length(towardsSpin) + 1e-5;
    velocity += CONFINEMENT * cell() * vec2(towardsSpin.y, -towardsSpin.x) * spin * uStep;

    vec2 q = uv / STIRRING_SIZE;
    float t = uTime * STIRRING_CHANGE;
    vec2 push = vec2(valueNoise(q + vec2(0.9, 0.5) * t) + 0.6 * valueNoise(q * 1.9 - vec2(0.6, 0.8) * t + 5.1),
                     valueNoise(q + vec2(-0.5, 0.8) * t + 9.7) + 0.6 * valueNoise(q * 1.9 + vec2(0.6, -0.9) * t + 2.3));
    float strength = (STIRRING + WAKE_STIRRING * wakeAt(uv)) * (uKick + uEnergy);
    velocity += push * strength * uStep;
    outCell = vec4(velocity * exp(-DAMPING * uStep), 0.0, 1.0);
  }`,

  divergence: `void main() {
    vec2 p = here(), d = 1.0 / uGrid;
    float right = texture(uVelocity, p + vec2(d.x, 0.0)).x, left = texture(uVelocity, p - vec2(d.x, 0.0)).x;
    float below = texture(uVelocity, p + vec2(0.0, d.y)).y, above = texture(uVelocity, p - vec2(0.0, d.y)).y;
    outCell = vec4((right - left + below - above) / (2.0 * cell()), 0.0, 0.0, 1.0);
  }`,

  // one round of solving for the pressure that keeps the liquid from bunching up or thinning
  pressure: `void main() {
    vec2 p = here(), d = 1.0 / uGrid;
    float around = texture(uPressure, p + vec2(d.x, 0.0)).x + texture(uPressure, p - vec2(d.x, 0.0)).x
                 + texture(uPressure, p + vec2(0.0, d.y)).x + texture(uPressure, p - vec2(0.0, d.y)).x;
    outCell = vec4((around - texture(uDivergence, p).x * cell() * cell()) / 4.0, 0.0, 0.0, 1.0);
  }`,

  // takes the pressure's push off the velocity, so the liquid only swirls
  project: `void main() {
    vec2 p = here(), d = 1.0 / uGrid;
    vec2 slope = vec2(texture(uPressure, p + vec2(d.x, 0.0)).x - texture(uPressure, p - vec2(d.x, 0.0)).x,
                      texture(uPressure, p + vec2(0.0, d.y)).x - texture(uPressure, p - vec2(0.0, d.y)).x) / (2.0 * cell());
    outCell = vec4(texture(uVelocity, p).xy - slope, 0.0, 1.0);
  }`,

  // the liquid's motion carried along by the current and itself
  moveVelocity: `void main() {
    vec2 p = here(), uv = sceneAt(p);
    vec2 from = uv - (current(uv) + texture(uVelocity, p).xy) * uStep;
    outCell = vec4(texture(uVelocity, placeOf(from)).xy, 0.0, 1.0);
  }`,

  // The pushes carried downstream by the current and the liquid's motion, plus the new push
  // from the liquid's own motion across the resting stripes, settling back a little. In the
  // ball they're cleared: liquid comes out behind it unpushed. (x: pushed, yz: carried)
  movePushed: `void main() {
    vec2 p = here(), uv = sceneAt(p);
    vec2 motion = texture(uVelocity, p).xy;
    vec2 from = placeOf(uv - (current(uv) + motion) * uStep);
    bool onGrid = all(greaterThanEqual(from, vec2(0.0))) && all(lessThanEqual(from, vec2(1.0)));
    vec3 before = onGrid ? texture(uPushed, from).xyz : vec3(0.0);
    float pushed = before.x - dot(motion, texture(uRestSlope, p).xy) * uStep;
    vec2 carried = before.yz + motion * uStep;
    vec3 after = vec3(pushed, carried) * exp(-SETTLING * uStep);
    outCell = vec4(length(inBall(uv)) < 1.0 ? vec3(0.0) : after, 1.0);
  }`,
};

function compileCurrentsPasses() {
  return Object.fromEntries(Object.entries(CURRENTS_PASSES).map(([name, main]) => [name, createProgram(CURRENTS_SHADER(main))]));
}

function createField(width, height, format) {
  const texture = createTexture(gl.LINEAR, gl.LINEAR);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { texture, framebuffer };
}

// a field that's read from while its next state is written to the other copy
function createSwappingField(width, height, format) {
  return { read: createField(width, height, format), write: createField(width, height, format) };
}

function swap(field) {
  [field.read, field.write] = [field.write, field.read];
}

function createCurrents(area, time) {
  const width = Math.round((area[2] - area[0]) * CURRENTS_CELLS_PER_SQUARE);
  const height = Math.round((area[3] - area[1]) * CURRENTS_CELLS_PER_SQUARE);
  return {
    area, width, height, time,
    velocity: createSwappingField(width, height, gl.RG16F),
    pushed: createSwappingField(width, height, gl.RGBA16F),
    pressure: createSwappingField(width, height, gl.R16F),
    divergence: createField(width, height, gl.R16F),
    curl: createField(width, height, gl.R16F),
    restSlope: createField(width, height, gl.RG16F),
  };
}

// area: the part of the scene the grid covers, as [left, top, right, bottom] in squares
function startCurrentsAt(area, time) {
  const currents = createCurrents(area, time);
  runCurrentsPass(currents, "restSlope", currents.restSlope, {}, { kick: 1, energy: 0 }, 0);
  return currents;
}

// a second run of the currents, starting from exactly where this one is now
function copyCurrents(currents) {
  const copy = createCurrents(currents.area, currents.time);
  for (const name of ["velocity", "pushed", "pressure", "restSlope"]) {
    const from = currents[name].read || currents[name];
    const to = copy[name].read || copy[name];
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.framebuffer);
    gl.blitFramebuffer(0, 0, currents.width, currents.height, 0, 0, copy.width, copy.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  return copy;
}

function runCurrentsPass(currents, name, target, inputs, music, step) {
  const { program, uniforms } = currentsPasses[name];
  gl.useProgram(program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, currents.width, currents.height);
  Object.entries(inputs).forEach(([uniform, field], i) => bindTexture(4 + i, field.texture, uniforms[uniform]));
  bindTexture(7, currents.restSlope.texture, uniforms.uRestSlope);
  bindTexture(2, steady, uniforms.uTracedSteady);
  bindTexture(3, ripples, uniforms.uTracedRipples);
  gl.uniform4fv(uniforms.uArea, currents.area);
  gl.uniform2f(uniforms.uGrid, currents.width, currents.height);
  gl.uniform1f(uniforms.uStep, step);
  gl.uniform1f(uniforms.uTime, currents.time);
  gl.uniform1f(uniforms.uKick, music.kick);
  gl.uniform1f(uniforms.uEnergy, music.energy);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function stepCurrentsOnce(currents, step, music) {
  const { velocity, pushed, pressure } = currents;
  runCurrentsPass(currents, "curl", currents.curl, { uVelocity: velocity.read }, music, step);
  runCurrentsPass(currents, "stir", velocity.write, { uVelocity: velocity.read, uCurl: currents.curl }, music, step);
  swap(velocity);
  runCurrentsPass(currents, "divergence", currents.divergence, { uVelocity: velocity.read }, music, step);
  for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
    runCurrentsPass(currents, "pressure", pressure.write, { uPressure: pressure.read, uDivergence: currents.divergence }, music, step);
    swap(pressure);
  }
  runCurrentsPass(currents, "project", velocity.write, { uVelocity: velocity.read, uPressure: pressure.read }, music, step);
  swap(velocity);
  runCurrentsPass(currents, "movePushed", pushed.write, { uVelocity: velocity.read, uPushed: pushed.read }, music, step);
  swap(pushed);
  runCurrentsPass(currents, "moveVelocity", velocity.write, { uVelocity: velocity.read }, music, step);
  swap(velocity);
  currents.time += step;
}

// runs the currents on to the given time, in steps short enough to stay smooth, or (for a
// recording) in fixed steps, up to the last one before that time
function runCurrentsTo(currents, time, music, fixedStep = 0) {
  if (fixedStep) {
    while (currents.time + fixedStep <= time + 1e-6) stepCurrentsOnce(currents, fixedStep, music);
    return;
  }
  while (currents.time < time - 1e-6) {
    stepCurrentsOnce(currents, Math.min(time - currents.time, CURRENTS_LONGEST_STEP), music);
  }
}
