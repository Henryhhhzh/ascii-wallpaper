const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Pass 1: one invocation per character cell. Works like an image-to-ASCII converter run on
// every frame: read the scene's colour at the cell's centre, pick a character by brightness
// from a long ramp, and keep the colour for it. Reading one point (not an average) is what
// lets the fine stripes break up into contrasty, noisy characters. The scene is the real
// cover around the ball, blended out into the original video's field everywhere else.
// SCENE_SHADER is everything but its main(), which the currents' shaders share.
const SCENE_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uCover;
uniform vec2 uCellSize;
uniform vec2 uScreen;
uniform vec2 uCoverOrigin;
uniform float uCoverSize;
uniform float uTime;
uniform float uCoverTone;
uniform float uKick;
uniform float uPulse;
uniform float uEnergy;
uniform vec2 uRipples[4];
uniform float uRampLength;

out vec4 outCell;

const bool CODED = ${IS_CODED};
const float OUTSIDE_BRIGHTNESS = ${glslFloat(SCENE.outsideBrightness)};
// how far beyond the square (in squares) the scene takes to dim to that brightness
const float OUTSIDE_FADE = 0.3;

// where the ball sits on the cover, as fractions of its width/height (the photo's are fixed)
const vec2 BALL_UV = ${IS_CODED ? glslVec2(SCENE.ball.centre) : "vec2(0.536, 0.650)"};
const float R_UV = ${IS_CODED ? glslFloat(SCENE.ball.size[0]) : "0.114"};

// The motion is the original video's code, unchanged, in its own "art" pixels (where the
// ball is at (733, 730) with radius 90). Each cover point is mapped into that space, the
// code works out how far the lines there are pushed sideways, and the cover is read from
// that far away, so the picture's own lines move exactly the way the old ones did.
const float TAU = 6.28318531;
const float BEAT = 0.48;
const float LOOP = 32.0 * BEAT;
const float SPEED = 5100.0 / LOOP;
const float VX = -343.0;
const float VY = -600.0;
const float K = 110.0;
const vec2 BALL = vec2(733.0, 730.0);
const float R = 90.0;
const float ART_PER_UV = R / R_UV;
// Everything repeats exactly every LOOP seconds (so a recording can loop seamlessly): the
// video's flow moves 5100 art pixels per loop, so every wavelength along the flow divides
// 5100, and every other rhythm fits a whole number of times into the loop.
const float TAIL_PULSE_WAVELENGTH = 127.5;
const float LAP_RATE = TAU * 5.0 / LOOP;
const vec3 PURPLE = vec3(0.36, 0.25, 0.80);
const vec3 LILAC = vec3(0.80, 0.72, 1.00);
const vec3 RED = vec3(0.90, 0.16, 0.13);
// the cover's colours are darker than the field's, so they're lifted to match
const float COVER_GAIN = 1.7;

float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

float wiggle(float n, float flow) {
  float h1 = fract(sin(n * 12.9898) * 43758.5453);
  float h2 = fract(sin(n * 78.233) * 12543.371);
  int pick = int(h2 * 6.0);
  float lam = pick == 0 ? 68.0 : pick == 1 ? 75.0 : pick == 2 ? 85.0 : pick == 3 ? 100.0 : pick == 4 ? 102.0 : 150.0;
  return sin(TAU * flow / lam + TAU * h1) + 0.45 * sin(TAU * flow / (lam * 0.5) + TAU * h2);
}

// Shockwaves, as before: on each audio hit a ring leaves the ball and travels out across the
// field, shoving the lines aside and lighting them up as it passes.
float shockwave(float X, float Y) {
  float dist = length(vec2(X - BALL.x, (Y - BALL.y) * 1.6));
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uRipples[i].x;
    float ring = (dist - R - age * 900.0) / (35.0 + age * 60.0);
    total += uRipples[i].y * exp(-ring * ring) * exp(-age * 2.2);
  }
  return total;
}

