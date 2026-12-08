"""Builds every logo, favicon and app icon from frontend/public/livana-logo.jpg.

Replace that file with a larger copy of the same logo and run again (needs Python with Pillow):
    python3 frontend/scripts/make-brand-assets.py
"""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'
SOURCE = PUBLIC / 'livana-logo.jpg'

GOLD = (176, 139, 50)
RING = (153, 148, 78)
INK = (45, 45, 48)
INK_ON_DARK = (244, 240, 230)
FILL = (240, 239, 234)

# Everything inside this oval (as fractions of the picture) is the building or the name; outside it is the ring.
INNER_CENTRE = (0.504, 0.505)
INNER_RADII = (0.422 * 0.945, 0.421 * 0.945)
# Inside the oval: the building sits above this height, the name below it.
SPLIT = 0.600


def threshold(channel, limit):
    """White where the picture is darker than the limit."""
    return channel.point(lambda v: 255 if v < limit else 0)


def layers():
    """Returns one clean black-and-white mask per colour, at a large working size."""
    source = Image.open(SOURCE).convert('RGB')
    scale = max(1, round(2600 / source.width))
    big = source.resize((source.width * scale, source.height * scale), Image.BICUBIC)
    big = big.filter(ImageFilter.GaussianBlur(scale * 0.35))
    red, _, blue = big.split()
    luma = big.convert('L')
    width, height = big.size

    def smooth(mask):
        # Rounds away the stair steps left by enlarging a small picture.
        return mask.filter(ImageFilter.GaussianBlur(scale * 0.45)).point(lambda v: 255 if v > 127 else 0)

    cx, cy = INNER_CENTRE[0] * width, INNER_CENTRE[1] * height
    rx, ry = INNER_RADII[0] * width, INNER_RADII[1] * height
    inner = Image.new('L', big.size, 0)
    ImageDraw.Draw(inner).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=255)
    upper = Image.new('L', big.size, 0)
    upper.paste(255, (0, 0, width, int(SPLIT * height)))
    building_area = ImageChops.multiply(inner, upper)
    name_area = ImageChops.subtract(inner, upper)

    ring = ImageChops.multiply(smooth(threshold(luma, 205)), ImageChops.invert(inner))
    # The name is near-black and has no colour of its own.
    grey = threshold(ImageChops.difference(red, blue), 45)
    name = ImageChops.multiply(ImageChops.multiply(smooth(threshold(luma, 160)), grey), name_area)
    gold = ImageChops.multiply(smooth(threshold(luma, 188)), building_area)

    # Whatever the gold outline encloses gets the pale fill.
    padded = Image.new('L', (width + 2, height + 2), 0)
    padded.paste(gold, (1, 1))
    ImageDraw.floodfill(padded, (0, 0), 128)
    enclosed = padded.point(lambda v: 255 if v == 0 else 0).crop((1, 1, width + 1, height + 1))
    # Grow the fill under the gold edge so no pale seam shows between them.
    fill = enclosed.filter(ImageFilter.MaxFilter(5))
    return {'fill': fill, 'ring': ring, 'gold': gold, 'name': name}


def compose(masks, names, name_colour=INK):
    size = masks['gold'].size
    image = Image.new('RGBA', size, (0, 0, 0, 0))
    colours = {'fill': FILL, 'ring': RING, 'gold': GOLD, 'name': name_colour}
    for key in names:
        mask = masks[key]
        layer = Image.new('RGBA', size, colours[key] + (0,))
        layer.putalpha(mask)
        image = Image.alpha_composite(image, layer)
    return image


def resize(image, size):
    # Premultiplied resize keeps dark fringes away from transparent edges.
    return image.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')


