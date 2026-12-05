const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// The scene, shared by the two passes below: the real cover in the middle, animated by the
// original video's motion, blended out into the original video's field everywhere else.
const SCENE_UNIFORMS = `#version 300 es
precision highp float;

uniform sampler2D uCover;
uniform vec2 uCellSize;
uniform vec2 uScreen;
uniform vec2 uCoverOrigin;
uniform float uCoverSize;
uniform float uTime;
uniform float uKick;
uniform float uPulse;
uniform float uEnergy;
uniform vec2 uRipples[4];

`;

const SCENE = `
// where the ball sits on the cover, as fractions of its width/height
const vec2 BALL_UV = vec2(0.536, 0.650);
const float R_UV = 0.114;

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

// sideways push (in art pixels) of the lines at this art-space point. restingShove is how
// strongly the ball's resting shape bends the lines (the cover already has that drawn in).
float push(float X, float Y, float t, float restingShove) {
  float k = TAU * t / LOOP;
  float w = (X - VX) / (Y - VY) + 0.035 * pow((Y - 300.0) / 1080.0, 2.0);
  float wb = (BALL.x - VX) / (BALL.y - VY) + 0.035 * pow((BALL.y - 300.0) / 1080.0, 2.0);
  wb = (floor(wb * K) + 0.5) / K;
  vec2 ahead = normalize(BALL - vec2(VX, VY));
  float along = (X - BALL.x) * ahead.x + (Y - BALL.y) * ahead.y;
  float across = (X - BALL.x) * ahead.y - (Y - BALL.y) * ahead.x;
  float r = length(vec2(along, across));

  // the ball shoves the lines out of its way (the cover already shows the resting shape,
  // so only the extra shove from each hit is added)
  float reach = max(along < 0.0 ? r : length(vec2(across, along * 1.9)), R);
  float clear = across * (1.0 - pow(R / reach, 2.0));
  float p = (uKick - 1.0 + restingShove) * 1.28 * (clear - across);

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
  p += shockwave(X, Y) * 22.0 * sign(X - BALL.x);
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

// Whether this spot of the cover is the ball's own metal, rather than the liquid lapped over
// its lower edge. Told apart by colour: the metal is grey and not too dark, the liquid lilac
// or black.
bool isMetal(vec2 uv) {
  vec3 here = textureLod(uCover, uv, 0.0).rgb;
  return length(uv - BALL_UV) < R_UV
      && max(here.r, max(here.g, here.b)) - min(here.r, min(here.g, here.b)) < 0.1
      && dot(here, vec3(0.333)) > 0.1;
}

vec2 displacement(vec2 uv) {
  vec2 art = BALL + (uv - BALL_UV) * ART_PER_UV;
  vec2 fromBall = art - BALL;
  float dist = length(fromBall);
  // the ball's own metal stays solid; the liquid lapped over its lower edge still moves
  if (isMetal(uv)) return vec2(0.0);

  float p = push(art.x, art.y, uTime, 0.0);
  // the tail wanders from side to side as it flows away, like the old channel's snake
  vec2 frame = ballFrame(art);
  p += 26.0 * sin(TAU * (frame.x - SPEED * uTime) / 510.0) * tailBand(frame);
  vec2 shift = vec2(p, 0.0);

  // the liquid licking round the ball's lower half: waves rolling around its rim, rising
  // and falling against it, stronger on each hit
  float rimBand = smooth01((dist - 0.75 * R) / (0.1 * R)) * smooth01((1.8 * R - dist) / (0.5 * R))
                * smooth01((fromBall.y + 0.1 * R) / (0.3 * R));
  vec2 out_ = fromBall / max(dist, 1.0);
  float phase = atan(fromBall.y, fromBall.x) * 7.0 - uTime * 2.2 + dist / 18.0;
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
  vec3 c = withoutTitles(uv - displacement(uv)) * COVER_GAIN;
  // as before: the red line, pink pool and molten trail flash with each hit (brightness
  // follows the pulse, which rests at 0.75), the ball pumps a little, the liquid more, and
  // shockwaves flare pink-white across the lines as they pass
  float hot = smooth01((c.r - max(c.g, c.b) - 0.4) / 0.3);
  c *= mix(1.0, uPulse / 0.75, hot);
  // bright pulses flow down the tail, away from the ball, at the old flow speed
  vec2 frame = ballFrame(BALL + (uv - BALL_UV) * ART_PER_UV);
  float molten = smooth01((c.r - c.b - 0.5) / 0.4) * tailBand(frame);
  c *= 1.0 + 0.5 * molten * sin(TAU * (frame.x - SPEED * uTime) / 120.0);
  bool onBall = isMetal(uv);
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
    molten *= (uPulse / 0.75) * pump * (1.0 + 0.5 * sin(TAU * (frame.x - SPEED * uTime) / 120.0));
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

// The liquid's hot parts (red line, pink pool, molten tail) and the dark sky aren't liquid lines
bool isHot(vec3 colour) {
  float peak = max(colour.r, max(colour.g, colour.b));
  vec3 hue = colour / max(peak, 1e-3);
  return peak / COVER_GAIN > 0.16 && hue.r - hue.b > 0.3;
}

// the cover's colour at a point, blurred enough that its fine stripes don't show: its tint
// and lighting, as the colour for the liquid's lines
vec3 coverTint(vec2 uv) {
  return textureLod(uCover, uv - displacement(uv), 3.0).rgb * COVER_GAIN;
}
`;

