"""Traces the swirls of your copy of the cover into web/traced-swirls.js, which the coded cover
uses to draw its stripes along the cover's (in your own colours).

  tools/trace-cover.sh path/to/cover.jpg

It numbers the stripes: at every point of the cover it measures which stripe the point is on,
counting across the cover (stripe 12.5 is the middle of the 12th, 13.0 the gap after it). With
that number, the shader can draw the same flow with as many or as few stripes as it likes:
half as many is every second number, wider, so the swirls keep their shape.

  1. Where a point sits across its stripe (its middle, its edge or the gap), from a band-pass
     filter and its Riesz transform (the "monogenic signal", a 2D version of finding a wave's
     phase).
  2. Counting the stripes: starting in the calm liquid and spreading out, most reliable points
     first, each point's number is its neighbour's plus the little step across between them.
  3. Where the stripes can't be read (under the ball, red line, pool, tail and titles, and in the
     speckled sky) they're filled in smoothly from around them.

It's stored as how far each point's stripe is from the one the plain formula (the stripes
running to a vanishing point) would put there, which stays small and smooth.
"""

import base64
import heapq
import sys

import numpy as np
from PIL import Image

# where the code draws its own objects (fractions of the square), matching web/config.js
BALL_CENTRE = (0.542, 0.659)
BALL_SIZE = (0.1213, 0.1108)
BALL_WATERLINE = ([-1.0, -0.64, -0.3, 0.05, 0.15, 0.4, 0.66, 0.9, 1.0], [-0.05, 0.24, 0.33, 0.35, 0.5, 0.76, 0.83, 0.62, 0.3])

# the plain formula the stripes are measured against, matching web/config.js
VANISHING_POINT = (-0.752, -0.904)
DENSITY = 98.4
OFFSET = 0.47

STRIPE_PERIOD = 10.0
BANDWIDTH = 0.5
FINE_PERIOD = 5.0
PADDING = 64
# where the counting starts: a spot of calm, even stripes (fractions of the square)
START = (0.25, 0.35)
# how far the filled-in parts are smoothed from around them, in pixels
FILL_SMOOTHING = 24


def gaussian_blur(image: np.ndarray, sigma: float) -> np.ndarray:
    size = image.shape[0]
    f = np.fft.fftfreq(size)
    kernel = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(image) * kernel))


def smooth_fill(values: np.ndarray, trust: np.ndarray, sigma: float) -> np.ndarray:
    return gaussian_blur(values * trust, sigma) / np.maximum(gaussian_blur(trust, sigma), 1e-3)


def grow(mask: np.ndarray, pixels: int) -> np.ndarray:
    grown = mask.copy()
    for _ in range(pixels):
        grown |= np.roll(grown, 1, 0) | np.roll(grown, -1, 0) | np.roll(grown, 1, 1) | np.roll(grown, -1, 1)
    return grown


def ramp(x: np.ndarray, start: float, end: float) -> np.ndarray:
    return np.clip((x - start) / (end - start), 0, 1)


def objects_mask(rgb: np.ndarray) -> np.ndarray:
    size = rgb.shape[0]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    v, u = (np.mgrid[0:size, 0:size] + 0.5) / size
    px = (u - BALL_CENTRE[0]) / BALL_SIZE[0]
    py = (v - BALL_CENTRE[1]) / BALL_SIZE[1]
    ball = (px * px + py * py < 1.04 ** 2) & (py < np.interp(px, *BALL_WATERLINE))
    hot = (r - b > 0.25) & (r > 0.45)
    titles = (v < 0.05) & ((u < 0.26) | (u > 0.78)) & (r > 0.3) & (b < g * 0.8)
    return grow(ball | hot | titles, 3)


def band(spectrum: np.ndarray, freq_x: np.ndarray, freq_y: np.ndarray, period: float) -> tuple[np.ndarray, ...]:
    freq = np.hypot(freq_x, freq_y)
    freq[0, 0] = 1.0
    gain = np.exp(-np.log(freq * period) ** 2 / (2 * np.log(BANDWIDTH) ** 2))
    gain[0, 0] = 0.0

    def filtered(kernel: np.ndarray) -> np.ndarray:
        return np.real(np.fft.ifft2(spectrum * kernel))[PADDING:-PADDING, PADDING:-PADDING]

    return filtered(gain), filtered(gain * -1j * freq_x / freq), filtered(gain * -1j * freq_y / freq)


