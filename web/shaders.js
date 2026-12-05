const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Pass 1: one invocation per braille dot. Ported from currents.py (field / frame_colour / braille).
// Coordinates are "art pixels" of the square Currents cover scaled to 1080: X right, Y down.
// Geometry and colours are measured from the album cover; the motion comes from the video's code.
const DOT_SHADER = `#version 300 es
precision highp float;

uniform vec2 uDots;
uniform vec2 uOrigin;
uniform float uArtPerDot;
uniform float uTime;
uniform float uKick;
uniform float uPulse;
uniform float uEnergy;
uniform vec2 uRipples[4];

out vec4 outDot;

const float TAU = 6.28318531;
const float ART_H = 1080.0;
const float BEAT = 0.48;
const float LOOP = 32.0 * BEAT;
const float SPEED = 5100.0 / LOOP;
// Lines converge very gently on a vanishing point far above the frame.
const float VX = -1717.0;
const float VY = -2500.0;
const float K = 160.0;
const float BOW = 0.0244;
const vec2 BALL = vec2(583.0, 670.0);
const float R = 125.0;
// The red line runs in from the top-left corner and hits the ball just left of centre
// (this many lines over from the ball's own line).
const float RED_OFFSET = 1.0;

const vec3 RIDGE_DARK = vec3(0.42, 0.16, 0.68);
const vec3 RIDGE_LIGHT = vec3(0.84, 0.58, 1.00);
const vec3 HAZE = vec3(0.30, 0.12, 0.42);
const vec3 PURPLE = vec3(0.50, 0.28, 0.72);
const vec3 RED = vec3(1.00, 0.13, 0.22);
const vec3 PINK = vec3(1.00, 0.36, 0.62);
const vec3 ORANGE = vec3(1.00, 0.52, 0.14);
const vec3 YELLOW = vec3(1.00, 0.84, 0.30);

float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

float wiggle(float n, float flow) {
  float h1 = fract(sin(n * 12.9898) * 43758.5453);
  float h2 = fract(sin(n * 78.233) * 12543.371);
  int pick = int(h2 * 6.0);
  float lam = pick == 0 ? 68.0 : pick == 1 ? 75.0 : pick == 2 ? 85.0 : pick == 3 ? 100.0 : pick == 4 ? 102.0 : 150.0;
  return sin(TAU * flow / lam + TAU * h1) + 0.45 * sin(TAU * flow / (lam * 0.5) + TAU * h2);
}

struct Field { float w; float wb; float behind; float sheen; float along; };

Field field(float X, float Y, float t) {
  float k = TAU * t / LOOP;
  float w = (X - VX) / (Y - VY) + BOW * pow((Y - 300.0) / ART_H, 2.0);
  float s = 1000.0 / (Y - VY);
  float wb = (BALL.x - VX) / (BALL.y - VY) + BOW * pow((BALL.y - 300.0) / ART_H, 2.0);
  wb = (floor(wb * K) + 0.5) / K;
  float dx = X - BALL.x;
  float dy = Y - BALL.y;

  vec2 ahead = normalize(BALL - vec2(VX, VY));
  float along = dx * ahead.x + dy * ahead.y;
  float across = dx * ahead.y - dy * ahead.x;
  float r = length(vec2(along, across));

  // the ball shoves lines out of its way, then they close back in behind it
  float reach = max(along < 0.0 ? r : length(vec2(across, along * 1.9)), R);
  float clear = across * (1.0 - pow(R / reach, 2.0));
  float push = uKick * 1.28 * (clear - across);

  float flow = along - SPEED * t;
  float chan = 0.9 + 0.7 * smooth01(along / 500.0);

  // behind it the lines are stirred up in a wide wedge, each wiggling to its own rhythm
  float v = smooth01((along + R) / 120.0) * smooth01((along + R * 0.9 - abs(across)) / 120.0);
  float lane = (w - wb) * K - 0.5;
  float i = floor(lane);
  float blend = smooth01(lane - i);
  float marble = wiggle(i, flow) * (1.0 - blend) + wiggle(i + 1.0, flow) * blend;
  push += uKick * 24.0 * v * marble * exp(-max(along - 500.0, 0.0) / 1500.0);

  float snake = 40.0 * sin(TAU * flow / 510.0) * smooth01(along / 150.0);
  w += push / (Y - VY);
  float behind = smooth01(along / 30.0) * smooth01((chan - abs((w - wb) * K - snake * K / (Y - VY))) / 0.15);

  float ph = fract(sin(floor((w - wb) * K) * 45.164) * 24634.6345);
  float sheen = 1.0 + 0.22 * sin(TAU * (along - SPEED * t) / 85.0 + TAU * ph) * smooth01(along / 100.0);

  w += 0.00083 * sin(s * 40.0 + X / 300.0 - 2.0 * k);
  return Field(w, wb, behind, sheen, along);
}

// chrome: a grey sky above the horizon, a dark horizon band, the purple field reflected below,
// a big soft highlight up on the left and a smaller one on the right
vec3 ballColour(vec2 b) {
  vec3 n = vec3(b.x, -b.y, sqrt(max(1.0 - dot(b, b), 0.0)));
  float up = reflect(vec3(0.0, 0.0, -1.0), n).y;
  vec3 sky = mix(vec3(0.32), vec3(0.72), smooth01(up * 1.5));
  vec3 ground = mix(vec3(0.08, 0.05, 0.11), PURPLE * 0.9, smooth01(-up * 1.3));
  vec3 env = (up > 0.0 ? sky : ground) * (1.0 - 0.75 * exp(-pow(up / 0.09, 2.0)));
  float keyLight = exp(-pow(length(n.xy - vec2(-0.35, 0.45)) / 0.22, 2.0));
  float sideLight = 0.8 * exp(-pow(length(n.xy - vec2(0.30, 0.45)) / 0.12, 2.0));
  return env + vec3(1.0) * (keyLight + sideLight);
}

// The ball sits sunk into the surface: below this curve the field's lines wrap over it.
float lipAt(float x) { return 0.55 - 0.45 * x * x; }

// Shockwaves: on each audio hit a ring leaves the ball and travels out across the field,
// shoving the lines aside and lighting them up as it passes.
float shockwave(float dist) {
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uRipples[i].x;
    float strength = uRipples[i].y;
    float ring = (dist - R - age * 900.0) / (35.0 + age * 60.0);
    total += strength * exp(-ring * ring) * exp(-age * 2.2);
  }
  return total;
}

void main() {
  ivec2 cell = ivec2(int(gl_FragCoord.x), int(uDots.y - 1.0 - floor(gl_FragCoord.y)));
  float X = uOrigin.x + (float(cell.x) + 0.5) * uArtPerDot;
  float Y = uOrigin.y + (float(cell.y) + 0.5) * uArtPerDot;

  float wave = shockwave(length(vec2(X - BALL.x, (Y - BALL.y) * 1.6)));
  Field F = field(X, Y, uTime);
  F.w += wave * 22.0 * sign(X - BALL.x) / (Y - VY);
  float f = fract(F.w * K);
  float line = smooth01((0.30 - abs(f - 0.5)) / 0.07);

  // the field fills the frame, fading into purple haze in the top-right corner
  float haze = smooth01((X - 800.0 - 1.2 * Y) / 500.0);
  float dome = 1.0 - haze;
  float light = smooth01((1250.0 - X - 0.45 * Y) / 800.0);
  vec3 faint = mix(PURPLE, HAZE, haze) * dome * 0.35;

  // each line is a raised glossy ridge: lilac-pink along the top, purple down the sides
  float q = clamp((f - 0.5) / 0.30, -1.0, 1.0);
  float ridge = sqrt(1.0 - q * q);
  float gloss = exp(-pow((q + 0.35) / 0.18, 2.0));
  vec3 col = mix(RIDGE_DARK, RIDGE_LIGHT, pow(ridge, 1.5)) * (0.8 + 0.3 * light);
  col += vec3(1.0, 0.85, 1.0) * 0.22 * gloss;
  col = mix(col, HAZE, haze * 0.7) * line * dome * F.sheen;

  // the one red line, from the top-left corner into the ball, pooling pink against it
  float redLane = F.wb - RED_OFFSET / K;
  float ballDist = length(vec2(X, Y) - BALL) - R;
  float redWidth = 1.2 + 1.8 * exp(-max(ballDist, 0.0) / 50.0);
  float mine = smooth01((redWidth - abs(F.w - redLane) * K) / 0.15);
  float above = smooth01((-F.along - R * 0.8) / 30.0);
  mine *= above;
  line = max(line, mine);
  vec3 red = mix(RED, PINK, exp(-max(ballDist, 0.0) / 120.0));
  col = col * (1.0 - mine) + red * (mine * clamp(uPulse * 1.15, 0.85, 2.0));

  // the molten channel the ball leaves behind: pink, then orange, then yellow
  float torn = F.behind * dome;
  vec3 hot = PINK + (ORANGE - PINK) * smooth01((F.along - 150.0) / 300.0);
  hot += (YELLOW - hot) * smooth01((F.along - 450.0) / 350.0);
  col = col * (1.0 - torn) + hot * (torn * (1.2 + 0.3 * (uPulse - 0.75)));
  line = max(line, torn);

  // the whole field pumps with the music, and shockwaves flare pink-white as they pass
  col *= 0.95 + 0.4 * uEnergy;
  col += vec3(1.0, 0.7, 0.95) * min(wave, 1.2) * line * dome * 0.9;

  vec2 b = (vec2(X, Y) - BALL) / R;
  bool inBall = dot(b, b) < 1.0;
  if (inBall && b.y < lipAt(b.x)) {
    outDot = vec4(clamp(ballColour(b) * (0.95 + 0.5 * uEnergy), 0.0, 1.0), 0.5);
    return;
  }
  if (inBall) {
    // the liquid lip: lines curving up around the front of the ball
    float lipF = fract((b.y + 0.45 * b.x * b.x) * 5.0 - 0.15 * uTime);
    float lipLine = smooth01((0.30 - abs(lipF - 0.5)) / 0.07);
    vec3 lipCol = mix(RIDGE_DARK, RIDGE_LIGHT, lipLine) * (0.95 + 0.65 * uEnergy);
    outDot = lipLine > 0.45 ? vec4(clamp(lipCol, 0.0, 1.0), 1.0) : vec4(0.0);
    return;
  }

  float gap = smooth01((ballDist - 2.0) / 8.0);
  line *= gap;
  col *= gap;

  // alpha 1 = this dot is on a line; alpha 0 = gap (rgb holds a faint colour for the '.' fill,
  // stored at 1/4 strength so it barely feeds the bloom)
  outDot = line > 0.45 ? vec4(clamp(col / max(line, 0.4), 0.0, 1.0), 1.0) : vec4(faint * gap * 0.25, 0.0);
}
`;

