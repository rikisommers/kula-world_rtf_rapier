"""Decals for the drop crates (#30) and rations (#31): spray stencils, stickers,
shipping labels, packaging. Run: python3 make_decals.py (needs Pillow).
Everything is made up: no real brands or markings."""
import random
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

HERE = __file__.rsplit("/", 1)[0]
F = "/System/Library/Fonts/Supplemental/"
DIN = F + "DIN Condensed Bold.ttf"
NARROW = F + "Arial Narrow Bold.ttf"
COURIER = F + "Courier New Bold.ttf"
random.seed(7)


def font(path, size):
    return ImageFont.truetype(path, size)


def spray(mask, colour=(18, 18, 16), bleed=6, speckle=0.18):
    """Stencil spray: soft overspray round the shapes, speckle and drop-outs."""
    w, h = mask.size
    over = mask.filter(ImageFilter.GaussianBlur(bleed)).point(lambda v: int(v * 0.35))
    noise = Image.effect_noise((w, h), 90).point(lambda v: 255 if v > 128 - speckle * 300 else 0)
    core = ImageChops.multiply(mask, noise.filter(ImageFilter.GaussianBlur(0.6)))
    alpha = ImageChops.lighter(core, over)
    # worn patches: large soft holes
    holes = Image.new("L", (w, h), 255)
    d = ImageDraw.Draw(holes)
    for _ in range(int(w * h / 60000)):
        x, y, r = random.randint(0, w), random.randint(0, h), random.randint(10, 60)
        d.ellipse((x - r, y - r, x + r, y + r), fill=random.randint(60, 200))
    alpha = ImageChops.multiply(alpha, holes.filter(ImageFilter.GaussianBlur(18)))
    out = Image.new("RGBA", (w, h), (*colour, 0))
    out.putalpha(alpha)
    return out


def stencil_text(draw, xy, text, fnt, bridge=0.09):
    """Draw text, then cut horizontal stencil bridges through it."""
    draw.text(xy, text, font=fnt, fill=255)
    x0, y0, x1, y1 = draw.textbbox(xy, text, font=fnt)
    mid = (y0 + y1) // 2
    hb = max(2, int((y1 - y0) * bridge / 2))
    # a bridge in every other letter cell, like a cut stencil
    cw = (x1 - x0) / max(1, len(text))
    for i, ch in enumerate(text):
        if ch.strip() and i % 2 == 0:
            cx = x0 + cw * (i + 0.5)
            draw.rectangle((cx - 2, mid - hb, cx + 2, mid + hb), fill=0)


def stencil_panel(lines, size=(1024, 512), path=None):
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)
    y = 30
    for text, px in lines:
        f = font(DIN, px)
        tw = d.textlength(text, font=f)
        stencil_text(d, ((size[0] - tw) / 2, y), text, f)
        y += int(px * 1.08)
    spray(m).save(path)


def label(path):
    """A white shipping label: lines of text, a barcode, a box."""
    w, h = 800, 520
    im = Image.new("RGBA", (w, h), (238, 236, 226, 255))
    d = ImageDraw.Draw(im)
    d.rectangle((14, 14, w - 14, h - 14), outline=(20, 20, 20), width=5)
    d.line((14, 120, w - 14, 120), fill=(20, 20, 20), width=4)
    d.text((34, 30), "SUPPLY DROP  /  FIELD ISSUE", font=font(NARROW, 58), fill=(15, 15, 15))
    c = font(COURIER, 34)
    for i, t in enumerate(["NSN 1005-00-000-4217", "LOT KW-17-042   QTY 1", "CONSIGNEE: FORWARD UNIT 3", "HANDLE WITH CARE"]):
        d.text((34, 140 + i * 48), t, font=c, fill=(20, 20, 20))
    x = 34
    while x < w - 40:  # barcode
        bw = random.choice((3, 3, 5, 8))
        d.rectangle((x, 360, x + bw, 470), fill=(10, 10, 10))
        x += bw + random.choice((3, 4, 6))
    # scuffs and a coffee-ring stain
    grime = Image.effect_noise((w, h), 60).filter(ImageFilter.GaussianBlur(3)).point(lambda v: max(0, v - 120))
    im = Image.composite(Image.new("RGBA", (w, h), (120, 100, 70, 255)), im, grime.point(lambda v: int(v * 0.6)))
    d = ImageDraw.Draw(im)
    d.ellipse((560, 330, 760, 510), outline=(150, 115, 70, 120), width=7)
    im.save(path)


