"""
Makes the iOS and Android app icons and launch screens from the source art,
so they can be regenerated whenever the art changes.

  python3 scripts/make-app-icons.py

Needs Pillow. Reads assets/icon.png (the 1024 px square app icon, edge to
edge) and the Polite Carrot carrot (assets/brand/polite-carrot-logo.png),
and writes:

  - the App Store icon (1024 px, no transparency, which Apple rejects);
  - Android's adaptive icon: the icon as the foreground layer, sized so the
    launcher's mask (which shows only the middle 72 of the layer's 108 dp)
    shows nearly all of it, on a background in the icon's own sky blue; plus square and round icons for Android 7, which has
    no adaptive icons;
  - the same adaptive layers and the web favicon in assets/, for the Expo
    config (app.config.ts);
  - the launch screens: the carrot on black, about 220 points wide on a
    phone, the same as the Expo build's splash, so it runs straight into the
    animated Polite Carrot intro (src/ui/BootScreen.tsx).
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ASSETS = os.path.join(ROOT, 'assets')
IOS = os.path.join(ROOT, 'ios/App/App/Assets.xcassets')
RES = os.path.join(ROOT, 'android/app/src/main/res')

DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
BLACK = (0, 0, 0)
# The sky at the top of the icon, behind the adaptive icon's foreground.
SKY = (47, 157, 245)
# How much of the adaptive icon's 108 dp layer the icon covers. The mask shows
# the middle 72 dp; 76 leaves a sliver of bleed for launchers that zoom it.
ADAPTIVE_ICON_DP = 76

# iOS shows Splash.imageset with "aspect fill": the square is scaled to the
# screen's height, so on a phone (about 852 points tall) a carrot this many
# pixels wide on the 2732 px square comes out about 220 points wide.
IOS_SPLASH = 2732
IOS_CARROT = 705
# Android centres splash_logo at its natural size: 220 dp.
ANDROID_CARROT_DP = 220


def art(name):
    return Image.open(os.path.join(ROOT, 'assets', name)).convert('RGBA')


def resized(img, size):
    return img.resize((size, size), Image.LANCZOS)


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)
    print('wrote', os.path.relpath(path, ROOT))


def masked(img, mask):
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def rounded(img, radius_fraction):
    size = img.size[0]
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * radius_fraction), fill=255)
    return masked(img, mask)


def round_(img):
    size = img.size[0]
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    return masked(img, mask)


def on_black(logo, canvas, logo_size):
    out = Image.new('RGB', (canvas, canvas), BLACK)
    l = resized(logo, logo_size)
    at = (canvas - logo_size) // 2
    out.paste(l, (at, at), l)
    return out


def adaptive_foreground(size):
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    inner = int(round(size * ADAPTIVE_ICON_DP / 108))
    at = (size - inner) // 2
    out.paste(resized(icon, inner), (at, at))
    return out


icon = art('icon.png')
carrot = art('brand/polite-carrot-logo.png')

# --- Expo config and web ----------------------------------------------------
save(adaptive_foreground(512), os.path.join(ASSETS, 'android-icon-foreground.png'))
save(Image.new('RGB', (512, 512), SKY), os.path.join(ASSETS, 'android-icon-background.png'))
save(resized(icon, 192), os.path.join(ASSETS, 'favicon.png'))

# --- iOS ------------------------------------------------------------------
save(resized(icon, 1024).convert('RGB'), os.path.join(IOS, 'AppIcon.appiconset/AppIcon-512@2x.png'))
splash = on_black(carrot, IOS_SPLASH, IOS_CARROT)
for name in ('splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'):
    save(splash, os.path.join(IOS, 'Splash.imageset', name))

# --- Android --------------------------------------------------------------
for density, scale in DENSITIES.items():
    folder = os.path.join(RES, 'mipmap-' + density)
    legacy = int(round(48 * scale))
    layer = int(round(108 * scale))
    save(rounded(resized(icon, legacy), 0.18), os.path.join(folder, 'ic_launcher.png'))
    save(round_(resized(icon, legacy)), os.path.join(folder, 'ic_launcher_round.png'))
    save(adaptive_foreground(layer), os.path.join(folder, 'ic_launcher_foreground.png'))
    save(Image.new('RGB', (layer, layer), SKY), os.path.join(folder, 'ic_launcher_background.png'))
    save(resized(carrot, int(round(ANDROID_CARROT_DP * scale))), os.path.join(RES, 'drawable-' + density, 'splash_logo.png'))
