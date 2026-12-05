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
uniform vec2 uArtPerDot;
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
const float K = 190.0;
const float BOW = 0.0205;
const vec2 BALL = vec2(583.0, 670.0);
const float R = 125.0;

const vec3 RIDGE_DARK = vec3(0.42, 0.16, 0.68);
const vec3 RIDGE_LIGHT = vec3(0.84, 0.58, 1.00);
const vec3 HAZE = vec3(0.30, 0.12, 0.42);
const vec3 PURPLE = vec3(0.50, 0.28, 0.72);
const vec3 RED = vec3(0.95, 0.15, 0.15);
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

  w += 0.0007 * sin(s * 40.0 + X / 300.0 - 2.0 * k);
  return Field(w, wb, behind, sheen, along);
}

// (from the reference video) smooth dark grey metal, lit from up on the left,
// two soft highlights, chrome reflection of the field
vec3 ballColour(vec2 b) {
  vec3 n = vec3(b.x, -b.y, sqrt(max(1.0 - dot(b, b), 0.0)));
  vec3 lightDir = normalize(vec3(-0.55, 0.6, 0.55));
  float diffuse = max(dot(n, lightDir), 0.0);
  float keyLight = exp(-pow(length(n.xy - vec2(-0.28, 0.36)) / 0.38, 2.0));
  float rimLight = 0.35 * exp(-pow(length(n.xy - vec2(0.50, -0.55)) / 0.20, 2.0));
  vec3 reflected = reflect(vec3(0.0, 0.0, -1.0), n);
  vec3 chrome = reflected.y > 0.0 ? vec3(0.09, 0.08, 0.11) * (1.0 - reflected.y) : PURPLE * 0.5 * (0.3 - reflected.y);
  return vec3(0.26) * (0.3 + 0.7 * diffuse) + chrome * 0.6 + vec3(0.9) * (keyLight + rimLight);
}

// How the ball sits sunk in the surface (replicated from the reference video's frames):
// a dark cap with a few flat ripples sits just in front of (above) it, and small pink
// splashes sit at its bottom corners and where the red line hits.

float hash2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

// 1 on the two middle dot-rows of a character row (so the cell becomes '-'), in broken dashes
float ripple(ivec2 cell, float X, float density) {
  X *= 0.6;
  int row = cell.y % 4;
  if (row != 1 && row != 2) return 0.0;
  float textRow = float(cell.y / 4);
  float dash = hash2(vec2(textRow, floor(X / 45.0 + textRow * 0.37)));
  return dash < density ? 1.0 : 0.0;
}

