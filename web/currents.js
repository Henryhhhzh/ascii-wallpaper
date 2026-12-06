// The currents: a small fluid simulation of the liquid, run on the GPU (Jos Stam's "stable
// fluids", as games use for smoke and water).
//
// The resting picture is the liquid as seen from the ball: a current runs along its stripes,
// away from the vanishing point, so the stripes themselves stay where they are. In front of the
// ball the liquid is undisturbed; behind it, it's stirred up (harder on each beat) into eddies
// that are shed and swept off downstream, kept lively by "vorticity confinement". The eddies
// carry the liquid about, folding its stripes, while it slowly settles back, so the picture
// keeps returning to rest. The liquid touching the ball moves with it.
//
// It runs on a grid over the whole screen. What the cell pass reads is "carried": how far the
// liquid at each point has been carried from its resting place, in squares. The stripes and
// the molten tail are drawn as they were where it came from.

const CURRENTS_CELLS_PER_SQUARE = 128;
const CURRENTS_LONGEST_STEP = 1 / 30;
const PRESSURE_ITERATIONS = 20;
// how much the liquid's own motion dies away each second, and how lively its eddies are kept
const CURRENTS_DAMPING = 0.8;
const CURRENTS_CONFINEMENT = 1.0;
// how far apart the stirring's pushes are, in squares, and how fast they change
const STIRRING_SIZE = 0.3;
const STIRRING_CHANGE = 0.4;
// Beyond the wake's left edge (towards the bottom left of the screen) the ball's wash still
// stirs the liquid, more gently: this much of the wake's stirring at its edge, dying away over
// this many degrees further round towards the front of the ball
const SIDE_STIRRING = 0.6;
const SIDE_SPREAD = 60;
// seconds of currents run before the first frame, so the liquid starts already moving
const CURRENTS_WARM_UP = 6;

const CURRENTS_SHADER = (main) => SCENE_SHADER + `
uniform sampler2D uVelocity;
uniform sampler2D uCarried;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform sampler2D uCurl;
uniform vec4 uArea;
uniform vec2 uGrid;
uniform float uStep;

const float CURRENT_SPEED = ${glslFloat(SCENE.currents.speed)};
const float STIRRING = ${glslFloat(SCENE.currents.stirring)};
const float SETTLING = ${glslFloat(SCENE.currents.settling)};
const float DAMPING = ${glslFloat(CURRENTS_DAMPING)};
const float CONFINEMENT = ${glslFloat(CURRENTS_CONFINEMENT)};
const float STIRRING_SIZE = ${glslFloat(STIRRING_SIZE)};
const float STIRRING_CHANGE = ${glslFloat(STIRRING_CHANGE)};
const float SIDE_STIRRING = ${glslFloat(SIDE_STIRRING)};
const float SIDE_SPREAD = ${glslFloat(SIDE_SPREAD)};

// how hard the ball stirs the liquid here: its wake, and more gently off to its left
float stirredAt(vec2 uv) {
  vec2 frame = pathFrame(uv + pathAhead() * R_UV);
  float leftward = smooth01((WAKE_OPENING_LEFT + SIDE_SPREAD - abs(degrees(atan(frame.y, frame.x)))) / SIDE_SPREAD);
  float beside = frame.y < 0.0 ? SIDE_STIRRING * leftward : 0.0;
  return max(wakeAt(uv), beside * smooth01(length(frame) / (2.0 * R_UV)));
}

// this grid cell's place in its textures, and in the scene (fractions of the cover square)
vec2 here() { return gl_FragCoord.xy / uGrid; }
vec2 sceneAt(vec2 place) { return uArea.xy + place * (uArea.zw - uArea.xy); }
vec2 placeOf(vec2 uv) { return (uv - uArea.xy) / (uArea.zw - uArea.xy); }
// the size of a grid cell, in squares
float cell() { return (uArea.z - uArea.x) / uGrid.x; }

// the steady current, away from the vanishing point
vec2 current(vec2 uv) { return CURRENT_SPEED * normalize(uv - VANISHING_POINT); }

// With straight stripes the ball is solid: the current has to go round it, which bends the
// stripes, and peels off behind it into eddies. Inside it the liquid's own motion cancels the
// current.
bool solid(vec2 uv) { return STRAIGHT && length(inBall(uv)) < 1.0; }

vec2 velocityAt(vec2 place) {
  vec2 uv = sceneAt(place);
  return solid(uv) ? -current(uv) : texture(uVelocity, place).xy;
}

float pressureAt(vec2 place, float here) {
  return solid(sceneAt(place)) ? here : texture(uPressure, place).x;
}

${main}
`;