// how far (in art pixels) the music shoves the lines sideways here: the ball pushing them out
// of its way on each hit, and the shockwaves travelling out from it. restingShove is how
// strongly the ball's resting shape bends the lines (the cover already has that drawn in).
float shove(float X, float Y, float restingShove) {
  vec2 ahead = normalize(BALL - vec2(VX, VY));
  float along = (X - BALL.x) * ahead.x + (Y - BALL.y) * ahead.y;
  float across = (X - BALL.x) * ahead.y - (Y - BALL.y) * ahead.x;
  float reach = max(along < 0.0 ? length(vec2(along, across)) : length(vec2(across, along * 1.9)), R);
  float clear = across * (1.0 - pow(R / reach, 2.0));
  return (uKick - 1.0 + restingShove) * 1.28 * (clear - across) + shockwave(X, Y) * 22.0 * sign(X - BALL.x);
}

// sideways push (in art pixels) of the lines at this art-space point: the music's shove, the
// stirred-up wake and a slow swell everywhere else
float push(float X, float Y, float t, float restingShove) {
  float k = TAU * t / LOOP;
  float w = (X - VX) / (Y - VY) + 0.035 * pow((Y - 300.0) / 1080.0, 2.0);
  float wb = (BALL.x - VX) / (BALL.y - VY) + 0.035 * pow((BALL.y - 300.0) / 1080.0, 2.0);
  wb = (floor(wb * K) + 0.5) / K;
  vec2 ahead = normalize(BALL - vec2(VX, VY));
  float along = (X - BALL.x) * ahead.x + (Y - BALL.y) * ahead.y;
  float across = (X - BALL.x) * ahead.y - (Y - BALL.y) * ahead.x;
  float p = shove(X, Y, restingShove);

  // behind it the lines are stirred up, each wiggling to its own rhythm, feathered at the edges
  float flow = along - SPEED * t;
  float v = smooth01((along + 30.0) / 160.0) * smooth01((along * 0.45 + R * 0.7 - abs(across) + 120.0) / 320.0);
  float lane = (w - wb) * K - 0.5;
  float i = floor(lane);
  float blend = smooth01(lane - i);
  float marble = wiggle(i, flow) * (1.0 - blend) + wiggle(i + 1.0, flow) * blend;
  p += uKick * 13.0 * v * marble * exp(-max(along - 250.0, 0.0) / 800.0);
  // and the rest of the surface is never perfectly still: a slow swell bending all the lines
  p += (1.0 - v) * (2.0 + 6.0 * smooth01((along * 0.45 + R * 0.7 - abs(across) + 400.0) / 500.0) * smooth01((along + 200.0) / 300.0))
     * sin(X / 170.0 + Y / 240.0 - k * 2.0 + 0.5 * sin(Y / 90.0 - k));
  p += (Y - VY) * 0.0012 * sin(1000.0 / (Y - VY) * 40.0 + X / 300.0 - 2.0 * k);
  return p;
}

// where an art-space point is relative to the ball's motion: x = along (+ = behind it, where
// the tail runs), y = across
vec2 ballFrame(vec2 art) {
  vec2 ahead = normalize(BALL - vec2(VX, VY));
  vec2 d = art - BALL;
  return vec2(dot(d, ahead), d.x * ahead.y - d.y * ahead.x);
}

// how much of the cover's molten tail is here: a band behind the ball along its channel
float tailBand(vec2 frame) {
  return smooth01((frame.x - 60.0) / 60.0) * smooth01((90.0 - abs(frame.y)) / 40.0);
}

// smooth random bumps (value noise), -1 to 1, about one bump per unit
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float bottom = mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x);
  float top = mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x);
  return mix(bottom, top, f.y) * 2.0 - 1.0;
}

${CODED_COVER}

// Whether this spot of the cover is the ball's own metal, rather than the liquid lapped over
// its lower edge. Told apart by colour: the metal is grey and not too dark, the liquid lilac
// or black.
bool isMetal(vec2 uv) {
  if (CODED) return codedIsMetal(uv);
  vec3 here = textureLod(uCover, uv, 0.0).rgb;
  return length(uv - BALL_UV) < R_UV
      && max(here.r, max(here.g, here.b)) - min(here.r, min(here.g, here.b)) < 0.1
      && dot(here, vec3(0.333)) > 0.1;
}