// Pass 1: the liquid's lines as dots, exactly like the first video: every character is a
// 2x4 grid of dots, and a dot is on wherever it lands on one of the video's lines (which
// carry all of its motion). Inside the cover the lines take the cover's colours; outside,
// the field's. Each dot also stores which way its line runs, so it can be drawn as streaks.
const DOT_SHADER = SCENE_UNIFORMS + `
uniform vec2 uDotPitch;

out vec4 outDot;
` + SCENE + `
// Which line a point is on (each whole step is one line). Outside the cover these are the
// video's own lines, converging on its vanishing point. Inside, they're evenly spaced and
// parallel like the cover's stripes, running the same way, and moved by all the same motion.
const float COVER_LINE_SPACING = 9.5;

float lineNumber(vec2 art, bool inCover) {
  if (!inCover) return fieldW(art.x, art.y) * K;
  vec2 ahead = normalize(BALL - vec2(VX, VY));
  vec2 across = vec2(ahead.y, -ahead.x);
  return dot(vec2(art.x + push(art.x, art.y, uTime, 1.0), art.y), across) / COVER_LINE_SPACING;
}

void main() {
  vec2 px = gl_FragCoord.xy * uDotPitch;
  vec2 uv = (vec2(px.x, uScreen.y - px.y) - uCoverOrigin) / uCoverSize;
  vec2 art = BALL + (uv - BALL_UV) * ART_PER_UV;
  float inCover = smooth01(min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) / 0.03);
  bool coverLines = inCover > 0.5;

  float n = lineNumber(art, coverLines);
  float f = fract(n);
  float line = smooth01((0.30 - abs(f - 0.5)) / 0.07);
  if (line <= 0.45) {
    outDot = vec4(0.0);
    return;
  }

  // which way the line runs here (as an angle from upright), from how w changes nearby
  vec2 change = vec2(lineNumber(art + vec2(1.0, 0.0), coverLines) - n, lineNumber(art + vec2(0.0, 1.0), coverLines) - n);
  float lean = atan(-change.y, change.x);
  // where the lines crowd closer than about three dots apart the dots can't draw them cleanly
  // (they'd make ring-shaped interference patterns), so they fade out there
  float artPerDot = uDotPitch.x * ART_PER_UV / uCoverSize;
  float dotsApart = 1.0 / (length(change) * artPerDot);
  float clean = smooth01((dotsApart - 2.4) / 1.0);
  lean = lean > 1.5708 ? lean - 3.14159 : (lean < -1.5708 ? lean + 3.14159 : lean);

  vec3 colour = fieldAt(art.x, art.y) / max(line, 0.4);
  if (coverLines) {
    // each line a raised glossy ridge, like the video's, in the cover's colour
    vec3 tint = coverTint(uv) * 1.8;
    float q = clamp((f - 0.5) / 0.30, -1.0, 1.0);
    float ridge = sqrt(1.0 - q * q);
    float gloss = exp(-pow((q + 0.35) / 0.18, 2.0));
    vec3 coverLine = tint * (0.35 + 0.85 * ridge) + vec3(1.0, 0.92, 1.0) * 0.3 * gloss * max(tint.b, tint.r);
    coverLine *= 0.95 + 0.65 * uEnergy;
    coverLine += vec3(1.0, 0.7, 0.95) * min(shockwave(art.x, art.y), 1.2) * 0.9;
    colour = coverLine;
  }

  // as in the video: a faint shimmer sliding off behind the ball along the lines
  vec2 frame = ballFrame(art);
  float phase = fract(sin(floor(n) * 45.164) * 24634.6345);
  colour *= 1.0 + 0.22 * sin(TAU * (frame.x - SPEED * uTime) / 85.0 + TAU * phase) * smooth01(frame.x / 100.0);

  colour *= clean;
  float peak = max(colour.r, max(colour.g, colour.b));
  outDot = vec4(colour / max(peak, 1.0), 0.9 + 0.1 * (lean / 3.14159 + 0.5));
}
`;