// Pass 2: one invocation per character cell. Packs the cell's 2x4 dots into an 8-bit
// shape code, and looks up which ASCII character has the closest shape.
// Ball cells instead use a brightness ramp, since the ball is shading, not strokes.
const CELL_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uDotTex;
uniform sampler2D uShapeToGlyph;
uniform float uRampStart;
uniform float uRampLength;
uniform float uDotGlyph;

out vec4 outCell;

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  int shape = 0;
  vec3 sum = vec3(0.0);
  float count = 0.0;
  vec3 ballSum = vec3(0.0);
  float ballCount = 0.0;
  for (int row = 0; row < 4; row++) {
    for (int col = 0; col < 2; col++) {
      vec4 dotValue = texelFetch(uDotTex, ivec2(cell.x * 2 + col, cell.y * 4 + 3 - row), 0);
      if (dotValue.a > 0.25 && dotValue.a < 0.75) {
        ballSum += dotValue.rgb;
        ballCount += 1.0;
      } else if (dotValue.a > 0.75) {
        shape |= 1 << (row * 2 + col);
        sum += dotValue.rgb;
        count += 1.0;
      }
    }
  }
  if (ballCount >= 4.0) {
    vec3 colour = ballSum / ballCount;
    float lum = max(colour.r, max(colour.g, colour.b));
    float step = min(floor(lum * uRampLength), uRampLength - 1.0);
    outCell = vec4(colour, (uRampStart + step) / 255.0);
    return;
  }
  if (count == 0.0) {
    vec3 faint = texelFetch(uDotTex, ivec2(cell.x * 2, cell.y * 4 + 1), 0).rgb * 4.0;
    outCell = vec4(faint, uDotGlyph / 255.0);
    return;
  }
  float glyph = texelFetch(uShapeToGlyph, ivec2(shape, 0), 0).r;
  outCell = vec4(sum / count, glyph);
}
`;

// Pass 3: per screen pixel. Stamps each cell's character from the font atlas, plus a soft
// bloom taken from a blurred (mipmapped) copy of the dot texture.
const DRAW_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uCells;
uniform sampler2D uAtlas;
uniform sampler2D uDotTex;
uniform vec2 uCellSize;
uniform vec2 uDots;
uniform float uDotPitch;
uniform float uGlyphCount;
uniform float uBloom;

out vec4 outColor;

void main() {
  vec2 p = gl_FragCoord.xy / uCellSize;
  vec4 cell = texelFetch(uCells, ivec2(p), 0);
  float glyph = floor(cell.a * 255.0 + 0.5);
  vec2 local = fract(p);
  float ink = texture(uAtlas, vec2((glyph + local.x) / uGlyphCount, local.y)).a;
  vec3 glow = textureLod(uDotTex, gl_FragCoord.xy / uDotPitch / uDots, 2.5).rgb;
  outColor = vec4(cell.rgb * ink + glow * uBloom, 1.0);
}
`;
