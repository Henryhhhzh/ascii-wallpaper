// The coded cover: GLSL that draws the album cover from the settings in config.js, instead
// of reading the photo. It's spliced into the cell shader (shaders.js), which then moves and
// lights it exactly as it does the photo. Every number in here was measured from the cover.
const IS_CODED = SCENE.cover === "coded";

const glslFloat = (n) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const glslVec2 = ([x, y]) => `vec2(${glslFloat(x)}, ${glslFloat(y)})`;
const glslVec3 = ([r, g, b]) => `vec3(${glslFloat(r)}, ${glslFloat(g)}, ${glslFloat(b)})`;

// a colour gradient through sorted [where, colour] stops, as a chain of mixes
function glslGradient(name, stops) {
  const steps = stops.slice(1).map(([at, colour], i) => {
    const from = stops[i][0];
    return `  c = mix(c, ${glslVec3(colour)}, clamp((t - ${glslFloat(from)}) / ${glslFloat(at - from)}, 0.0, 1.0));`;
  });
  return `vec3 ${name}(float t) {\n  vec3 c = ${glslVec3(stops[0][1])};\n${steps.join("\n")}\n  return c;\n}`;
}

const { stripes, ball, redLine, tail, marbling } = SCENE;

const CODED_COVER = `
const vec2 VANISHING_POINT = ${glslVec2(stripes.vanishingPoint)};
const float STRIPE_DENSITY = ${glslFloat(stripes.density)};
const float STRIPE_THICKNESS = ${glslFloat(stripes.thickness)};
const float STRIPE_OFFSET = ${glslFloat(stripes.offset)};
const vec3 GAP_COLOUR = ${glslVec3(stripes.gapColour)};
const float STRIPE_WAVER = ${glslFloat(stripes.waver)};
const float STRIPE_VARIETY = ${glslFloat(stripes.variety)};
const float SKY_GRAIN = ${glslFloat(SCENE.skyGrain)};
const float TOP_FADE = ${glslFloat(SCENE.topFade)};

const vec3 WATERLINE = ${glslVec3(ball.waterline)};
const vec3 BALL_METAL = ${glslVec3(ball.metal)};
const vec3 BALL_SKY = ${glslVec3(ball.sky)};
const vec3 BALL_REFLECTION = ${glslVec3(ball.reflection)};
const vec3 BALL_HIGHLIGHT = ${glslVec3(ball.highlight)};
const vec3 POOL_COLOUR = ${glslVec3(ball.pool)};
const float POOL_WIDTH = ${glslFloat(ball.poolWidth)};
const vec2 POCKET_START = ${glslVec2(ball.pocket[0])};
const vec2 POCKET_END = ${glslVec2(ball.pocket[1])};
const float POCKET_WIDTH = ${glslFloat(ball.pocketWidth)};

const vec2 RED_START = ${glslVec2(redLine.start)};
const float RED_WIDTH_START = ${glslFloat(redLine.widthAtStart)};
const float RED_WIDTH_BALL = ${glslFloat(redLine.widthAtBall)};
const vec3 RED_COLOUR = ${glslVec3(redLine.colour)};
const vec3 RED_COLOUR_BALL = ${glslVec3(redLine.colourAtBall)};

const int TAIL_POINTS = ${tail.path.length};
const vec2 TAIL_PATH[${tail.path.length}] = vec2[](${tail.path.map(glslVec2).join(", ")});
const float TAIL_WIDTH_START = ${glslFloat(tail.widthAtStart)};
const float TAIL_WIDTH_END = ${glslFloat(tail.widthAtEnd)};

const float MARBLE_STRENGTH = ${glslFloat(marbling.strength)};
const float MARBLE_SIZE = ${glslFloat(marbling.size)};
const float WAKE_OPENING_LEFT = ${glslFloat(marbling.openingLeft)};
const float WAKE_OPENING_RIGHT = ${glslFloat(marbling.openingRight)};
const float CALM_WAVES = ${glslFloat(marbling.calmWaves)};
const float PARTING = 1.0;
const float MARBLE_SEED = ${glslFloat(marbling.seed)};

${glslGradient("lightAt", SCENE.light)}
${glslGradient("tailColourAt", tail.colours)}

// the direction the ball has come from the vanishing point; behind it (+along) is its wake
vec2 pathAhead() { return normalize(BALL_UV - VANISHING_POINT); }

// along (+ = behind the ball) and across (+ = to its right) the ball's path, in cover units
vec2 pathFrame(vec2 uv) {
  vec2 ahead = pathAhead();
  vec2 d = uv - BALL_UV;
  return vec2(dot(d, ahead), d.x * ahead.y - d.y * ahead.x);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amplitude = 0.6;
  for (int i = 0; i < 2; i++) {
    sum += amplitude * valueNoise(p);
    p = p * 2.03 + vec2(17.1, 9.3);
    amplitude *= 0.5;
  }
  return sum;
}

// How stirred up the liquid is here: nothing in front of the ball, opening into a wide wake
// behind it that gets wilder further back.
float wakeAt(vec2 uv) {
  vec2 frame = pathFrame(uv + pathAhead() * R_UV);
  float angle = degrees(atan(frame.y, frame.x));
  float opening = frame.y > 0.0 ? WAKE_OPENING_RIGHT : WAKE_OPENING_LEFT;
  float inside = smooth01((opening - abs(angle)) / 12.0);
  return inside * smooth01(length(frame) / (2.0 * R_UV)) * (0.6 + 0.4 * smooth01(frame.x / (6.0 * R_UV)));
}

// how far (in stripes) the stripes are thrown sideways here: folded swirls in the wake and a
// gentle swell everywhere else
float marbleAt(vec2 uv) {
  vec2 frame = pathFrame(uv);
  vec2 q = frame / (MARBLE_SIZE * vec2(1.0, 1.6)) + MARBLE_SEED;
  vec2 warp = vec2(fbm(q * 0.6), fbm(q * 0.6 + vec2(5.2, 1.3)));
  float swirl = fbm(q + 0.9 * warp);
  float swell = valueNoise(frame / (MARBLE_SIZE * 3.0) + MARBLE_SEED * 2.0);
  float wake = wakeAt(uv);
  return MARBLE_STRENGTH * wake * swirl + CALM_WAVES * swell * (1.0 - wake);
}

// The stripes part round the ball the way a stream parts round a stone: each point reads
// the stripe it would be on if the ball weren't there.
vec2 partedAroundBall(vec2 uv) {
  vec2 frame = pathFrame(uv);
  float r = length(frame);
  float reach = max(frame.x < 0.0 ? r : length(vec2(frame.y, frame.x * 1.9)), R_UV);
  float clear = frame.y * (1.0 - pow(R_UV / reach, 2.0));
  vec2 ahead = pathAhead();
  return uv + vec2(ahead.y, -ahead.x) * PARTING * (frame.y - clear);
}

// How lit the stripes are here (0 = gap, 1 = the middle of a stripe), and how rounded.
// Like the painted cover's, they're not perfect: each wavers a little, and has its own
// thickness and brightness. Perfectly regular stripes would print as rows of the same letter.
vec3 stripeShape(vec2 uv) {
  vec2 q = partedAroundBall(uv);
  float w = (q.x - VANISHING_POINT.x) / (q.y - VANISHING_POINT.y);
  float phase = w * STRIPE_DENSITY + STRIPE_OFFSET + marbleAt(uv) + STRIPE_WAVER * valueNoise(uv * 110.0);
  float stripe = floor(phase);
  float thickness = STRIPE_THICKNESS * (1.0 + STRIPE_VARIETY * (hash21(vec2(stripe, 3.1)) - 0.5));
  float fromMiddle = abs(fract(phase) - 0.5) / (0.5 * thickness);
  float brightness = 1.0 + STRIPE_VARIETY * (hash21(vec2(stripe, 7.7)) - 0.5);
  return vec3(smooth01((1.0 - fromMiddle) / 0.25), 0.6 + 0.4 * sqrt(max(1.0 - fromMiddle * fromMiddle, 0.0)), brightness);
}

vec3 liquidAt(vec2 uv) {
  vec3 shape = stripeShape(uv);
  float lit = shape.x;
  float rounded = shape.y * shape.z;
  float diagonal = uv.y - 0.325 * uv.x;
  vec3 light = lightAt(diagonal) * smooth01((uv.y + TOP_FADE) / (2.0 * TOP_FADE));
  // the stripes break up into a haze of purple speckle as they fade into the sky
  float skyward = SKY_GRAIN * (1.0 - smooth01((diagonal + 0.12) / 0.22));
  float speck = hash21(floor(uv * 948.0));
  vec3 haze = light * vec3(0.95, 0.75, 1.15) * speck * 0.9;
  vec3 gap = mix(GAP_COLOUR, haze, skyward);
  vec3 colour = mix(gap, light * rounded, lit);
  return colour * mix(1.0, 2.0 * speck * speck, skyward);
}

// how far below the liquid's surface this point of the ball is (negative = above it); the
// surface is a curve through the waterline's three heights
float underLiquid(vec2 p) {
  float middle = WATERLINE.y;
  float tilt = 0.5 * (WATERLINE.z - WATERLINE.x);
  float bow = 0.5 * (WATERLINE.x + WATERLINE.z) - middle;
  return p.y - (middle + tilt * p.x + bow * p.x * p.x);
}

bool codedIsMetal(vec2 uv) {
  vec2 p = (uv - BALL_UV) / R_UV;
  return dot(p, p) < 1.0 && underLiquid(p) < 0.0;
}

// A chrome ball lit from the upper left: bright sky reflected above its middle, the striped
// liquid mirrored below it, shading off to the right, with two window-like highlights.
vec3 metalAt(vec2 p) {
  vec3 n = vec3(p, sqrt(max(1.0 - dot(p, p), 0.0)));
  vec3 reflected = vec3(2.0 * n.z * n.xy, 2.0 * n.z * n.z - 1.0);
  float upper = smooth01(-reflected.y * 2.0 + 0.4);
  vec3 stripe = stripeShape(BALL_UV + reflected.xy * R_UV * 1.6);
  vec3 mirrored = BALL_REFLECTION * (0.3 + 0.35 * stripe.x * stripe.y);
  vec3 colour = mix(mirrored, BALL_METAL * 1.25, upper);
  colour *= 0.35 + 0.75 * smooth01((0.95 - p.x - 0.2 * p.y) / 1.2);
  colour = mix(colour, BALL_SKY, smooth01((p.x - 0.55) / 0.4) * 0.8);
  float glints = exp(-pow(length((p - vec2(-0.45, -0.4)) / vec2(0.2, 0.17)), 2.0))
               + 0.8 * exp(-pow(length((p - vec2(-0.05, -0.5)) / vec2(0.13, 0.11)), 2.0));
  return mix(colour, BALL_HIGHLIGHT * 0.95, clamp(glints, 0.0, 1.0));
}

// the red line from its start straight into the ball, widening and turning pink as it goes
vec4 redLineAt(vec2 uv) {
  vec2 toBall = BALL_UV - RED_START;
  float t = dot(uv - RED_START, toBall) / dot(toBall, toBall);
  float across = abs((uv.x - RED_START.x) * toBall.y - (uv.y - RED_START.y) * toBall.x) / length(toBall);
  float halfWidth = 0.5 * mix(RED_WIDTH_START, RED_WIDTH_BALL, max(t, 0.0));
  float coverage = smooth01((halfWidth - across) / 0.002) * step(t, 1.0);
  vec3 colour = mix(RED_COLOUR, RED_COLOUR_BALL, smooth01((t - 0.85) / 0.12));
  return vec4(colour, coverage);
}

// the hot pool hugging the ball: a crescent round its front, where the red line runs in,
// and a pocket behind its right side where the tail begins
vec4 poolAt(vec2 uv) {
  vec2 frame = pathFrame(uv);
  float r = length(frame);
  float angle = degrees(atan(frame.y, frame.x));
  // widest where the red line runs in, tapering away down the ball's left side
  float fromJunction = angle > 0.0 ? 180.0 - angle : 180.0 + angle;
  float width = POOL_WIDTH * (1.0 - smooth01((fromJunction - 10.0) / 80.0));
  float reach = angle > 0.0 ? 15.0 : 90.0;
  float crescent = smooth01((R_UV + width - r) / 0.003) * smooth01((r - R_UV) / 0.002 + 1.0) * step(fromJunction, reach);
  // a sliver down the ball's right side, swelling into a drop at its end
  vec2 span = POCKET_END - POCKET_START;
  float t = clamp(dot(uv - POCKET_START, span) / dot(span, span), 0.0, 1.0);
  float swell = sqrt(t * max(1.0 - pow(t, 4.0), 0.0)) * 1.25;
  float pocket = smooth01((0.5 * POCKET_WIDTH * swell - length(uv - POCKET_START - span * t)) / 0.002);
  return vec4(POOL_COLOUR, max(crescent, pocket));
}

// the molten tail: distance to its path, and how far along the path that nearest point is
vec4 tailAt(vec2 uv, out float rim) {
  float nearest = 1e9;
  float along = 0.0;
  for (int i = 0; i < TAIL_POINTS - 1; i++) {
    vec2 a = TAIL_PATH[i];
    vec2 ab = TAIL_PATH[i + 1] - a;
    float t = clamp(dot(uv - a, ab) / dot(ab, ab), 0.0, 1.0);
    float d = length(uv - a - ab * t);
    if (d < nearest) { nearest = d; along = float(i) + t; }
  }
  float halfWidth = 0.5 * mix(TAIL_WIDTH_START, TAIL_WIDTH_END, along / float(TAIL_POINTS - 1));
  float coverage = smooth01((halfWidth - nearest) / 0.002);
  // a dark rim where the liquid folds down into the channel
  rim = smooth01((halfWidth * 1.8 - nearest) / 0.003);
  vec3 colour = tailColourAt(along) * (0.85 + 0.15 * smooth01((halfWidth * 0.6 - nearest) / 0.002));
  return vec4(colour, coverage);
}

vec3 codedCoverAt(vec2 uv) {
  vec3 colour = liquidAt(uv);
  float rim;
  vec4 hot = tailAt(uv, rim);
  colour *= 1.0 - 0.85 * rim;
  colour = mix(colour, hot.rgb, hot.a);
  vec4 pool = poolAt(uv);
  colour = mix(colour, pool.rgb, pool.a);
  vec4 red = redLineAt(uv);
  colour = mix(colour, red.rgb, red.a);
  vec2 p = (uv - BALL_UV) / R_UV;
  float onBall = smooth01((1.0 - length(p)) * R_UV / 0.002) * smooth01(-underLiquid(p) / 0.03);
  return mix(colour, metalAt(p), onBall);
}
`;
