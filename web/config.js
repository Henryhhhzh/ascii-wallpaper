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

  // the TAME IMPALA / CURRENTS titles, at their places on the cover
  titles: true,

  // how bright the scene is away from the album square (1 = as bright as the square). It
  // dims gradually, so there's no edge
  outsideBrightness: 0.55,

  stripes: {
    // the point far up and to the left that all the stripes run towards
    vanishingPoint: [-0.752, -0.904],
    // how many stripes there are (more = finer)
    density: 98.4,
    // how much of each stripe is lit (the rest is the black gap between stripes)
    thickness: 0.6,
    // nudges every stripe sideways by a fraction of a stripe
    offset: 0.47,
    gapColour: [0.11, 0.08, 0.11],
    // how much each stripe wavers, in stripes
    waver: 0.25,
    // how much the stripes differ from one another in thickness and brightness (0 = identical)
    variety: 0.35,
  },

  // The stripes' colour fades from bright lilac at the bottom-left to deep purple and then
  // black sky at the top-right. Each stop is [where, colour]; "where" is measured diagonally
  // (down the square minus a third of the way across), so 0 runs from the top-left corner
  // towards the right edge just over a third of the way down.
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
  // how far down from the top of the square the darkness of the horizon reaches
  topFade: 0.1,

  ball: {
    centre: [0.536, 0.650],
    radius: 0.114,
    // where the liquid's surface crosses the ball, below its centre in ball radii (0 = the
    // middle, 1 = the bottom), at its [left edge, middle, right edge]
    waterline: [0.10, 0.78, 0.56],
    metal: [0.42, 0.42, 0.44],
    sky: [0.10, 0.10, 0.11],
    // the stripes reflected in the ball's lower half
    reflection: [0.55, 0.50, 0.60],
    highlight: [1.0, 1.0, 1.0],
    // the hot pink pool around the ball's front edge and behind it
    pool: [0.90, 0.30, 0.50],
    poolWidth: 0.012,
    // the pocket of pool behind the ball's right side: where it starts and ends, and its width
    pocket: [[0.648, 0.630], [0.676, 0.728]],
    pocketWidth: 0.024,
  },

  redLine: {
    // where it starts; it runs straight from here into the ball
    start: [0.003, 0.0],
    widthAtStart: 0.006,
    widthAtBall: 0.017,
    colour: [0.85, 0.15, 0.20],
    // it turns pink as it reaches the ball
    colourAtBall: [0.90, 0.36, 0.57],
  },

  tail: {
    // the molten channel behind the ball, as points it passes through (in order)
    path: [
      [0.600, 0.745], [0.662, 0.781], [0.722, 0.802], [0.750, 0.823], [0.769, 0.844],
      [0.777, 0.865], [0.765, 0.886], [0.728, 0.905], [0.724, 0.928], [0.744, 0.949],
      [0.773, 0.970], [0.815, 0.992], [0.870, 1.030], [0.930, 1.080], [0.980, 1.140],
      [1.030, 1.210], [1.090, 1.300], [1.160, 1.400],
    ],
    widthAtStart: 0.012,
    widthAtEnd: 0.022,
    // colours along it: [which point of the path (fractions blend between points), colour]
    colours: [
      [0, [0.90, 0.30, 0.45]],
      [1.2, [0.84, 0.22, 0.30]],
      [4, [0.86, 0.24, 0.24]],
      [5, [0.88, 0.49, 0.24]],
      [6, [0.87, 0.60, 0.19]],
      [17, [0.86, 0.62, 0.18]],
    ],
  },

  // the stirred-up liquid behind the ball
  marbling: {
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