def arrows(path):
    m = Image.new("L", (512, 512), 0)
    d = ImageDraw.Draw(m)
    for x in (130, 382):
        d.polygon([(x, 60), (x - 90, 200), (x - 35, 200), (x - 35, 400), (x + 35, 400), (x + 35, 200), (x + 90, 200)], fill=255)
    d.text((256 - d.textlength("THIS SIDE UP", font=font(DIN, 70)) / 2, 420), "THIS SIDE UP", font=font(DIN, 70), fill=255)
    spray(m, bleed=5).save(path)


def hazard_diamond(path):
    """Orange transport diamond (made-up class marking), sticker with a peeling corner."""
    s = 512
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon([(s / 2, 8), (s - 8, s / 2), (s / 2, s - 8), (8, s / 2)], fill=(232, 120, 24, 255))
    d.polygon([(s / 2, 30), (s - 30, s / 2), (s / 2, s - 30), (30, s / 2)], outline=(20, 20, 20, 255), width=6)
    f = font(DIN, 120)
    d.text((s / 2 - d.textlength("1.4", font=f) / 2, 150), "1.4", font=f, fill=(15, 15, 15))
    d.text((s / 2 - d.textlength("S", font=font(DIN, 90)) / 2, 285), "S", font=font(DIN, 90), fill=(15, 15, 15))
    wear = Image.effect_noise((s, s), 70).filter(ImageFilter.GaussianBlur(2)).point(lambda v: 255 if v > 95 else 140)
    im.putalpha(ImageChops.multiply(im.getchannel("A"), wear))
    im.save(path)


def cig_pack(path):
    """Front of a made-up 1960s-style cigarette brand, 'Corsair' (no real brand)."""
    w, h = 600, 840
    im = Image.new("RGB", (w, h), (236, 228, 205))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w, 250), fill=(150, 22, 26))
    d.polygon([(0, 250), (w, 250), (w, 330), (w / 2, 410), (0, 330)], fill=(150, 22, 26))
    d.ellipse((w / 2 - 120, 300, w / 2 + 120, 540), fill=(236, 228, 205), outline=(150, 22, 26), width=10)
    f = font(F + "Copperplate.ttc", 120)
    d.text((w / 2 - d.textlength("CORSAIR", font=f) / 2, 70), "CORSAIR", font=f, fill=(240, 226, 190))
    d.text((w / 2 - d.textlength("FILTER TIPPED", font=font(NARROW, 44)) / 2, 200), "FILTER TIPPED", font=font(NARROW, 44), fill=(240, 226, 190))
    d.text((w / 2 - d.textlength("20", font=font(DIN, 140)) / 2, 350), "20", font=font(DIN, 140), fill=(150, 22, 26))
    d.text((w / 2 - d.textlength("CIGARETTES", font=font(NARROW, 50)) / 2, 600), "CIGARETTES", font=font(NARROW, 50), fill=(60, 30, 20))
    d.rectangle((40, 700, w - 40, 800), outline=(30, 30, 30), width=4)
    d.text((60, 715), "SMOKING SERIOUSLY HARMS", font=font(NARROW, 34), fill=(20, 20, 20))
    d.text((60, 755), "YOU AND OTHERS AROUND YOU", font=font(NARROW, 34), fill=(20, 20, 20))
    grime = Image.effect_noise((w, h), 50).filter(ImageFilter.GaussianBlur(4))
    im = Image.blend(im, Image.merge("RGB", [grime] * 3), 0.08)
    im.save(path)


def can_label(path):
    """Wrap-around tin label, made-up field ration brand."""
    w, h = 1600, 400
    im = Image.new("RGB", (w, h), (178, 40, 30))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 150, w, 250), fill=(226, 190, 82))
    for x in (40, 840):
        d.text((x, 30), "FIELD RATION", font=font(DIN, 110), fill=(245, 232, 200))
        d.text((x, 160), "PORK LUNCHEON MEAT 340 G", font=font(NARROW, 52), fill=(60, 25, 15))
        d.text((x, 270), "COOKED IN ITS OWN JUICES", font=font(NARROW, 48), fill=(245, 232, 200))
    im.save(path)


def pouch_print(path):
    w, h = 600, 760
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    lines = [("MEAL, READY", 90), ("FREEZE DRIED", 70), ("BEEF STEW", 110), ("WITH VEGETABLES", 54), ("ADD 250 ML WATER", 48), ("NET WT 120 G", 48)]
    y = 40
    for t, px in lines:
        f = font(DIN, px)
        d.text((w / 2 - d.textlength(t, font=f) / 2, y), t, font=f, fill=255)
        y += int(px * 1.25)
    out = Image.new("RGBA", (w, h), (12, 12, 10, 0))
    out.putalpha(m.filter(ImageFilter.GaussianBlur(0.7)))
    out.save(path)