// A slow, irregular drift so the liquid is never moving in one regular wave: two layers of
// bumps, read along a circle through the noise that goes round once per loop, so it repeats
// seamlessly. x = across the stripes, y = along them.
const float DRIFT_SCALE = 220.0;
const float DRIFT_ACROSS = 4.0;
const float DRIFT_ALONG = 3.0;

vec2 drift(vec2 art) {
  float k = TAU * uTime / LOOP;
  vec2 orbit = vec2(cos(k), sin(k)) * 1.5;
  vec2 q = art / DRIFT_SCALE;
  float across = valueNoise(q + orbit) + 0.5 * valueNoise(q * 2.1 - orbit + 7.3);
  float along = valueNoise(q + orbit + 19.1) + 0.5 * valueNoise(q * 2.1 + orbit + 3.7);
  return vec2(across * DRIFT_ACROSS, along * DRIFT_ALONG);
}

vec2 displacement(vec2 uv) {
  vec2 art = BALL + (uv - BALL_UV) * ART_PER_UV;
  vec2 fromBall = art - BALL;
  float dist = length(fromBall);
  // the ball's own metal stays solid; the liquid lapped over its lower edge still moves
  if (isMetal(uv)) return vec2(0.0);

  // the coded cover's liquid flows by itself (flowCycle), so here only the music moves it.
  // The photo's is bent about: stirred up behind the ball, swelling, drifting, and the tail
  // wandering from side to side as it flows away, like the old channel's snake
  vec2 frame = ballFrame(art);
  float p = CODED ? shove(art.x, art.y, 0.0)
                  : push(art.x, art.y, uTime, 0.0) + 26.0 * sin(TAU * (frame.x - SPEED * uTime) / 510.0) * tailBand(frame);
  // the push moves a stripe sideways by p; liquid bulges across its stripes rather than
  // sliding along them, so the same move is made straight across the stripe here
  vec2 alongStripe = normalize(art - vec2(VX, VY));
  vec2 acrossStripe = vec2(-alongStripe.y, alongStripe.x);
  vec2 shift = acrossStripe * (p * acrossStripe.x);
  if (!CODED) {
    vec2 wander = drift(art);
    shift += acrossStripe * wander.x + alongStripe * wander.y;
  }

  // the liquid licking round the ball's lower half: waves rolling around its rim, rising
  // and falling against it, stronger on each hit
  float rimBand = smooth01((dist - 0.75 * R) / (0.1 * R)) * smooth01((1.8 * R - dist) / (0.5 * R))
                * smooth01((fromBall.y + 0.1 * R) / (0.3 * R));
  vec2 out_ = fromBall / max(dist, 1.0);
  float phase = atan(fromBall.y, fromBall.x) * 7.0 - uTime * LAP_RATE + dist / 18.0;
  shift += (out_ * sin(phase) * 9.0 + vec2(-out_.y, out_.x) * cos(phase) * 6.0) * rimBand * uKick;
  return shift / ART_PER_UV;
}

// The cover's printed titles are too small to survive as ASCII, so they're painted over
// with the background just below them, and drawn on top as real text instead.
vec3 withoutTitles(vec2 uv) {
  vec3 c = textureLod(uCover, uv, 0.0).rgb;
  bool titleRow = uv.y > 0.012 && uv.y < 0.045 && (uv.x < 0.26 || uv.x > 0.78);
  bool yellowish = c.r > 0.35 && c.g > 0.25 && c.b < c.g * 0.75;
  return titleRow && yellowish ? textureLod(uCover, uv + vec2(0.0, 0.03), 0.0).rgb : c;
}