bool inSplash(vec2 rel) {
  vec2 a = (rel - vec2(-0.62, 0.86)) / vec2(0.10, 0.07);
  vec2 c = (rel - vec2(0.60, 0.86)) / vec2(0.08, 0.07);
  vec2 top = (rel - vec2(-0.25, -0.97)) / vec2(0.15, 0.06);
  return dot(a, a) < 1.0 || dot(c, c) < 1.0 || dot(top, top) < 1.0;
}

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
  float X = uOrigin.x + (float(cell.x) + 0.5) * uArtPerDot.x;
  float Y = uOrigin.y + (float(cell.y) + 0.5) * uArtPerDot.y;

  float wave = shockwave(length(vec2(X - BALL.x, (Y - BALL.y) * 1.6)));
  Field F = field(X, Y, uTime);
  F.w += wave * 22.0 * sign(X - BALL.x) / (Y - VY);
  // which way the line runs here, so the cell can be drawn with a matching stroke (| \\ /)
  float wRight = field(X + 1.0, Y, uTime).w + wave * 22.0 * sign(X + 1.0 - BALL.x) / (Y - VY);
  float wDown = field(X, Y + 1.0, uTime).w + wave * 22.0 * sign(X - BALL.x) / (Y + 1.0 - VY);
  float lean = atan(-(wDown - F.w), wRight - F.w);
  lean = lean > 1.5708 ? lean - 3.14159 : (lean < -1.5708 ? lean + 3.14159 : lean);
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

  // (from the reference video) the one red line: the ball's own line, running down into it
  float mine = smooth01((0.40 - abs(F.w - F.wb) * K) / 0.08);
  float above = Y < BALL.y ? 1.0 : 0.0;
  line = max(line, mine * above * dome);
  mine *= above;
  col = col * (1.0 - mine) + RED * (mine * dome * uPulse * 1.3);

  // the molten channel the ball leaves behind: pink, then orange, then yellow
  float torn = F.behind * dome;
  vec3 hot = PINK + (ORANGE - PINK) * smooth01((F.along - 150.0) / 300.0);
  hot += (YELLOW - hot) * smooth01((F.along - 450.0) / 350.0);
  col = col * (1.0 - torn) + hot * (torn * (1.2 + 0.3 * (uPulse - 0.75)));
  line = max(line, torn);

  // the whole field pumps with the music, and shockwaves flare pink-white as they pass
  col *= 0.95 + 0.4 * uEnergy;
  col += vec3(1.0, 0.7, 0.95) * min(wave, 1.2) * line * dome * 0.9;

  float gap = smooth01((length(vec2(X, Y) - BALL) - R - 1.0) / 4.0);
  line *= gap;
  col *= gap;

  vec2 b = (vec2(X, Y) - BALL) / R;
  bool inBall = dot(b, b) < 1.0;
  float pump = 0.95 + 0.5 * uEnergy;

  if (inSplash(b)) {
    outDot = vec4(clamp(PINK * 1.1 * pump, 0.0, 1.0), 0.5);
    return;
  }

  if (inBall) {
    outDot = vec4(clamp(ballColour(b) * pump, 0.0, 1.0), 0.5);
    return;
  }

  vec2 cap = vec2(b.x / 0.75, (b.y + 1.0) / 0.45);
  if (dot(cap, cap) < 1.0) {
    vec3 dim = vec3(0.45, 0.40, 0.55) * pump;
    outDot = ripple(cell, X, 0.35) > 0.5 ? vec4(dim, 0.85) : vec4(0.0);
    return;
  }

  // alpha 1 = this dot is on a line; alpha 0 = gap (rgb holds a faint colour for the '.' fill,
  // stored at 1/4 strength so it barely feeds the bloom)
  outDot = line > 0.45 ? vec4(clamp(col / max(line, 0.4), 0.0, 1.0), 0.9 + 0.1 * (lean / 3.14159 + 0.5)) : vec4(faint * gap * 0.25, 0.0);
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
uniform float uDashGlyph;
uniform float uHatchGlyph;

out vec4 outCell;

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  int shape = 0;
  vec3 sum = vec3(0.0);
  float count = 0.0;
  vec3 ballSum = vec3(0.0);
  float ballCount = 0.0;
  vec3 rippleSum = vec3(0.0);
  float rippleCount = 0.0;

  for (int row = 0; row < 4; row++) {
    for (int col = 0; col < 2; col++) {
      vec4 dotValue = texelFetch(uDotTex, ivec2(cell.x * 2 + col, cell.y * 4 + 3 - row), 0);
      if (dotValue.a > 0.25 && dotValue.a < 0.75) {
        ballSum += dotValue.rgb;
        ballCount += 1.0;
      } else if (dotValue.a > 0.75 && dotValue.a < 0.875) {
        rippleSum += dotValue.rgb;
        rippleCount += 1.0;
      } else if (dotValue.a >= 0.875) {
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
  if (rippleCount > 0.0) {
    outCell = vec4(rippleSum / rippleCount, uDashGlyph / 255.0);
    return;
  }
  if (count == 0.0) {
    vec3 faint = texelFetch(uDotTex, ivec2(cell.x * 2, cell.y * 4 + 1), 0).rgb * 4.0;
    outCell = vec4(faint, uDotGlyph / 255.0);
    return;
  }
  // line cells are drawn as hairlines straight from the dots in the final pass
  outCell = vec4(sum / count, uHatchGlyph / 255.0);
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
uniform vec2 uDotPitch;
uniform float uGlyphCount;
uniform float uHatchGlyph;
uniform float uBloom;

out vec4 outColor;

// Like the reference: every line is a bundle of thin parallel hairlines, one per dot column,
// slanted the way the line runs, filling exactly the dots that are on (so edges step blockily).
float hairlines(vec4 lineDot) {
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
  vec3 glow = textureLod(uDotTex, gl_FragCoord.xy / uDotPitch / uDots, 2.5).rgb;
  if (glyph == uHatchGlyph) {
    vec4 lineDot = texelFetch(uDotTex, ivec2(gl_FragCoord.xy / uDotPitch), 0);
    outColor = vec4(lineDot.rgb * hairlines(lineDot) + glow * uBloom, 1.0);
    return;
  }
  float ink = texture(uAtlas, vec2((glyph + local.x) / uGlyphCount, local.y)).a;
  outColor = vec4(cell.rgb * ink + glow * uBloom, 1.0);
}
`;
