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
const float VX = -343.0;
const float VY = -600.0;
const float K = 110.0;
const vec2 BALL = vec2(733.0, 730.0);
const float R = 90.0;

const vec3 PURPLE = vec3(0.36, 0.25, 0.80);
const vec3 LILAC = vec3(0.80, 0.72, 1.00);
const vec3 RED = vec3(0.90, 0.16, 0.13);
const vec3 ORANGE = vec3(1.00, 0.55, 0.12);
const vec3 YELLOW = vec3(1.00, 0.86, 0.32);
const vec3 PINK = vec3(1.00, 0.36, 0.62);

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
  float w = (X - VX) / (Y - VY) + 0.035 * pow((Y - 300.0) / ART_H, 2.0);
  float s = 1000.0 / (Y - VY);
  float wb = (BALL.x - VX) / (BALL.y - VY) + 0.035 * pow((BALL.y - 300.0) / ART_H, 2.0);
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
  float chan = 0.55 + 0.35 * smooth01(along / 500.0);

  // behind it the lines are stirred up, each wiggling to its own rhythm
  // the stirred-up wake, feathered wide at its edges so it fades into the still liquid
  float v = smooth01((along + 30.0) / 160.0) * smooth01((along * 0.45 + R * 0.7 - abs(across) + 120.0) / 320.0);
  float lane = (w - wb) * K - 0.5;
  float i = floor(lane);
  float blend = smooth01(lane - i);
  float marble = wiggle(i, flow) * (1.0 - blend) + wiggle(i + 1.0, flow) * blend;
  push += uKick * 13.0 * v * marble * exp(-max(along - 250.0, 0.0) / 800.0);
  // and the rest of the surface is never perfectly still: a slow swell that bends all the
  // lines together, stronger near the wake so the two blend
  push += (1.0 - v) * (2.0 + 6.0 * smooth01((along * 0.45 + R * 0.7 - abs(across) + 400.0) / 500.0) * smooth01((along + 200.0) / 300.0))
        * sin(X / 170.0 + Y / 240.0 - k * 2.0 + 0.5 * sin(Y / 90.0 - k));

  float snake = 26.0 * sin(TAU * flow / 510.0) * smooth01(along / 150.0);
  w += push / (Y - VY);
  float behind = smooth01(along / 30.0) * smooth01((chan - abs((w - wb) * K - snake * K / (Y - VY))) / 0.15);

  float ph = fract(sin(floor((w - wb) * K) * 45.164) * 24634.6345);
  float sheen = 1.0 + 0.22 * sin(TAU * (along - SPEED * t) / 85.0 + TAU * ph) * smooth01(along / 100.0);

  w += 0.0012 * sin(s * 40.0 + X / 300.0 - 2.0 * k);
  return Field(w, wb, behind, sheen, along);
}

