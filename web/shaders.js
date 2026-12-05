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
const vec2 BALL = vec2(0.536, 0.650);
const float R = 0.114;
// the cover's lines run down to the right along FLOW
const vec2 FLOW = vec2(0.55, 0.835);
const vec2 ACROSS = vec2(0.835, -0.55);

float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }

// How far to shift the picture across the lines at this spot, which makes the printed
// lines bend and ripple. Calm far away, churning in the wake below the ball, and never
// moving the ball itself or the title text.
vec2 displacement(vec2 uv) {
  vec2 fromBall = uv - BALL;
  float dist = length(fromBall);
  float along = dot(uv, FLOW);
  float across = dot(uv, ACROSS);

  float still = smooth01((dist - R * 1.02) / 0.02) * smooth01((uv.y - 0.07) / 0.04);
  float wake = smooth01((fromBall.y + 0.02) / 0.12) * exp(-max(dist - R, 0.0) / 0.3);
  float amount = (0.0012 + 0.006 * wake * uKick) * still;

  float wobble = 0.6 * sin(along * 38.0 - uTime * 1.6 + across * 9.0)
               + 0.4 * sin(along * 21.0 + uTime * 1.1 - across * 14.0);
  vec2 shift = ACROSS * amount * wobble;

  // shockwaves: rings that leave the ball on each hit and push the surface outward
  for (int i = 0; i < 4; i++) {
    float age = uRipples[i].x;
    float ring = (dist - R - age * 0.35) / (0.025 + age * 0.03);
    shift += normalize(fromBall + 1e-5) * uRipples[i].y * 0.012 * exp(-ring * ring) * exp(-age * 2.0) * still;
  }
  return shift;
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