vec3 coverAt(vec2 uv) {
  vec2 rest = uv - displacement(uv);
  vec3 c = (CODED ? codedCoverAt(uv, rest) : withoutTitles(rest)) * COVER_GAIN;
  // as before: the red line, pink pool and molten trail flash with each hit (brightness
  // follows the pulse, which rests at 0.75), the ball pumps a little, the liquid more, and
  // shockwaves flare pink-white across the lines as they pass
  float hot = smooth01((c.r - max(c.g, c.b) - 0.4) / 0.3);
  c *= mix(1.0, uPulse / 0.75, hot);
  // bright pulses flow down the tail, away from the ball, at the old flow speed
  vec2 frame = ballFrame(BALL + (uv - BALL_UV) * ART_PER_UV);
  float molten = smooth01((c.r - c.b - 0.5) / 0.4) * tailBand(frame);
  c *= 1.0 + 0.5 * molten * sin(TAU * (frame.x - SPEED * uTime) / TAIL_PULSE_WAVELENGTH);
  bool onBall = isMetal(uv);
  // uCoverTone dims the cover's liquid (not the ball or its red, pink and yellow) to match
  // the dark purple field around it; 1 leaves it as it is
  float keepBright = max(smooth01((c.r - c.b - 0.2) / 0.2), onBall ? 1.0 : 0.0);
  c *= mix(uCoverTone, 1.0, keepBright);
  c *= onBall ? 0.95 + 0.5 * uEnergy : 0.95 + 0.65 * uEnergy;
  vec2 art = BALL + (uv - BALL_UV) * ART_PER_UV;
  float lineHere = smooth01((dot(c, vec3(0.299, 0.587, 0.114)) - 0.25) / 0.3);
  if (!onBall) c += vec3(1.0, 0.7, 0.95) * min(shockwave(art.x, art.y), 1.2) * lineHere * 0.9;
  return c;
}

// The original video's field, as before: glossy purple lines converging up to the left, lit
// from the left and fading into the dark at the top, one red line running down to the ball
// and the molten channel behind it.
// which line of the field a point is on (each whole step of w * K is one line)
float fieldW(float X, float Y) {
  return (X - VX) / (Y - VY) + 0.035 * pow((Y - 300.0) / 1080.0, 2.0) + push(X, Y, uTime, 1.0) / (Y - VY);
}

vec3 fieldAt(float X, float Y) {
  vec2 ahead = normalize(BALL - vec2(VX, VY));
  float along = dot(vec2(X, Y) - BALL, ahead);
  float wb = (BALL.x - VX) / (BALL.y - VY) + 0.035 * pow((BALL.y - 300.0) / 1080.0, 2.0);
  wb = (floor(wb * K) + 0.5) / K;
  float w = fieldW(X, Y);
  float f = fract(w * K);
  float line = smooth01((0.30 - abs(f - 0.5)) / 0.07);

  float near = smooth01((Y - 200.0) / 500.0);
  float light = smooth01((1250.0 - X - 0.45 * Y) / 800.0);
  float dome = smooth01((Y - 250.0 - 0.00045 * pow(X - 250.0, 2.0) + 120.0) / 160.0);
  vec3 col = PURPLE + (LILAC - PURPLE) * (light * near);
  col += (vec3(1.0, 0.85, 1.0) - col) * (0.35 * pow(light, 3.0) * near);
  float q = clamp((f - 0.5) / 0.30, -1.0, 1.0);
  float ridge = sqrt(1.0 - q * q);
  float gloss = exp(-pow((q + 0.35) / 0.18, 2.0));
  col = col * (0.30 + 0.85 * ridge) + vec3(1.0, 0.92, 1.0) * (0.45 * gloss * light * near);
  col *= line * dome;

  float mine = smooth01((0.40 - abs(w - wb) * K) / 0.08) * (along < 0.0 ? 1.0 : 0.0);
  col = col * (1.0 - mine) + RED * (mine * dome * uPulse * 1.3);

  col *= 0.95 + 0.65 * uEnergy;
  col += vec3(1.0, 0.7, 0.95) * min(shockwave(X, Y), 1.2) * line * dome * 0.9;
  return col;
}

// The field's lines are thinner than a character, so (like before) it's averaged over the
// cell rather than read at one point, which would print them as a regular dotted grid.
vec3 fieldAround(vec2 uv) {
  vec2 cellUV = uCellSize / uCoverSize;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 4; j++) {
      vec2 art = BALL + (uv + cellUV * (vec2(float(i), float(j)) + 0.5 - vec2(1.0, 2.0)) / vec2(2.0, 4.0) - BALL_UV) * ART_PER_UV;
      sum += fieldAt(art.x, art.y);
    }
  }
  return sum / 8.0;
}