const CURRENTS_PASSES = {

  // how much the liquid is spinning at each cell
  curl: `void main() {
    vec2 p = here(), d = 1.0 / uGrid;
    float right = texture(uVelocity, p + vec2(d.x, 0.0)).y, left = texture(uVelocity, p - vec2(d.x, 0.0)).y;
    float below = texture(uVelocity, p + vec2(0.0, d.y)).x, above = texture(uVelocity, p - vec2(0.0, d.y)).x;
    outCell = vec4((right - left - below + above) / (2.0 * cell()), 0.0, 0.0, 1.0);
  }`,

  // the ball's stirring of the liquid behind it, shed downstream with the current, and a nudge
  // that keeps each eddy spinning
  stir: `void main() {
    vec2 p = here(), d = 1.0 / uGrid, uv = sceneAt(p);
    vec2 velocity = texture(uVelocity, p).xy;
    float spin = texture(uCurl, p).x;
    vec2 towardsSpin = vec2(abs(texture(uCurl, p + vec2(d.x, 0.0)).x) - abs(texture(uCurl, p - vec2(d.x, 0.0)).x),
                            abs(texture(uCurl, p + vec2(0.0, d.y)).x) - abs(texture(uCurl, p - vec2(0.0, d.y)).x));
    towardsSpin /= length(towardsSpin) + 1e-5;
    velocity += CONFINEMENT * cell() * vec2(towardsSpin.y, -towardsSpin.x) * spin * uStep;

    vec2 q = (pathFrame(uv) - vec2(CURRENT_SPEED * uTime, 0.0)) / STIRRING_SIZE;
    float t = uTime * STIRRING_CHANGE;
    vec2 push = vec2(valueNoise(q + vec2(0.9, 0.5) * t) + 0.6 * valueNoise(q * 1.9 - vec2(0.6, 0.8) * t + 5.1),
                     valueNoise(q + vec2(-0.5, 0.8) * t + 9.7) + 0.6 * valueNoise(q * 1.9 + vec2(0.6, -0.9) * t + 2.3));
    // eased in over two ball radii, so right by the ball the flow round it shapes the stripes
    float strength = STIRRING * stirredAt(uv) * (uKick + uEnergy) * smooth01((length(inBall(uv)) - 1.0) / 2.0);
    velocity += push * strength * uStep;
    outCell = vec4(velocity * exp(-DAMPING * uStep), 0.0, 1.0);
  }`,

  divergence: `void main() {
    vec2 p = here(), d = 1.0 / uGrid;
    float right = velocityAt(p + vec2(d.x, 0.0)).x, left = velocityAt(p - vec2(d.x, 0.0)).x;
    float below = velocityAt(p + vec2(0.0, d.y)).y, above = velocityAt(p - vec2(0.0, d.y)).y;
    outCell = vec4((right - left + below - above) / (2.0 * cell()), 0.0, 0.0, 1.0);
  }`,

  // one round of solving for the pressure that keeps the liquid from bunching up or thinning
  pressure: `void main() {
    vec2 p = here(), d = 1.0 / uGrid;
    float centre = texture(uPressure, p).x;
    float around = pressureAt(p + vec2(d.x, 0.0), centre) + pressureAt(p - vec2(d.x, 0.0), centre)
                 + pressureAt(p + vec2(0.0, d.y), centre) + pressureAt(p - vec2(0.0, d.y), centre);
    outCell = vec4((around - texture(uDivergence, p).x * cell() * cell()) / 4.0, 0.0, 0.0, 1.0);
  }`,

  // takes the pressure's push off the velocity, so the liquid only swirls and flows round the
  // ball rather than through it
  project: `void main() {
    vec2 p = here(), d = 1.0 / uGrid, uv = sceneAt(p);
    float centre = texture(uPressure, p).x;
    vec2 slope = vec2(pressureAt(p + vec2(d.x, 0.0), centre) - pressureAt(p - vec2(d.x, 0.0), centre),
                      pressureAt(p + vec2(0.0, d.y), centre) - pressureAt(p - vec2(0.0, d.y), centre)) / (2.0 * cell());
    float outsideBall = STRAIGHT ? 1.0 : smooth01((length(inBall(uv)) - 1.0) / 0.15);
    outCell = vec4(solid(uv) ? -current(uv) : (texture(uVelocity, p).xy - slope) * outsideBall, 0.0, 1.0);
  }`,

  // the liquid's motion carried along by the current and itself
  moveVelocity: `void main() {
    vec2 p = here(), uv = sceneAt(p);
    vec2 from = uv - (current(uv) + texture(uVelocity, p).xy) * uStep;
    outCell = vec4(texture(uVelocity, placeOf(from)).xy, 0.0, 1.0);
  }`,

  // How far the liquid has been carried, swept downstream by the current and its own motion,
  // plus this step's motion, settling back a little. Liquid comes out of the ball at rest.
  // Straight stripes look the same slid along themselves, so then only motion across them
  // counts (liquid held up behind the ball would otherwise pile up a lag that shows as smears).
  moveCarried: `void main() {
    vec2 p = here(), uv = sceneAt(p);
    vec2 motion = texture(uVelocity, p).xy;
    vec2 from = placeOf(uv - (current(uv) + motion) * uStep);
    bool onGrid = all(greaterThanEqual(from, vec2(0.0))) && all(lessThanEqual(from, vec2(1.0)));
    vec2 along = normalize(uv - VANISHING_POINT);
    vec2 moved = STRAIGHT ? motion - dot(motion, along) * along : motion;
    vec2 carried = (onGrid ? texture(uCarried, from).xy : vec2(0.0)) + moved * uStep;
    if (solid(uv)) {
      // the solid ball has no liquid of its own, so it takes on that round it (rather than
      // feeding still liquid into its wake)
      vec2 d = 1.0 / uGrid;
      carried = 0.25 * (texture(uCarried, p + vec2(d.x, 0.0)).xy + texture(uCarried, p - vec2(d.x, 0.0)).xy
                      + texture(uCarried, p + vec2(0.0, d.y)).xy + texture(uCarried, p - vec2(0.0, d.y)).xy);
    } else if (length(inBall(uv)) < 1.0) {
      carried = vec2(0.0);
    }
    outCell = vec4(carried * exp(-SETTLING * uStep), 0.0, 1.0);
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
    carried: createSwappingField(width, height, gl.RG16F),
    pressure: createSwappingField(width, height, gl.R16F),
    divergence: createField(width, height, gl.R16F),
    curl: createField(width, height, gl.R16F),
  };
}

// a second run of the currents, starting from exactly where this one is now
function copyCurrents(currents) {
  const copy = createCurrents(currents.area, currents.time);
  for (const name of ["velocity", "carried", "pressure"]) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, currents[name].read.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy[name].read.framebuffer);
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
  const { velocity, carried, pressure } = currents;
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
  runCurrentsPass(currents, "moveCarried", carried.write, { uVelocity: velocity.read, uCarried: carried.read }, music, step);
  swap(carried);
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