def age(im, fade=0.18, stains=6, creases=3, seed=1):
    """Old paper: faded, stained, creased, rubbed through at the edges."""
    rnd = random.Random(seed)
    w, h = im.size
    im = im.convert("RGB")
    im = Image.blend(im, Image.new("RGB", (w, h), (214, 196, 160)), fade)  # sun-faded towards yellowed paper
    d = ImageDraw.Draw(im, "RGBA")
    for _ in range(stains):  # tea / grease rings
        x, y, r = rnd.randint(0, w), rnd.randint(0, h), rnd.randint(w // 14, w // 5)
        d.ellipse((x - r, y - r, x + r, y + r), outline=(90, 60, 25, 26), width=rnd.randint(2, 5))
        d.ellipse((x - r, y - r, x + r, y + r), fill=(110, 75, 30, 12))
    for _ in range(creases):  # folds: a light line with a dark shoulder
        if rnd.random() < 0.5:
            y = rnd.randint(h // 6, h - h // 6); pts = [(0, y), (w, y + rnd.randint(-40, 40))]
        else:
            x = rnd.randint(w // 6, w - w // 6); pts = [(x, 0), (x + rnd.randint(-40, 40), h)]
        d.line(pts, fill=(255, 245, 220, 70), width=3)
        d.line([(a + 3, b + 3) for a, b in pts], fill=(60, 40, 20, 50), width=3)
    grime = Image.effect_noise((w, h), 60).filter(ImageFilter.GaussianBlur(3))
    im = ImageChops.multiply(im, Image.merge("RGB", [grime.point(lambda v: 200 + v // 5)] * 3))
    # rubbed edges: ink worn off to bare board along the border
    edge = Image.new("L", (w, h), 0); ed = ImageDraw.Draw(edge)
    for k in range(18):
        ed.rectangle((k, k, w - 1 - k, h - 1 - k), outline=255 - k * 14)
    edge = ImageChops.multiply(edge, Image.effect_noise((w, h), 90).point(lambda v: 255 if v > 120 else 0)).filter(ImageFilter.GaussianBlur(1.5))
    im.paste(Image.new("RGB", (w, h), (196, 178, 140)), (0, 0), edge)
    return im


def gamel_pack(path, side_path):
    """Front of a made-up 1940s-style brand, 'Gamel'. Original art: a desert sun
    over dunes; deliberately not any real brand's artwork or lettering."""
    w, h = 600, 840
    tan, brown, cream, ink = (190, 150, 96), (98, 58, 28), (238, 222, 184), (52, 30, 14)
    im = Image.new("RGB", (w, h), tan)
    d = ImageDraw.Draw(im)
    d.rectangle((18, 18, w - 18, h - 18), outline=brown, width=10)
    d.rectangle((34, 34, w - 34, h - 34), outline=brown, width=3)
    # arched cartouche with the sun and dunes
    cx, top = w // 2, 150
    d.rounded_rectangle((90, top, w - 90, 560), radius=40, fill=cream, outline=brown, width=6)
    d.pieslice((90, top, w - 90, top + 240), 180, 360, fill=cream)
    sun_y = 380
    for i in range(24):  # rays
        a = 3.14159 * (i / 23)
        x0, y0 = cx + 70 * __import__("math").cos(a), sun_y - 70 * __import__("math").sin(a)
        x1, y1 = cx + 190 * __import__("math").cos(a), sun_y - 190 * __import__("math").sin(a)
        d.line((x0, y0, x1, y1), fill=(214, 150, 60), width=5)
    d.pieslice((cx - 62, sun_y - 62, cx + 62, sun_y + 62), 180, 360, fill=(200, 96, 34))
    d.polygon([(96, 470), (200, 418), (300, 450), (420, 404), (w - 96, 440), (w - 96, 555), (96, 555)], fill=(176, 128, 70))
    d.polygon([(96, 510), (240, 470), (380, 505), (w - 96, 478), (w - 96, 555), (96, 555)], fill=(146, 98, 48))
    # name and lines
    f = font(F + "Rockwell.ttc", 100)
    t = "GAMEL"; d.text((cx - d.textlength(t, font=f) / 2 + 4, 46), t, font=f, fill=ink)
    d.text((cx - d.textlength(t, font=f) / 2, 42), t, font=f, fill=cream)
    for t, fnt, y in (("FINE VIRGINIA BLEND", font(F + "BigCaslon.ttf", 40), 590), ("20 CIGARETTES", font(F + "Rockwell.ttc", 54), 650)):
        d.text((cx - d.textlength(t, font=fnt) / 2, y), t, font=fnt, fill=ink)
    d.rectangle((60, 730, w - 60, 800), outline=ink, width=3)
    t = "SMOKING KILLS"; fnt = font(NARROW, 46); d.text((cx - d.textlength(t, font=fnt) / 2, 740), t, font=fnt, fill=ink)
    age(im, fade=0.16, stains=5, creases=3, seed=11).save(path)
    # side panel: plain brown with a tax-stamp style strip
    sw, sh = 300, 840
    side = Image.new("RGB", (sw, sh), tan); sd = ImageDraw.Draw(side)
    sd.rectangle((10, 10, sw - 10, sh - 10), outline=brown, width=8)
    fnt = font(F + "Rockwell.ttc", 60)
    txt = Image.new("RGBA", (600, 100), (0, 0, 0, 0)); ImageDraw.Draw(txt).text((10, 10), "GAMEL", font=fnt, fill=ink)
    side.paste(txt.rotate(90, expand=True), (sw // 2 - 50, 200), txt.rotate(90, expand=True))
    age(side, fade=0.2, stains=2, creases=1, seed=12).save(side_path)


def drone_serial(path):
    """Small silver serial plate for the drone body."""
    w, h = 600, 220
    im = Image.new("RGBA", (w, h), (196, 198, 196, 255))
    d = ImageDraw.Draw(im)
    d.rectangle((6, 6, w - 6, h - 6), outline=(40, 40, 40), width=4)
    d.text((24, 18), "UAS-4  RECON / RESUPPLY", font=font(NARROW, 44), fill=(25, 25, 25))
    d.text((24, 80), "SN 0417-KW   MFD 03/17", font=font(COURIER, 38), fill=(25, 25, 25))
    d.text((24, 140), "MAX PAYLOAD 2.5 KG", font=font(COURIER, 38), fill=(25, 25, 25))
    wear = Image.effect_noise((w, h), 50).filter(ImageFilter.GaussianBlur(1)).point(lambda v: 255 if v > 80 else 170)
    im.putalpha(ImageChops.multiply(im.getchannel("A"), wear))
    im.save(path)


def drone_warning(path):
    w, h = 640, 200
    im = Image.new("RGBA", (w, h), (226, 182, 20, 255))
    d = ImageDraw.Draw(im)
    d.rectangle((8, 8, w - 8, h - 8), outline=(15, 15, 15), width=8)
    d.polygon([(40, 160), (100, 40), (160, 160)], fill=(15, 15, 15))
    d.text((92, 70), "!", font=font(DIN, 90), fill=(226, 182, 20))
    d.text((190, 30), "CAUTION", font=font(DIN, 80), fill=(15, 15, 15))
    d.text((190, 112), "ROTATING BLADES", font=font(DIN, 56), fill=(15, 15, 15))
    wear = Image.effect_noise((w, h), 60).filter(ImageFilter.GaussianBlur(1.5)).point(lambda v: 255 if v > 85 else 120)
    im.putalpha(ImageChops.multiply(im.getchannel("A"), wear))
    im.save(path)


if __name__ == "__main__":
    drone_serial(f"{HERE}/sticker_drone_serial.png")
    drone_warning(f"{HERE}/sticker_drone_warning.png")
    stencil_panel([("CARTRIDGES 7.62 X 39", 120), ("1 440 ROUNDS", 110), ("LOT KW-17-042", 80)], path=f"{HERE}/stencil_ammo.png")
    stencil_panel([("RIFLE, 7.62 MM", 130), ("1 EA", 120), ("SER 042-1977", 80)], path=f"{HERE}/stencil_rifle.png")
    label(f"{HERE}/label_shipping.png")
    arrows(f"{HERE}/stencil_arrows.png")
    hazard_diamond(f"{HERE}/sticker_hazard.png")
    gamel_pack(f"{HERE}/pack_gamel.png", f"{HERE}/pack_gamel_side.png")
    can_label(f"{HERE}/label_can.png")
    age(Image.open(f"{HERE}/label_can.png"), fade=0.22, stains=7, creases=2, seed=21).save(f"{HERE}/label_can_aged.png")
    pouch_print(f"{HERE}/print_pouch.png")
    print("ok")
