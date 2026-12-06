// Settings for the wallpaper. Save this file and the wallpaper reloads within a second.
//
// Positions are fractions of the album square: [0, 0] is its top-left corner, [1, 1] its
// bottom-right. Values outside 0–1 are outside the square (the scene carries on there).
// Colours are [red, green, blue] from 0 to 1, as they appear on the cover (the wallpaper
// brightens everything by the same amount when it draws it).
const SCENE = {
  // "coded": the cover is drawn from the settings below, across the whole window.
  // "photo": the original version, which nudges the real cover image around.
  cover: "coded",

  // how many rows of characters fill the screen, top to bottom. More rows = smaller characters,
  // so the stripes show as streaks instead of breaking up into noise (the original video
  // had about 88)
  rows: 175,

  // the TAME IMPALA / CURRENTS titles, at their places on the cover
  titles: true,

  // how bright the scene is away from the album square (1 = as bright as the square). It
  // dims gradually, so there's no edge
  outsideBrightness: 0.55,

  stripes: {
    // true: the liquid rests as straight stripes running to the vanishing point, and every bend
    // and swirl comes from the currents flowing round the ball. false: it rests already bent
    // and swirled like the cover (see "marbling" below), and the currents only stir it
    straight: true,
    // the point far up and to the left that all the stripes run towards
    vanishingPoint: [-0.752, -0.904],
    // how many stripes there are (more = finer). The cover has 98.4; fewer, wider stripes show
    // as clearer streaks in characters. Traced swirls keep their shape at any density
    density: 65.6,
    // how much of each stripe is lit (the rest is the black gap between stripes)
    thickness: 0.6,
    // nudges every stripe sideways by a fraction of a stripe
    offset: 0.47,
    gapColour: [0.11, 0.08, 0.11],
    // how much each stripe wavers, in stripes
    waver: 0.25,
    // how much the stripes differ from one another in thickness and brightness (0 = identical)
    variety: 0.35,
    // how much each stripe is shaded like a tube lit from the upper left (0 = flat)
    shading: 0.6,
    // the shiny highlight along each stripe's lit side
    gloss: 0.35,
  },

  // The stripes' colour fades from bright lilac at the bottom-left to deep purple and then
  // black sky at the top-right. Each stop is [where, colour]: "where" runs from about -0.3 in
  // the darkest sky to 0.75 in the brightest liquid, following the cover's own lighting.
  light: [
    [-0.30, [0.02, 0.02, 0.03]],
    [-0.25, [0.06, 0.05, 0.09]],
    [-0.20, [0.17, 0.12, 0.24]],
    [-0.158, [0.27, 0.19, 0.37]],
    [-0.105, [0.36, 0.25, 0.45]],
    [-0.053, [0.40, 0.30, 0.46]],
    [0.0, [0.48, 0.39, 0.53]],
    [0.105, [0.59, 0.49, 0.63]],
    [0.211, [0.66, 0.535, 0.71]],
    [0.42, [0.68, 0.59, 0.705]],
    [0.75, [0.74, 0.65, 0.76]],
  ],
  // speckle where the stripes fade into the sky (0 = none)
  skyGrain: 0.6,
  // how far above the square the scene takes to fade into the dark of the horizon
  topFade: 0.1,

  ball: {
    centre: [0.542, 0.659],
    // half its width and half its height (it's painted very slightly squashed)
    size: [0.1213, 0.1108],
    // the edge of the liquid lapped over the ball's lower part, as points [across, down] in
    // ball radii from its centre (-1 = left edge, 1 = right edge / bottom)
    waterline: [[-1.0, -0.05], [-0.64, 0.24], [-0.3, 0.33], [0.05, 0.35], [0.15, 0.5], [0.4, 0.76],
                [0.66, 0.83], [0.9, 0.62], [1.0, 0.3]],
    // the metal's colour (its shading and highlights are measured from the cover)
    tint: [1.0, 1.0, 1.0],
    brightness: 1.0,
    // how strong the window-shaped highlights are
    shine: 1.0,
  },

  // the hot pink pool hugging the ball: outlines traced from the cover, as points
  pool: {
    colour: [0.90, 0.30, 0.50],
    shapes: [
      // round the ball's front, where the red line runs in
      [[0.421, 0.660], [0.415, 0.639], [0.418, 0.619], [0.428, 0.599], [0.447, 0.571], [0.450, 0.561],
       [0.447, 0.548], [0.441, 0.539], [0.368, 0.451], [0.375, 0.452], [0.384, 0.449], [0.442, 0.514],
       [0.471, 0.543], [0.483, 0.552], [0.464, 0.564], [0.445, 0.587], [0.427, 0.626]],
      // the pocket behind its right side
      [[0.697, 0.732], [0.686, 0.731], [0.654, 0.715], [0.665, 0.685], [0.666, 0.653], [0.676, 0.672],
       [0.678, 0.680], [0.690, 0.713], [0.705, 0.723], [0.706, 0.729]],
    ],
  },

  redLine: {
    // where it starts and where it runs into the pink pool
    start: [0.003, 0.0],
    end: [0.385, 0.465],
    widthAtStart: 0.010,
    widthAtEnd: 0.016,
    colour: [0.85, 0.15, 0.20],
    // it turns pink as it reaches the pool
    colourAtEnd: [0.90, 0.30, 0.48],
  },

  tail: {
    // the molten channel behind the ball, traced from the cover: points [across, down, width]
    // in order, and on past the bottom of the square
    path: [
      [0.622, 0.758, 0.009], [0.628, 0.766, 0.008], [0.661, 0.781, 0.009], [0.716, 0.798, 0.011],
      [0.758, 0.831, 0.015], [0.774, 0.854, 0.021], [0.779, 0.884, 0.030], [0.773, 0.893, 0.030],
      [0.765, 0.896, 0.027], [0.729, 0.898, 0.023], [0.722, 0.902, 0.028], [0.719, 0.909, 0.030],
      [0.724, 0.928, 0.018], [0.747, 0.953, 0.014], [0.770, 0.969, 0.013], [0.821, 0.995, 0.015],
      [0.870, 1.030, 0.016], [0.930, 1.080, 0.017], [0.980, 1.140, 0.018], [1.030, 1.210, 0.019],
      [1.090, 1.300, 0.020], [1.160, 1.400, 0.020],
    ],
    // colours along it: [which point of the path (fractions blend between points), colour]
    colours: [
      [0, [0.85, 0.22, 0.32]],
      [2, [0.90, 0.24, 0.39]],
      [3, [0.92, 0.24, 0.36]],
      [4, [0.92, 0.22, 0.23]],
      [5, [0.92, 0.40, 0.25]],
      [6, [0.92, 0.62, 0.19]],
      [21, [0.92, 0.65, 0.18]],
    ],
  },

  // The currents: the liquid is simulated. It streams along its stripes past the ball as if
  // the ball were rolling up them. Behind the ball it's stirred into eddies, which carry it
  // about (stripes, molten tail and all) and get swept off downstream. It keeps drifting back
  // to the cover's picture
  currents: {
    // how fast the liquid streams, in squares per second
    speed: 0.06,
    // how hard the ball stirs up the liquid behind it (0 = still); in front of the ball it's
    // undisturbed. Each beat stirs it harder
    stirring: 0.08,
    // how quickly the liquid drifts back to where it rests (per second)
    settling: 0.25,
  },

  // the stirred-up liquid behind the ball, when stripes.straight is false
  marbling: {
    // use the swirls traced from your copy of the cover (tools/trace-cover.sh), so they match
    // it exactly. Without that file, or set to false, the swirls below are made up instead
    traced: true,
    // how softly traced stripes finer than a character are drawn (0 = crisp, 1 = a flat tone)
    fineSoftness: 0.9,
    // how far the stripes are thrown about, in stripes
    strength: 5,
    // size of the swirls (bigger = broader, lazier swirls)
    size: 0.05,
    // how wide the stirred-up wake opens, in degrees either side of the ball's path
    openingLeft: 75,
    openingRight: 58,
    // the gentle waves in the rest of the liquid, in stripes
    calmWaves: 0.5,
    seed: 3.0,
  },
};
