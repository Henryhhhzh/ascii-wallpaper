const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Pass 1: one invocation per character cell. Works like an image-to-ASCII converter run on
// every frame: read the (animated) cover at the cell's centre, pick a character by brightness
// from a long ramp, and keep the cover's colour for it. Reading one point (not an average)
// is what lets the fine stripes break up into contrasty, noisy characters.
const CELL_SHADER = `#version 300 es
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
uniform float uRampLength;

out vec4 outCell;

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

float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

float wiggle(float n, float flow) {
  float h1 = fract(sin(n * 12.9898) * 43758.5453);
  float h2 = fract(sin(n * 78.233) * 12543.371);
  int pick = int(h2 * 6.0);
  float lam = pick == 0 ? 68.0 : pick == 1 ? 75.0 : pick == 2 ? 85.0 : pick == 3 ? 100.0 : pick == 4 ? 102.0 : 150.0;
  return sin(TAU * flow / lam + TAU * h1) + 0.45 * sin(TAU * flow / (lam * 0.5) + TAU * h2);
}

// sideways push (in art pixels) of the lines at this art-space point
float push(float X, float Y, float t) {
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
  float p = (uKick - 1.0) * 1.28 * (clear - across);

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

vec2 displacement(vec2 uv) {
  vec2 art = BALL + (uv - BALL_UV) * ART_PER_UV;
  vec2 fromBall = uv - BALL_UV;
  float dist = length(fromBall);
  // the ball itself stays solid
  float still = smooth01((dist - R_UV * 1.0) / 0.012);
  vec2 shift = vec2(push(art.x, art.y, uTime) / ART_PER_UV, 0.0);

  // shockwaves: rings that leave the ball on each hit and push the surface outward
  for (int i = 0; i < 4; i++) {
    float age = uRipples[i].x;
    float ring = (dist - R_UV - age * 0.35) / (0.025 + age * 0.03);
    shift += normalize(fromBall + 1e-5) * uRipples[i].y * 0.012 * exp(-ring * ring) * exp(-age * 2.0);
  }
  return shift * still;
}

vec3 coverAt(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec3(0.0);
  vec3 c = textureLod(uCover, uv - displacement(uv), 0.0).rgb;
  // the red line and pink pool flash with each hit
  float hot = smooth01((c.r - max(c.g, c.b) - 0.25) / 0.2);
  return c * (1.0 + hot * (uPulse - 0.75) * 0.8) * (0.92 + 0.35 * uEnergy);
}

void main() {
  vec2 px = gl_FragCoord.xy * uCellSize;
  vec2 fromTop = vec2(px.x, uScreen.y - px.y);
  vec3 colour = coverAt((fromTop - uCoverOrigin) / uCoverSize);
  float lum = clamp((dot(colour, vec3(0.299, 0.587, 0.114)) - 0.1) * 1.6, 0.0, 1.0);
  float step = min(floor(lum * uRampLength), uRampLength - 1.0);
  outCell = vec4(min(colour * 1.7, 1.0), step / 255.0);
}
`;

// Pass 2: per screen pixel. Stamps each cell's character from the font atlas in its colour.
const DRAW_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uCells;
uniform sampler2D uAtlas;
uniform vec2 uCellSize;
uniform float uGlyphCount;

out vec4 outColor;

void main() {
  vec2 p = gl_FragCoord.xy / uCellSize;
  vec4 cell = texelFetch(uCells, ivec2(p), 0);
  float glyph = floor(cell.a * 255.0 + 0.5);
  vec2 local = fract(p);
  float ink = texture(uAtlas, vec2((glyph + local.x) / uGlyphCount, local.y)).a;
  outColor = vec4(cell.rgb * ink, 1.0);
}
`;