def square(image, side, coverage, background=None):
    cropped = image.crop(image.getbbox())
    ratio = side * coverage / max(cropped.size)
    scaled = resize(cropped, (round(cropped.width * ratio), round(cropped.height * ratio)))
    canvas = Image.new('RGBA', (side, side), (background + (255,)) if background else (0, 0, 0, 0))
    canvas.alpha_composite(scaled, ((side - scaled.width) // 2, (side - scaled.height) // 2))
    return canvas


def native_icons(mark):
    """Icons and start-up pictures of the Android and iOS projects, if they exist."""
    white = (255, 255, 255)
    paper = (247, 248, 252)

    def splash(path):
        width, height = Image.open(path).size
        canvas = Image.new('RGB', (width, height), paper)
        centre = square(mark, round(min(width, height) * 0.34), 1.0)
        canvas.paste(centre, ((width - centre.width) // 2, (height - centre.height) // 2), centre)
        canvas.save(path, optimize=True)

    res = ROOT / 'android/app/src/main/res'
    for path in res.glob('mipmap-*/ic_launcher*.png'):
        side = Image.open(path).width
        if path.stem == 'ic_launcher_foreground':
            # Android draws this on the white background colour and cuts it to its own shape.
            square(mark, side, 0.52).save(path, optimize=True)
        elif path.stem == 'ic_launcher_round':
            icon = square(mark, side * 4, 0.64, white)
            circle = Image.new('L', icon.size, 0)
            ImageDraw.Draw(circle).ellipse((0, 0, icon.width - 1, icon.height - 1), fill=255)
            icon.putalpha(circle)
            resize(icon, (side, side)).save(path, optimize=True)
        else:
            square(mark, side, 0.72, white).convert('RGB').save(path, optimize=True)
    for path in res.glob('drawable*/splash.png'):
        splash(path)

    assets = ROOT / 'ios/App/App/Assets.xcassets'
    icon = assets / 'AppIcon.appiconset/AppIcon-512@2x.png'
    if icon.exists():
        square(mark, 1024, 0.70, white).convert('RGB').save(icon, optimize=True)
    for path in assets.glob('Splash.imageset/*.png'):
        splash(path)


def main():
    masks = layers()
    everything = ['ring', 'fill', 'gold', 'name']
    full = compose(masks, everything)
    full_dark = compose(masks, everything, INK_ON_DARK)
    mark = compose(masks, ['fill', 'gold'])

    square(full, 1024, 0.98).save(PUBLIC / 'livana-logo.png', optimize=True)
    square(full_dark, 1024, 0.98).save(PUBLIC / 'livana-logo-dark.png', optimize=True)
    square(mark, 512, 0.94).save(PUBLIC / 'livana-mark.png', optimize=True)

    square(mark, 64, 1.0).save(PUBLIC / 'favicon.png', optimize=True)
    square(mark, 256, 1.0).save(PUBLIC / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])

    white = (255, 255, 255)
    square(mark, 180, 0.74, white).convert('RGB').save(PUBLIC / 'apple-touch-icon.png', optimize=True)
    square(mark, 1024, 0.70, white).convert('RGB').save(PUBLIC / 'app-icon-1024.png', optimize=True)
    square(mark, 192, 0.70, white).convert('RGB').save(PUBLIC / 'app-icon-192.png', optimize=True)
    # "Maskable": phones may cut the corners, so the mark stays inside the middle circle.
    square(mark, 512, 0.58, white).convert('RGB').save(PUBLIC / 'app-icon-maskable-512.png', optimize=True)
    # The four icons the install manifest names: PNG only (an SVG icon leaves the installed app without a logo on Android).
    square(mark, 512, 0.70, white).convert('RGB').save(PUBLIC / 'icon-512.png', optimize=True)
    square(mark, 192, 0.70, white).convert('RGB').save(PUBLIC / 'icon-192.png', optimize=True)
    square(mark, 512, 0.58, white).convert('RGB').save(PUBLIC / 'icon-maskable-512.png', optimize=True)
    square(mark, 192, 0.58, white).convert('RGB').save(PUBLIC / 'icon-maskable-192.png', optimize=True)
    native_icons(mark)
    print('Brand files written to', PUBLIC)


if __name__ == '__main__':
    main()