// Pass 2: one invocation per character cell. The ball, the red line, pink pool, molten tail
// and the dark sky work like an image-to-ASCII converter: read the colour at the cell's
// centre, pick a character by brightness from a long ramp, keep the colour. Cells of liquid
// are marked to be drawn from the dots instead.
const CELL_SHADER = SCENE_UNIFORMS + `
uniform float uRampLength;
uniform float uDotsGlyph;

out vec4 outCell;
` + SCENE + `
void main() {
  vec2 px = gl_FragCoord.xy * uCellSize;
  vec2 fromTop = vec2(px.x, uScreen.y - px.y);
  vec2 uv = (fromTop - uCoverOrigin) / uCoverSize;

  // the whole cover square shows, its edges softened just slightly into the field
  float inCover = smooth01(min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) / 0.03);
  vec3 colour = inCover > 0.99 ? coverAt(uv) : mix(background(uv), coverAt(uv), inCover);
  float pump = 0.95 + 0.65 * uEnergy;
  float peak = max(colour.r, max(colour.g, colour.b));

  // liquid (judged on the blurred cover, so its dark stripes don't count as sky) becomes dots
  vec3 judged = inCover > 0.5 ? coverTint(uv) : colour / pump;
  if (isLiquid(judged) && !isHot(colour / pump) && !(inCover > 0.5 && isMetal(uv))) {
    // stored dimmed: only the glow reads this colour, and dots cover about half the cell
    outCell = vec4(colour / max(peak, 1.0) * 0.45, uDotsGlyph / 255.0);
    return;
  }

  // characters are picked from the brightness without the music's pump, so the music makes
  // them glow brighter (as before) rather than turning them all into dense '$'
  float lum = clamp((dot(colour, vec3(0.299, 0.587, 0.114)) / (COVER_GAIN * pump) - 0.1) * 1.6, 0.0, 1.0);
  float glyph = min(floor(lum * uRampLength), uRampLength - 1.0);
  // when the music pushes a colour past full brightness, scale it back as a whole so it keeps
  // its hue instead of clipping to white
  outCell = vec4(colour / max(peak, 1.0), glyph / 255.0);
}
`;

// Pass 3: per screen pixel. Stamps each cell's character from the font atlas in its colour.
const DRAW_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uCells;
uniform sampler2D uAtlas;
uniform sampler2D uDots;
uniform vec2 uCellSize;
uniform vec2 uCells2;
uniform vec2 uDotPitch;
uniform float uGlyphCount;
uniform float uDotsGlyph;
uniform float uBloom;

out vec4 outColor;

// As in the first video: every line is a bundle of thin parallel streaks, one per dot column,
// slanted the way the line runs, filling exactly the dots that are on.
float streaks(vec4 lineDot) {
  if (lineDot.a < 0.875) return 0.0;
  float lean = ((lineDot.a - 0.9) / 0.1 - 0.5) * 3.14159;
  // snapped to a few fixed slants, like a font's | \\ / strokes, so churned water reads chunky
  float slope = clamp(floor(tan(lean) / 0.35 + 0.5) * 0.35, -1.05, 1.05);
  float u = gl_FragCoord.x + slope * gl_FragCoord.y;
  float across = abs(fract(u / uDotPitch.x) - 0.5) * uDotPitch.x / sqrt(1.0 + slope * slope);
  return clamp(1.1 - across, 0.0, 1.0);
}

void main() {
  vec2 p = gl_FragCoord.xy / uCellSize;
  vec4 cell = texelFetch(uCells, ivec2(p), 0);
  float glyph = floor(cell.a * 255.0 + 0.5);
  vec2 local = fract(p);
  vec3 ink3;
  if (glyph == uDotsGlyph) {
    vec4 lineDot = texelFetch(uDots, ivec2(gl_FragCoord.xy / uDotPitch), 0);
    ink3 = lineDot.rgb * streaks(lineDot);
  } else {
    ink3 = cell.rgb * texture(uAtlas, vec2((glyph + local.x) / uGlyphCount, local.y)).a;
  }
  // soft glow from a blurred (mipmapped) copy of the cells, pumped by the music as before.
  // Each cell's alpha is its place on the brightness ramp, so it says how much ink it has:
  // sparse and empty cells barely glow, just like the dark gaps between the old lines.
  vec4 blurred = textureLod(uCells, p / uCells2, 1.2);
  vec3 glow = blurred.rgb * min(blurred.a * 255.0 / (uGlyphCount - 1.0), 1.0);
  outColor = vec4(ink3 + glow * uBloom, 1.0);
}
`;