// smooth dark grey metal, lit from up on the left, two soft highlights, chrome reflection of the field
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
  // where this spot is relative to the ball's motion: along (+ = behind it) and across
  vec2 toBall = vec2(X, Y) - BALL;
  vec2 ahead = normalize(BALL - vec2(VX, VY));
  float alongB = dot(toBall, ahead);
  float acrossB = toBall.x * ahead.y - toBall.y * ahead.x;
  Field F = field(X, Y, uTime);
  F.w += wave * 22.0 * sign(X - BALL.x) / (Y - VY);
  // which way the line runs here, so it can be drawn as hairlines slanted the same way
  float wRight = field(X + 1.0, Y, uTime).w + wave * 22.0 * sign(X + 1.0 - BALL.x) / (Y - VY);
  float wDown = field(X, Y + 1.0, uTime).w + wave * 22.0 * sign(X - BALL.x) / (Y + 1.0 - VY);
  float lean = atan(-(wDown - F.w), wRight - F.w);
  lean = lean > 1.5708 ? lean - 3.14159 : (lean < -1.5708 ? lean + 3.14159 : lean);
  float f = fract(F.w * K);
  float line = smooth01((0.30 - abs(f - 0.5)) / 0.07);

  // lit from the left, fading into the dark up top and over to the right
  float near = smooth01((Y - 200.0) / 500.0);
  float light = smooth01((1250.0 - X - 0.45 * Y) / 800.0);
  float dome = smooth01((Y - 250.0 - 0.00045 * pow(X - 250.0, 2.0) + 120.0) / 160.0);
  vec3 col = PURPLE + (LILAC - PURPLE) * (light * near);
  col += (vec3(1.0, 0.85, 1.0) - col) * (0.35 * pow(light, 3.0) * near);
  vec3 faint = col * dome * 0.35;

  // each line is a raised glossy ridge
  float q = clamp((f - 0.5) / 0.30, -1.0, 1.0);
  float ridge = sqrt(1.0 - q * q);
  float gloss = exp(-pow((q + 0.35) / 0.18, 2.0));
  col = col * (0.30 + 0.85 * ridge) + vec3(1.0, 0.92, 1.0) * (0.45 * gloss * light * near);
  col *= line * dome * F.sheen;

  // the one red line, running down to the ball and (like the cover) swelling into a pink
  // teardrop as it reaches it
  float edgeDist = length(vec2(X, Y) - BALL) - R;
  float swell = exp(-max(edgeDist, 0.0) / 45.0);
  float mine = smooth01((0.40 + 2.2 * swell - abs(F.w - F.wb) * K) / 0.08);
  float above = alongB < 0.2 * R ? 1.0 : 0.0;
  line = max(line, mine * above * dome);
  mine *= above;
  col = col * (1.0 - mine) + mix(RED, PINK, swell) * (mine * dome * uPulse * 1.3);

  // the narrow molten channel the ball leaves behind: red, going orange, then yellow
  float torn = F.behind * dome;
  vec3 hot = RED + (ORANGE - RED) * smooth01((F.along - 60.0) / 200.0);
  hot += (YELLOW - hot) * smooth01((F.along - 300.0) / 300.0);
  col = col * (1.0 - torn) + hot * (torn * (1.2 + 0.3 * (uPulse - 0.75)));
  line = max(line, torn);

  // the whole field pumps with the music, and shockwaves flare pink-white as they pass
  col *= 0.95 + 0.65 * uEnergy;
  col += vec3(1.0, 0.7, 0.95) * min(wave, 1.2) * line * dome * 0.9;

  vec2 b = (vec2(X, Y) - BALL) / R;
  float pump = 0.95 + 0.5 * uEnergy;
  float ballLean = atan(-b.y / (b.x + 1e-4));

  // Like the cover the ball is only just sunk: the liquid laps over a sliver of its bottom
  // edge (furthest behind it), rising a little up its sides.
  float rim = 0.84 + 0.16 * pow(clamp(acrossB / R, -1.0, 1.0), 2.0);
  bool lapped = alongB > 0.15 * R && length(b) > rim;
  if (dot(b, b) < 1.0 && lapped && length(b) < rim + 0.07) {
    // the glossy crest of liquid curling over the ball's edge
    outDot = vec4(clamp(LILAC * 1.15 * pump, 0.0, 1.0), 0.9 + 0.1 * (ballLean / 3.14159 + 0.5));
    return;
  }
  if (dot(b, b) < 1.0 && !lapped) {
    // a dark contact shadow on the ball just above where the liquid laps it
    float contact = alongB > 0.15 * R ? 0.35 + 0.65 * smooth01((rim - length(b)) / 0.15) : 1.0;
    outDot = vec4(clamp(ballColour(b) * contact * pump, 0.0, 1.0), 0.5);
    return;
  }

  // Right round the ball's edge the liquid is pushed back: a pink pool on the side the red
  // line comes in, molten pink-orange where it tears away behind, a dark gap elsewhere.
  float poolSide = smooth01((-acrossB - 0.1 * R) / (0.25 * R)) * smooth01((0.55 * R - alongB) / (0.3 * R));
  float moltenSide = smooth01((acrossB - 0.05 * R) / (0.25 * R)) * smooth01((alongB - 0.3 * R) / (0.25 * R));
  float ringWidth = poolSide > 0.5 ? 0.22 * R * smooth01((0.7 * R - alongB) / (0.9 * R)) + 0.06 * R : 0.12 * R;
  float ring = 1.0 - smooth01((edgeDist - ringWidth) / 8.0);
  if (edgeDist > 0.0 && ring > 0.5 && dome > 0.5 && (poolSide > 0.5 || moltenSide > 0.5)) {
    vec3 hotEdge = poolSide > 0.5 ? PINK : mix(PINK, ORANGE, 0.35);
    outDot = vec4(clamp(hotEdge * (0.9 + 0.4 * (uPulse - 0.75)) * pump, 0.0, 1.0), 0.9 + 0.1 * (ballLean / 3.14159 + 0.5));
    return;
  }
  float gap = smooth01((edgeDist - 4.0) / 10.0);
  if (dot(b, b) < 1.0) {
    // liquid lying over the lapped edge, shaded by the ball
    gap = 0.55;
  }
  line *= gap;
  col *= gap;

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
uniform float uBackGlyph;
uniform float uForwardGlyph;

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
  float rippleKind = 0.0;

  for (int row = 0; row < 4; row++) {
    for (int col = 0; col < 2; col++) {
      vec4 dotValue = texelFetch(uDotTex, ivec2(cell.x * 2 + col, cell.y * 4 + 3 - row), 0);
      if (dotValue.a > 0.25 && dotValue.a < 0.75) {
        ballSum += dotValue.rgb;
        ballCount += 1.0;
      } else if (dotValue.a > 0.75 && dotValue.a < 0.875) {
        rippleSum += dotValue.rgb;
        rippleCount += 1.0;
        rippleKind += dotValue.a;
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
  if (rippleCount >= 2.0) {
    float kind = rippleKind / rippleCount;
    float glyph = kind < 0.815 ? uDashGlyph : kind < 0.845 ? uBackGlyph : uForwardGlyph;
    outCell = vec4(rippleSum / rippleCount, glyph / 255.0);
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
  // angle of the line from vertical (+ leans like '\\'), snapped to 15 degree steps like a font's strokes
  float lean = ((lineDot.a - 0.9) / 0.1 - 0.5) * 3.14159;
  float snapped = floor(lean / 0.2618 + 0.5) * 0.2618;
  vec2 across = vec2(cos(snapped), sin(snapped));
  // one stroke per character: steep lines repeat every cell across, flat ones every row down
  float spacing = abs(across.x) > 0.5 ? uCellSize.x * abs(across.x) : uCellSize.y * 0.5 * abs(across.y);
  float p = dot(gl_FragCoord.xy, across);
  float halfWidth = max(uCellSize.x * 0.11, 0.7);
  return clamp(halfWidth + 0.5 - abs(fract(p / spacing) - 0.5) * spacing, 0.0, 1.0);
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