// The cover's red line, measured from it: it leaves the square at the top-left corner, heading
// up and to the left at a steady angle. Above the square it carries straight on to the top
// of the window.
const vec2 RED_LINE_START = vec2(0.003, 0.0);
const float RED_LINE_SLOPE = 0.825;
const float RED_LINE_HALF_WIDTH = 0.007;
const vec3 RED_LINE_COLOUR = vec3(0.90, 0.24, 0.25);

float redLineAbove(vec2 rest) {
  if (rest.y > 0.035) return 0.0;
  float d = abs(rest.x - RED_LINE_START.x - RED_LINE_SLOPE * rest.y) / length(vec2(1.0, RED_LINE_SLOPE));
  return smooth01((RED_LINE_HALF_WIDTH - d) / 0.003);
}

// The cover's tail, measured from it: it leaves the bottom of the square at x = 0.822,
// heading steeply to the right (slope 1.7), yellow with orange edges, about 0.022 wide.
// Below the square it keeps that heading at first and then eases into the general flow of
// the liquid (slope 0.8), so it curves on naturally.
const float TAIL_EXIT_X = 0.822;
const float TAIL_EXIT_SLOPE = 1.7;
const float TAIL_FLOW_SLOPE = 0.8;
const float TAIL_EASE = 0.06;
const float TAIL_HALF_WIDTH = 0.015;
const vec3 TAIL_YELLOW = vec3(0.93, 0.70, 0.22);
const vec3 TAIL_ORANGE = vec3(0.71, 0.53, 0.17);

// how far across the tail this (resting) point is: 0 at its middle, 1 at its edge
float acrossTailBelow(vec2 rest) {
  float dy = rest.y - 1.0;
  float bend = 1.0 - exp(-max(dy, 0.0) / TAIL_EASE);
  float centre = TAIL_EXIT_X + TAIL_FLOW_SLOPE * dy + (TAIL_EXIT_SLOPE - TAIL_FLOW_SLOPE) * TAIL_EASE * bend;
  float slope = TAIL_FLOW_SLOPE + (TAIL_EXIT_SLOPE - TAIL_FLOW_SLOPE) * (1.0 - bend);
  return abs(rest.x - centre) / sqrt(1.0 + slope * slope) / TAIL_HALF_WIDTH;
}

// Outside the square: the old field in its dark purple, with the tail and the red line
// carrying on over it. Both are drawn where the liquid's motion has carried them (the same
// displacement the cover gets), and flash, pump and flare with the music just like the
// parts inside the cover.
vec3 background(vec2 uv) {
  vec3 colour = fieldAround(uv);
  vec2 rest = uv - displacement(uv);
  vec2 art = BALL + (uv - BALL_UV) * ART_PER_UV;
  vec2 frame = ballFrame(art);
  float pump = 0.95 + 0.65 * uEnergy;
  float flare = min(shockwave(art.x, art.y), 1.2) * 0.9;

  if (rest.y > 0.97) {
    float across = acrossTailBelow(rest);
    vec3 molten = mix(TAIL_YELLOW, TAIL_ORANGE, smooth01((across - 0.45) / 0.4)) * COVER_GAIN;
    molten *= (uPulse / 0.75) * pump * (1.0 + 0.5 * sin(TAU * (frame.x - SPEED * uTime) / TAIL_PULSE_WAVELENGTH));
    colour *= 0.55 + 0.45 * smooth01((across - 1.0) / 0.6);
    colour = mix(colour, molten + vec3(1.0, 0.7, 0.95) * flare, smooth01((1.0 - across) / 0.2));
  }

  float red = redLineAbove(rest);
  vec3 redInk = RED_LINE_COLOUR * COVER_GAIN * (uPulse / 0.75) * pump + vec3(1.0, 0.7, 0.95) * flare;
  return mix(colour, redInk, red);
}

// the liquid, as opposed to the dark sky or the red/pink/yellow parts (the ball is checked
// separately)
bool isLiquid(vec3 colour) {
  float peak = max(colour.r, max(colour.g, colour.b));
  vec3 hue = colour / max(peak, 1e-3);
  return peak / COVER_GAIN > 0.16 && hue.r - hue.b < 0.3;
}