def stripe_direction(odd_x: np.ndarray, odd_y: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The direction across the stripes (up to its sign) and how clearly there is one."""
    xx, yy, xy = (gaussian_blur(a * b, 3) for a, b in ((odd_x, odd_x), (odd_y, odd_y), (odd_x, odd_y)))
    angle = 0.5 * np.arctan2(2 * xy, xx - yy)
    clarity = np.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-9)
    return np.cos(angle), np.sin(angle), clarity


def count_stripes(phase_parts: tuple[np.ndarray, ...], direction: tuple[np.ndarray, np.ndarray],
                  reliability: np.ndarray, start: tuple[int, int], start_number: float) -> np.ndarray:
    """Numbers every point's stripe, spreading out from the start, most reliable points first."""
    even, odd_x, odd_y = phase_parts
    across_x, across_y = direction
    size = even.shape[0]
    number = np.zeros((size, size))
    phase = np.zeros((size, size))
    facing_x = np.zeros((size, size))
    facing_y = np.zeros((size, size))
    done = np.zeros((size, size), bool)

    def settle(y: int, x: int, sign: float) -> None:
        facing_x[y, x], facing_y[y, x] = sign * across_x[y, x], sign * across_y[y, x]
        phase[y, x] = np.arctan2(odd_x[y, x] * facing_x[y, x] + odd_y[y, x] * facing_y[y, x], even[y, x])
        done[y, x] = True

    # at the start the numbers grow rightwards, like the formula's
    settle(*start, 1.0 if across_x[start] > 0 else -1.0)
    turns = phase[start] / (2 * np.pi)
    number[start] = np.round(start_number - 0.5 - turns) + 0.5 + turns

    queue: list[tuple[float, int, int, int, int]] = []
    y, x = start
    while True:
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < size and 0 <= nx < size and not done[ny, nx]:
                heapq.heappush(queue, (-reliability[ny, nx], ny, nx, y, x))
        while queue and done[queue[0][1], queue[0][2]]:
            heapq.heappop(queue)
        if not queue:
            return number
        _, y, x, py, px = heapq.heappop(queue)
        same_way = across_x[y, x] * facing_x[py, px] + across_y[y, x] * facing_y[py, px] >= 0
        settle(y, x, 1.0 if same_way else -1.0)
        step = (phase[y, x] - phase[py, px] + np.pi) % (2 * np.pi) - np.pi
        number[y, x] = number[py, px] + step / (2 * np.pi)


def trace(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Returns each point's stripe number minus the formula's, the same smoothed (to carry on
    beyond the square), and how much finer than usual the stripes are there."""
    size = rgb.shape[0]
    luma = rgb @ np.array([0.299, 0.587, 0.114])
    objects = objects_mask(rgb)

    # under the objects, the liquid's average brightness, so their edges don't ring
    liquid = (~objects).astype(float)
    luma = np.where(objects, smooth_fill(luma, liquid, 8), luma)

    padded = np.pad(luma, PADDING, mode="reflect")
    spectrum = np.fft.fft2(padded - padded.mean())
    freq_y = np.fft.fftfreq(padded.shape[0])[:, None]
    freq_x = np.fft.fftfreq(padded.shape[1])[None, :]

    even, odd_x, odd_y = band(spectrum, freq_x, freq_y, STRIPE_PERIOD)
    amplitude = np.sqrt(even ** 2 + odd_x ** 2 + odd_y ** 2) + 1e-9
    across_x, across_y, clarity = stripe_direction(odd_x, odd_y)
    strength = amplitude / np.percentile(amplitude[~objects], 75)
    reliability = clarity * np.minimum(strength, 1) * liquid

    v, u = (np.mgrid[0:size, 0:size] + 0.5) / size
    formula = DENSITY * (u - VANISHING_POINT[0]) / (v - VANISHING_POINT[1]) + OFFSET
    start = (int(START[1] * size), int(START[0] * size))
    number = count_stripes((even, odd_x, odd_y), (across_x, across_y), reliability, start, formula[start])

    shift = number - formula
    trust = np.clip(gaussian_blur(ramp(clarity, 0.2, 0.4) * ramp(strength, 0.08, 0.2) * liquid, 2), 0, 1)
    smooth = smooth_fill(shift, trust, FILL_SMOOTHING)
    shift = trust * shift + (1 - trust) * smooth

    fine = band(spectrum, freq_x, freq_y, FINE_PERIOD)
    fine_amplitude = np.sqrt(sum(part ** 2 for part in fine))
    share = gaussian_blur(fine_amplitude, 3) / (gaussian_blur(fine_amplitude, 3) + gaussian_blur(amplitude, 3))
    fineness = ramp(share, 0.3, 0.6)
    return shift, smooth, fineness


def halved(image: np.ndarray) -> np.ndarray:
    size = image.shape[0] // 2 * 2
    return image[:size, :size].reshape(size // 2, 2, size // 2, 2).mean(axis=(1, 3))


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit("usage: trace-cover.py cover.jpg out.js")
    cover = Image.open(sys.argv[1]).convert("RGB")
    size = min(cover.size)
    rgb = np.asarray(cover.resize((size, size), Image.LANCZOS), dtype=float) / 255
    # the stripe numbers change smoothly, so half the cover's resolution is plenty
    channels = np.dstack([halved(channel) for channel in trace(rgb)])
    data = base64.b64encode(channels.astype("<f2").tobytes()).decode()
    with open(sys.argv[2], "w") as out:
        out.write("const TRACED_SWIRLS = {\n")
        out.write(f"  vanishingPoint: [{VANISHING_POINT[0]}, {VANISHING_POINT[1]}],\n")
        out.write(f"  density: {DENSITY},\n")
        out.write(f"  size: {channels.shape[0]},\n")
        out.write("  // per point: stripe number minus the formula's, the same smoothed, fineness (16-bit floats)\n")
        out.write(f'  data: "{data}",\n')
        out.write("};\n")
    print(f"wrote {sys.argv[2]}")


if __name__ == "__main__":
    main()
