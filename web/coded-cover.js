// The coded cover: GLSL that draws the album cover from the settings in config.js, instead
// of reading the photo. It's spliced into the cell shader (shaders.js), which then moves and
// lights it exactly as it does the photo. Every number in here was measured from the cover.
const IS_CODED = SCENE.cover === "coded";
// the swirls traced from your copy of the cover, if you've made them (tools/trace-cover.sh)
const HAS_TRACED_SWIRLS = IS_CODED && SCENE.marbling.traced && typeof TRACED_SWIRLS !== "undefined";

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

// signed distance to a closed outline (negative inside), counting edge crossings for the sign
function glslPolygon(name, points) {
  const n = points.length;
  return `float ${name}(vec2 p) {
  const vec2 v[${n}] = vec2[](${points.map(glslVec2).join(", ")});
  float d = dot(p - v[0], p - v[0]);
  float inside = 1.0;
  for (int i = 0; i < ${n}; i++) {
    vec2 a = v[i];
    vec2 b = v[(i + 1) % ${n}];
    vec2 e = b - a;
    vec2 w = p - a;
    vec2 nearest = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(nearest, nearest));
    if ((a.y <= p.y) != (b.y <= p.y) && p.x < a.x + (p.y - a.y) * e.x / e.y) inside = -inside;
  }
  return inside * sqrt(d);
}`;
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
const float STRIPE_SHADING = ${glslFloat(stripes.shading)};
const float STRIPE_GLOSS = ${glslFloat(stripes.gloss)};
const bool STRAIGHT = ${SCENE.stripes.straight};
const bool TRACED = ${HAS_TRACED_SWIRLS};
const vec2 TRACED_VANISHING_POINT = ${HAS_TRACED_SWIRLS ? glslVec2(TRACED_SWIRLS.vanishingPoint) : "vec2(0.0)"};
const float TRACED_DENSITY = ${HAS_TRACED_SWIRLS ? glslFloat(TRACED_SWIRLS.density) : "1.0"};
const vec4 STEADY_AREA = ${HAS_TRACED_SWIRLS ? `vec4(${TRACED_SWIRLS.steady.area.map(glslFloat).join(", ")})` : "vec4(0.0, 0.0, 1.0, 1.0)"};
const float FINE_SOFTNESS = ${glslFloat(marbling.fineSoftness)};
const float SKY_GRAIN = ${glslFloat(SCENE.skyGrain)};
const float TOP_FADE = ${glslFloat(SCENE.topFade)};

const vec2 BALL_SIZE = ${glslVec2(ball.size)};
const int WATERLINE_POINTS = ${ball.waterline.length};
const vec2 WATERLINE[${ball.waterline.length}] = vec2[](${ball.waterline.map(glslVec2).join(", ")});
const vec3 BALL_TINT = ${glslVec3(ball.tint)};
const float BALL_BRIGHTNESS = ${glslFloat(ball.brightness)};
const float BALL_SHINE = ${glslFloat(ball.shine)};
const vec3 POOL_COLOUR = ${glslVec3(SCENE.pool.colour)};

const vec2 RED_START = ${glslVec2(redLine.start)};
const float RED_WIDTH_START = ${glslFloat(redLine.widthAtStart)};
const vec2 RED_END = ${glslVec2(redLine.end)};
const float RED_WIDTH_END = ${glslFloat(redLine.widthAtEnd)};
const vec3 RED_COLOUR = ${glslVec3(redLine.colour)};
const vec3 RED_COLOUR_END = ${glslVec3(redLine.colourAtEnd)};

const int TAIL_POINTS = ${tail.path.length};
const vec3 TAIL_PATH[${tail.path.length}] = vec3[](${tail.path.map(glslVec3).join(", ")});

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

// the gentle swell of the calm liquid, in stripes
float calmWaves(vec2 uv) {
  return CALM_WAVES * valueNoise(pathFrame(uv) / (MARBLE_SIZE * 3.0) + MARBLE_SEED * 2.0);
}

// how far (in stripes) the stripes are thrown sideways here: folded swirls in the wake and a
// gentle swell everywhere else
float marbleAt(vec2 uv) {
  vec2 q = pathFrame(uv) / (MARBLE_SIZE * vec2(1.0, 1.6)) + MARBLE_SEED;
  vec2 warp = vec2(fbm(q * 0.6), fbm(q * 0.6 + vec2(5.2, 1.3)));
  float swirl = fbm(q + 0.9 * warp);
  float wake = wakeAt(uv);
  return MARBLE_STRENGTH * wake * swirl + calmWaves(uv) * (1.0 - wake);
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

// Where a point sits across its stripe: how far from the stripe's middle (0 = the middle,
// 1 = its edge, more = out in the gap), which way the middle is, and the stripe's brightness.
struct Stripe {
  float fromMiddle;
  vec2 side;
  float brightness;
};

// The stripe at a stripe number ("phase": a stripe's middle is at .5, the gap at .0), where
// "across" is the way the numbers grow. Like the painted cover's, the stripes aren't perfect:
// each has its own thickness and brightness. Perfectly regular stripes would print as rows of
// the same letter.
Stripe stripeAt(float phase, vec2 across) {
  float stripe = floor(phase);
  float thickness = STRIPE_THICKNESS * (1.0 + STRIPE_VARIETY * (hash21(vec2(stripe, 3.1)) - 0.5));
  float offset = fract(phase) - 0.5;
  return Stripe(abs(offset) / (0.5 * thickness), across * sign(offset),
                1.0 + STRIPE_VARIETY * (hash21(vec2(stripe, 7.7)) - 0.5));
}

// The stripes traced from the cover (tools/trace-cover.sh), numbered across it: the plain
// formula's numbers (stripes running to the vanishing point) shifted by two measurements. The
// steady shift is the large-scale shape (the stripes parting round the ball and bunching up),
// carried on smoothly over the whole screen; the ripples come with how fine the cover's
// stripes are there.
uniform sampler2D uTracedSteady;
uniform sampler2D uTracedRipples;
// beyond the square, the cover's ripples (mirrored) fade over this distance into made-up ones
const float RIPPLE_FADE = 0.15;

// Where the liquid's stripes rest, before the currents push them about: which stripe a point
// is on (its "phase": a stripe's middle is at .5, the gap at .0), and how fine the cover's
// stripes are there. Traced from the cover if you have, and drawn at the density set in
// config.js: at half the cover's, every second stripe number is a stripe, so the swirls keep
// their shape with stripes twice as wide. Otherwise from the formula, each wavering a little.
// Or, with stripes.straight, just straight stripes running to the vanishing point.
vec2 restStripes(vec2 uv) {
  if (STRAIGHT) {
    float w = (uv.x - VANISHING_POINT.x) / (uv.y - VANISHING_POINT.y);
    return vec2(w * STRIPE_DENSITY + STRIPE_OFFSET, 0.0);
  }
  if (TRACED) {
    vec2 cover = texture(uTracedRipples, uv).rg;
    float beyond = smooth01(length(uv - clamp(uv, 0.0, 1.0)) / RIPPLE_FADE);
    float ripples = mix(cover.x, calmWaves(uv) + STRIPE_WAVER * valueNoise(uv * 110.0), beyond);
    float steady = texture(uTracedSteady, (uv - STEADY_AREA.xy) / (STEADY_AREA.zw - STEADY_AREA.xy)).r;
    float w = (uv.x - TRACED_VANISHING_POINT.x) / (uv.y - TRACED_VANISHING_POINT.y);
    float stripes = w * TRACED_DENSITY + steady + ripples;
    return vec2(stripes * STRIPE_DENSITY / TRACED_DENSITY + STRIPE_OFFSET, cover.y * (1.0 - beyond));
  }
  vec2 q = partedAroundBall(uv);
  float w = (q.x - VANISHING_POINT.x) / (q.y - VANISHING_POINT.y);
  return vec2(w * STRIPE_DENSITY + STRIPE_OFFSET + marbleAt(uv) + STRIPE_WAVER * valueNoise(uv * 110.0), 0.0);
}

// How far the currents (currents.js) have carried the liquid here from its resting place, in
// squares, over the area they cover. While the lock-screen recording loops, it fades from one
// run of them to another.
uniform sampler2D uCurrents;
uniform sampler2D uCurrentsNext;
uniform float uCurrentsFade;
uniform vec4 uCurrentsArea;

vec2 inBall(vec2 uv) { return (uv - BALL_UV) / BALL_SIZE; }

// 0 at the ball, where the liquid clings to it, rising to 1 a ball's radius away
float freeOfBall(vec2 uv) { return smooth01(length(inBall(uv)) - 1.0); }

// With straight stripes the currents make the bend round the ball, so it's kept right up to
// the ball. The liquid draped over the ball carries on the bend of the liquid just round it,
// easing off over its outer edge (from BALL_RIM to FILM_STILL ball radii) to lie still across
// the ball. Otherwise the resting picture already bends round the ball, and the currents are
// eased off towards it.
const float BALL_RIM = 1.1;
const float FILM_STILL = 0.8;

vec2 currentsAt(vec2 uv) {
  vec2 at = (uv - uCurrentsArea.xy) / (uCurrentsArea.zw - uCurrentsArea.xy);
  return mix(texture(uCurrents, at).xy, texture(uCurrentsNext, at).xy, uCurrentsFade);
}

vec2 carriedAt(vec2 uv) {
  if (!STRAIGHT) return freeOfBall(uv) * currentsAt(uv);
  vec2 p = inBall(uv);
  float r = length(p);
  if (r >= BALL_RIM) return currentsAt(uv);
  return smooth01((r - FILM_STILL) / (BALL_RIM - FILM_STILL)) * currentsAt(BALL_UV + BALL_SIZE * BALL_RIM * p / max(r, 1e-3));
}

// which stripe the liquid here is on now, and how fine the cover's stripes are there
vec2 liquidStripes(vec2 uv) {
  return restStripes(uv - carriedAt(uv));
}

Stripe liquidStripe(vec2 uv, out float fineness) {
  vec2 here = liquidStripes(uv);
  vec2 across = vec2(liquidStripes(uv + vec2(1e-3, 0.0)).x, liquidStripes(uv + vec2(0.0, 1e-3)).x) - here.x;
  fineness = here.y;
  return stripeAt(here.x, normalize(across));
}

// Each stripe is lit like a glossy tube, from the upper left: brighter and shiny on the side
// facing the light, darker on the far side. Returns how lit this point is and its shade.
vec2 tubeLight(Stripe stripe) {
  float lit = smooth01((1.0 - stripe.fromMiddle) / 0.25);
  float t = min(stripe.fromMiddle, 1.0);
  vec3 normal = vec3(stripe.side * t, sqrt(1.0 - t * t));
  vec3 light = normalize(vec3(-0.45, -0.7, 0.6));
  float diffuse = max(dot(normal, light), 0.0) / light.z;
  float gloss = pow(max(dot(normal, normalize(light + vec3(0.0, 0.0, 1.0))), 0.0), 30.0);
  float shade = mix(1.0, 0.4 + 0.6 * diffuse, STRIPE_SHADING) * stripe.brightness + STRIPE_GLOSS * gloss;
  return vec2(lit, shade);
}

// Where on the light gradient (config.js "light") a point is. Inside the square it's measured
// from the cover, a smooth fit of its lighting (terms u^i v^j for i + j <= 3, in that order):
// brightest at the bottom left, curving off into the dark sky at the top right. Beyond the
// square it carries on the way it's heading at the square's edge.
const float LIGHTING[10] = float[](-0.2673, 2.0963, -0.6385, -0.3139, 0.4790, -3.2598, 0.6038, -0.4665, 2.5366, -0.2111);

float coverLighting(vec2 inside) {
  float where = 0.0;
  int term = 0;
  float ui = 1.0;
  for (int i = 0; i <= 3; i++) {
    float vj = 1.0;
    for (int j = 0; j <= 3 - i; j++) {
      where += LIGHTING[term] * ui * vj;
      vj *= inside.y;
      term++;
    }
    ui *= inside.x;
  }
  return where;
}

float lightingAt(vec2 uv) {
  vec2 inside = clamp(uv, 0.0, 1.0);
  vec2 e = vec2(0.01, 0.0);
  vec2 slope = vec2(coverLighting(inside + e.xy) - coverLighting(inside - e.xy),
                    coverLighting(inside + e.yx) - coverLighting(inside - e.yx)) / 0.02;
  return coverLighting(inside) + dot(slope, uv - inside);
}

vec3 liquidAt(vec2 uv) {
  float fineness = 0.0;
  vec2 stripe = tubeLight(liquidStripe(uv, fineness));
  // where the cover's stripes are finer than a character, they're drawn as the soft mid-tone
  // they look like
  stripe = mix(stripe, vec2(STRIPE_THICKNESS, 1.0), FINE_SOFTNESS * fineness);
  float diagonal = lightingAt(uv);
  vec3 light = lightAt(diagonal) * smooth01((uv.y + TOP_FADE) / TOP_FADE);
  // the stripes break up into a haze of purple speckle as they fade into the sky
  float skyward = SKY_GRAIN * (1.0 - smooth01((diagonal + 0.09) / 0.24));
  float speck = hash21(floor(uv * 948.0));
  vec3 haze = light * vec3(0.95, 0.75, 1.15) * speck * 0.9;
  vec3 gap = mix(GAP_COLOUR, haze, skyward);
  vec3 colour = mix(gap, light * stripe.y, stripe.x);
  return colour * mix(1.0, 2.0 * speck * speck, skyward);
}

// The liquid draped over the ball is never still. Now and then it splashes up the ball in a
// rounded tongue, which then slowly runs back down; each of these drips comes once or twice a
// loop, so the lock-screen video still repeats. x and the result are in ball radii.
const int DRIPS = 4;
const float DRIP_HEIGHT = 0.35;

float dripsAt(float x) {
  float lift = 0.0;
  for (int i = 0; i < DRIPS; i++) {
    vec2 seed = vec2(float(i), 4.2);
    float centre = -0.85 + 1.75 * (float(i) + 0.2 + 0.6 * hash21(seed)) / float(DRIPS);
    float halfWidth = 0.12 + 0.1 * hash21(seed + 1.0);
    float cycles = 1.0 + floor(2.0 * hash21(seed + 2.0));
    float phase = fract(cycles * uTime / LOOP + hash21(seed + 3.0));
    // up quickly, then down slowly
    float height = smooth01(phase / 0.15) * smooth01((1.0 - phase) / 0.85);
    float u = (x - centre) / halfWidth;
    float tongue = pow(max(1.0 - u * u, 0.0), 0.6) + 0.25 * exp(-0.25 * u * u);
    lift = max(lift, DRIP_HEIGHT * (0.6 + 0.4 * hash21(seed + 4.0)) * height * tongue);
  }
  // and its edge sloshes gently back and forth
  return lift + 0.04 * sin(TAU * (1.2 * x - 2.0 * uTime / LOOP));
}

// How far below the liquid's lapped edge this point of the ball is (negative = above it),
// p in ball radii. The edge runs through the waterline's points, with the drips running up
// and down it.
float underLiquid(vec2 p) {
  float edge = WATERLINE[0].y;
  for (int i = 1; i < WATERLINE_POINTS; i++) {
    vec2 a = WATERLINE[i - 1];
    vec2 b = WATERLINE[i];
    if (p.x >= a.x) edge = mix(a.y, b.y, clamp((p.x - a.x) / (b.x - a.x), 0.0, 1.0));
  }
  return p.y - (edge - dripsAt(p.x));
}

// Ripples running down the liquid draped over the ball, from its edge: how far the liquid at
// this point of the ball is shifted (in squares). They fade out towards the ball's outline,
// where the film meets the rest of the liquid.
const float FILM_RIPPLE_LENGTH = 0.22;
const float FILM_RIPPLES_PER_LOOP = 12.0;
const float FILM_RIPPLE_SIZE = 0.07;

vec2 filmFlowAt(vec2 uv) {
  vec2 p = inBall(uv);
  float onFilm = smooth01((1.0 - length(p)) / 0.25);
  float wave = sin(TAU * (underLiquid(p) / FILM_RIPPLE_LENGTH - FILM_RIPPLES_PER_LOOP * uTime / LOOP)
                   + 4.0 * valueNoise(vec2(2.5 * p.x, 0.5)));
  return vec2(0.3, 1.0) * FILM_RIPPLE_SIZE * R_UV * wave * onFilm;
}

bool codedIsMetal(vec2 uv) {
  vec2 p = inBall(uv);
  return dot(p, p) < 1.0 && underLiquid(p) < 0.0;
}

// The ball's shading, measured from the cover: a smooth polynomial across the ball (in ball
// radii, terms x^i y^j for i + j <= 6, in that order) plus its window-shaped highlights.
const float SHADING[28] = float[](
  0.4454, 0.0961, -0.8679, -2.1626, 4.4177, 9.3578, 3.8898, 0.2868, 0.2361, 0.2386, -5.2956,
  -19.9728, -14.9510, 0.0721, -3.3957, 2.7971, 24.0551, 17.2399, -0.6774, 1.1535, -8.5840,
  -14.2945, -2.1766, 5.1569, 8.2041, -0.1017, -3.3045, 2.4961);
const vec4 HIGHLIGHTS[3] = vec4[](
  vec4(-0.40, -0.43, 0.26, 0.30), vec4(0.07, -0.62, 0.13, 0.13), vec4(-0.47, -0.62, 0.12, 0.10));
const float HIGHLIGHT_STRENGTH[3] = float[](0.5455, 0.4464, -0.0759);

vec3 metalAt(vec2 p) {
  p *= min(1.0, 0.97 / length(p));
  float shade = 0.0;
  int term = 0;
  float xi = 1.0;
  for (int i = 0; i <= 6; i++) {
    float yj = 1.0;
    for (int j = 0; j <= 6 - i; j++) {
      shade += SHADING[term] * xi * yj;
      yj *= p.y;
      term++;
    }
    xi *= p.x;
  }
  for (int k = 0; k < 3; k++) {
    vec4 h = HIGHLIGHTS[k];
    shade += BALL_SHINE * HIGHLIGHT_STRENGTH[k] * exp(-dot((p - h.xy) / h.zw, (p - h.xy) / h.zw));
  }
  return BALL_TINT * BALL_BRIGHTNESS * clamp(shade, 0.03, 1.0);
}

// the red line, straight from its start into the pool, widening and turning pink as it goes
// (and carrying straight on out of the top of the square). Faint ripples of colour drift down
// it into the pool, so it seems to flow without moving: two trains of them at different speeds,
// overlapping irregularly, each passing a point a whole number of times a loop. RED_FLOW is
// how strongly they tint it towards the pool's pink.
const float RED_FLOW = 0.3;

vec4 redLineAt(vec2 uv) {
  vec2 span = RED_END - RED_START;
  float t = dot(uv - RED_START, span) / dot(span, span);
  float across = abs((uv.x - RED_START.x) * span.y - (uv.y - RED_START.y) * span.x) / length(span);
  float halfWidth = 0.5 * mix(RED_WIDTH_START, RED_WIDTH_END, max(t, 0.0));
  float coverage = smooth01((halfWidth - across) / 0.002) * smooth01((1.0 - t) * length(span) / 0.004);
  float flow = 0.5 * sin(TAU * (7.0 * t - 13.0 * uTime / LOOP))
             + 0.5 * sin(TAU * (11.3 * t - 19.0 * uTime / LOOP) + 1.7);
  vec3 colour = mix(RED_COLOUR, RED_COLOUR_END, smooth01((t - 0.85) / 0.15));
  colour = mix(colour, RED_COLOUR_END, RED_FLOW * (0.5 + 0.5 * flow)) * (0.92 + 0.08 * flow);
  return vec4(colour, coverage);
}

${SCENE.pool.shapes.map((shape, i) => glslPolygon(`poolShape${i}`, shape)).join("\n")}

// the hot pink pool hugging the ball
vec4 poolAt(vec2 uv) {
  float inside = 0.0;
${SCENE.pool.shapes.map((_, i) => `  inside = max(inside, smooth01(-poolShape${i}(uv) / 0.002 + 0.5));`).join("\n")}
  return vec4(POOL_COLOUR, inside);
}

// the molten tail: distance to its path, and how far along the path that nearest point is
vec4 tailAt(vec2 uv, out float rim) {
  float nearest = 1e9;
  float along = 0.0;
  float halfWidth = 0.0;
  for (int i = 0; i < TAIL_POINTS - 1; i++) {
    vec3 a = TAIL_PATH[i];
    vec3 b = TAIL_PATH[i + 1];
    vec2 ab = b.xy - a.xy;
    float t = clamp(dot(uv - a.xy, ab) / dot(ab, ab), 0.0, 1.0);
    float width = 0.5 * mix(a.z, b.z, t);
    // measured against the edge, so a wide stretch wins over a narrow one next to it
    float d = length(uv - a.xy - ab * t) - width;
    if (d < nearest) { nearest = d; along = float(i) + t; halfWidth = width; }
  }
  float coverage = smooth01(-nearest / 0.002 + 0.5);
  // a dark rim where the liquid folds down into the channel
  rim = smooth01((0.8 * halfWidth - nearest) / 0.003);
  vec3 colour = tailColourAt(along) * (0.85 + 0.15 * smooth01((-nearest - 0.4 * halfWidth) / 0.002));
  return vec4(colour, coverage);
}

// uv: where this point is; rest: where the music's shoves have moved the liquid here from.
// The red line and the pool stay put.
vec3 codedCoverAt(vec2 uv, vec2 rest) {
  vec3 colour = liquidAt(rest - filmFlowAt(rest));
  float rim;
  // the tail floats in the liquid, so the currents carry it about too, but it stays attached
  // to the ball
  vec4 hot = tailAt(rest - freeOfBall(rest) * carriedAt(rest), rim);
  colour *= 1.0 - 0.85 * rim;
  colour = mix(colour, hot.rgb, hot.a);
  vec4 red = redLineAt(uv);
  colour = mix(colour, red.rgb, red.a);
  vec4 pool = poolAt(uv);
  colour = mix(colour, pool.rgb, pool.a);
  vec2 p = inBall(rest);
  float onBall = smooth01((1.0 - length(p)) * R_UV / 0.002) * smooth01(-underLiquid(p) / 0.03);
  return mix(colour, metalAt(p), onBall);
}
`;