// Shimmer: bands of light flowing along every line of the liquid, away from the ball (the way
// the current runs). Each line gets its own timing so the bands don't move in lockstep;
// they're stronger in the wake behind the ball and gentler in the calm liquid, and brighter
// with the music. They flow at the same speed as the pulses down the coloured tail.
const float SHIMMER_WAVELENGTH = 170.0;
const float SHIMMER_LINE_SPACING = 9.5;

float shimmer(vec2 uv) {
  vec2 frame = ballFrame(BALL + (uv - BALL_UV) * ART_PER_UV);
  float line = floor(frame.y / SHIMMER_LINE_SPACING);
  float timing = fract(sin(line * 45.164) * 24634.6345);
  float wake = smooth01((frame.x + 30.0) / 160.0) * smooth01((frame.x * 0.45 + R * 0.7 - abs(frame.y) + 120.0) / 320.0);
  float strength = (0.22 + 0.25 * wake) * (1.0 + 0.6 * uEnergy);
  return 1.0 + strength * sin(TAU * ((frame.x - SPEED * uTime) / SHIMMER_WAVELENGTH + timing));
}
`;

const CELL_SHADER = SCENE_SHADER + `
void main() {
  vec2 px = gl_FragCoord.xy * uCellSize;
  vec2 fromTop = vec2(px.x, uScreen.y - px.y);
  vec2 uv = (fromTop - uCoverOrigin) / uCoverSize;

  // the whole cover square shows, its edges softened just slightly into the field
  float inCover = smooth01(min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) / 0.03);
  float outside = max(max(-uv.x, uv.x - 1.0), max(-uv.y, uv.y - 1.0));
  vec3 colour = CODED ? coverAt(uv) * mix(1.0, OUTSIDE_BRIGHTNESS, smooth01(outside / OUTSIDE_FADE))
              : inCover > 0.99 ? coverAt(uv) : mix(background(uv), coverAt(uv), inCover);

  // characters are picked from the brightness without the music's pump, so the music makes
  // them glow brighter (as before) rather than turning them all into dense '$'
  float pump = 0.95 + 0.65 * uEnergy;
  float lum = clamp((dot(colour, vec3(0.299, 0.587, 0.114)) / (COVER_GAIN * pump) - 0.1) * 1.6, 0.0, 1.0);
  float glyph = min(floor(lum * uRampLength), uRampLength - 1.0);

  // the liquid's characters stay as they are, while light flows across their colour
  if (isLiquid(colour / pump) && !(inCover > 0.5 && isMetal(uv))) colour *= shimmer(uv);

  // when the music pushes a colour past full brightness, scale it back as a whole so it keeps
  // its hue instead of clipping to white
  float peak = max(colour.r, max(colour.g, colour.b));
  outCell = vec4(colour / max(peak, 1.0), glyph / 255.0);
}
`;

// Pass 2: per screen pixel. Stamps each cell's character from the font atlas in its colour.
const DRAW_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uCells;
uniform sampler2D uAtlas;
uniform vec2 uCellSize;
uniform vec2 uCells2;
uniform float uGlyphCount;
uniform float uBloom;

out vec4 outColor;

void main() {
  vec2 p = gl_FragCoord.xy / uCellSize;
  vec4 cell = texelFetch(uCells, ivec2(p), 0);
  float glyph = floor(cell.a * 255.0 + 0.5);
  vec2 local = fract(p);
  float ink = texture(uAtlas, vec2((glyph + local.x) / uGlyphCount, local.y)).a;
  // soft glow from a blurred (mipmapped) copy of the cells, pumped by the music as before.
  // Each cell's alpha is its place on the brightness ramp, so it says how much ink it has:
  // sparse and empty cells barely glow, just like the dark gaps between the old lines.
  vec4 blurred = textureLod(uCells, p / uCells2, 1.2);
  vec3 glow = blurred.rgb * blurred.a * 255.0 / (uGlyphCount - 1.0);
  outColor = vec4(cell.rgb * ink + glow * uBloom, 1.0);
}
`;
