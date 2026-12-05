"""Traces the swirls of your copy of the cover into web/traced-swirls.js, which the coded cover
uses to draw its stripes exactly where the cover's are (in your own colours).

  tools/trace-cover.sh path/to/cover.jpg

What it measures, at every pixel of the cover's liquid:
  - where the point sits across its stripe (the middle of a stripe, its edge, or the gap),
    and which way the stripe's middle is, so the shader can shade each stripe like a tube;
  - how fine the stripes are there (stripes finer than a character are drawn as a soft
    mid-tone, the way they look on the cover);
  - whether it's liquid at all (the ball, red line, pool, tail and titles are drawn in code).

The stripes are found with a band-pass filter and its Riesz transform (the "monogenic signal",
a 2D version of finding a wave's phase): at a stripe's middle the filtered value is at its
peak, at the gap at its trough, and the Riesz transform points across the stripe.
"""

import base64
import io
import sys

import numpy as np
from PIL import Image

# where the code draws its own objects (fractions of the square), matching web/config.js
BALL_CENTRE = (0.542, 0.659)
BALL_SIZE = (0.1213, 0.1108)
BALL_WATERLINE = ([-1.0, -0.64, -0.3, 0.05, 0.15, 0.4, 0.66, 0.9, 1.0], [-0.05, 0.24, 0.33, 0.35, 0.5, 0.76, 0.83, 0.62, 0.3])

STRIPE_PERIOD = 10.0
BANDWIDTH = 0.5
FINE_PERIOD = 5.0
PADDING = 64


def gaussian_blur(image: np.ndarray, sigma: float) -> np.ndarray:
    size = image.shape[0]
    f = np.fft.fftfreq(size)
    kernel = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(image) * kernel))


def grow(mask: np.ndarray, pixels: int) -> np.ndarray:
    grown = mask.copy()
    for _ in range(pixels):
        grown |= np.roll(grown, 1, 0) | np.roll(grown, -1, 0) | np.roll(grown, 1, 1) | np.roll(grown, -1, 1)
    return grown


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


def trace(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    luma = rgb @ np.array([0.299, 0.587, 0.114])
    objects = objects_mask(rgb)

    # under the objects, the liquid's average brightness, so their edges don't ring
    liquid = (~objects).astype(float)
    average = gaussian_blur(luma * liquid, 8) / np.maximum(gaussian_blur(liquid, 8), 1e-3)
    luma = np.where(objects, average, luma)

    padded = np.pad(luma, PADDING, mode="reflect")
    spectrum = np.fft.fft2(padded - padded.mean())
    freq_y = np.fft.fftfreq(padded.shape[0])[:, None]
    freq_x = np.fft.fftfreq(padded.shape[1])[None, :]

    even, odd_x, odd_y = band(spectrum, freq_x, freq_y, STRIPE_PERIOD)
    amplitude = np.sqrt(even ** 2 + odd_x ** 2 + odd_y ** 2) + 1e-9
    field = np.dstack([even, odd_x, odd_y]) / amplitude[..., None]

    fine = band(spectrum, freq_x, freq_y, FINE_PERIOD)
    fine_amplitude = np.sqrt(sum(part ** 2 for part in fine))
    share = gaussian_blur(fine_amplitude, 3) / (gaussian_blur(fine_amplitude, 3) + gaussian_blur(amplitude, 3))
    fineness = np.clip((share - 0.3) / 0.3, 0, 1)

    weight = np.clip(1 - gaussian_blur(objects.astype(float), 2) * 1.5, 0, 1)
    return field, fineness, weight


def png_data_url(channels: np.ndarray) -> str:
    image = Image.fromarray(np.clip(np.rint(channels * 255), 0, 255).astype(np.uint8), "RGB")
    buffer = io.BytesIO()
    image.save(buffer, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit("usage: trace-cover.py cover.jpg out.js")
    cover = Image.open(sys.argv[1]).convert("RGB")
    size = min(cover.size)
    rgb = np.asarray(cover.resize((size, size), Image.LANCZOS), dtype=float) / 255
    field, fineness, weight = trace(rgb)
    extra = np.dstack([weight, fineness, np.zeros_like(weight)])
    with open(sys.argv[2], "w") as out:
        out.write("const TRACED_SWIRLS = {\n")
        out.write(f'  field: "{png_data_url(field * 0.5 + 0.5)}",\n')
        out.write(f'  extra: "{png_data_url(extra)}",\n')
        out.write("};\n")
    print(f"wrote {sys.argv[2]}")


if __name__ == "__main__":
    main()
