# OW yuz teksturasi: qovoqdagi bo'yoqni (qora "eyeliner", to'q sariq soya — RPM asl makiyaji) teri bilan almashtiradi va
# qovoq chekkasiga ingichka kiprik chizig'i chizadi. Yumuq ko'zda (eyeBlink=1) qovoq butun ko'rinadi — bo'yoq "smoky" dog'
# bo'lib chiqardi (fix-sleep-eyes, 2026-12-08). Faqat atlasdagi ow_col rasmi o'zgaradi (WebP qayta kodlanadi), geometriya,
# boshqa bufferView'lar va meshopt ma'lumoti bayt-bayt o'sha (faqat siljiydi).
#   python3 tools/assets/ow_lids.py public/models/ow/ow1.glb … [--preview <papka>] [--force]
# Qovoq geometriyasi: tools/assets/src/ow-lids.json (ow_lids_dump.cjs). GLB asset.extras.owLids belgisi — qayta ishlov yo'q.
# Kerak: python3, numpy, opencv (cv2), Pillow (WebP).
import io, json, os, struct, sys
import numpy as np, cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
GEO = json.load(open(os.path.join(HERE, "src", "ow-lids.json")))
VERSION = 2                # 2: ichki burchak (ko'z yoshi bezi pushti dog'i) ham teri soyasiga
SS = 4                     # rasterlash supersampling
DARK_K = 0.15              # bo'yoq: yorqinlik < teri × DARK_K (qosh ~0.35, soqol ~0.3 — tegilmaydi)
ORANGE_STRONG = 40         # kuchli to'q sariq bo'yoq: to'yinganlik > teri + 40
ORANGE_DS = 18             # bo'yoq: to'yinganlik > teri + ORANGE_DS va ton < 25° (to'q sariq soya va uning yoyilgan chegarasi)
LID_SHADE = 0.96           # qovoq terisi atrofdagidan biroz to'qroq
LASH_W = {"default": 1.4, "female": 2.0}   # kiprik chizig'i qalinligi (atlas px, 2048)
RIM_W = 3.0               # ichki chekka (ochiq ko'z kiprik qatori) eni, atlas px
LASH_K = 0.38              # kiprik rangi = teri × LASH_K
CORNER_R = (6.0, 4.5)      # ichki burchak dog'i yarim o'qlari (atlas px)
CORNER_K = 0.78            # ichki burchak — teri soyasi
LOWER_K = 0.72             # pastki qovoq chekkasi biroz to'qroq — chok o'rnida och "yaltiroq" chiziq bo'lmasin


def read_glb(path):
    b = open(path, "rb").read()
    n = struct.unpack_from("<I", b, 12)[0]
    j = json.loads(b[20:20 + n])
    off = 20 + n
    bl = struct.unpack_from("<I", b, off)[0]
    return j, b[off + 8: off + 8 + bl]


def write_glb(path, j, BIN):
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    BIN += b"\0" * ((4 - len(BIN) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(BIN)
    open(path, "wb").write(struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js
                           + struct.pack("<II", len(BIN), 0x004E4942) + BIN)


def replace_view(j, BIN, bvi, new):
    """bufferView bvi ma'lumotini almashtiradi; buffer 0 dagi keyingi hamma bo'laklar (oddiy va EXT_meshopt_compression) siljiydi."""
    pad4 = lambda L: L + (4 - L % 4) % 4
    bv = j["bufferViews"][bvi]
    o0, L0 = bv.get("byteOffset", 0), bv["byteLength"]
    assert o0 % 4 == 0 and bv.get("buffer", 0) == 0
    shift = pad4(len(new)) - pad4(L0)
    out = BIN[:o0] + new + b"\0" * (pad4(len(new)) - len(new)) + BIN[o0 + pad4(L0):]
    for i, v in enumerate(j["bufferViews"]):
        if i != bvi and v.get("buffer", 0) == 0 and v.get("byteOffset", 0) > o0:
            v["byteOffset"] += shift
        e = v.get("extensions", {}).get("EXT_meshopt_compression")
        if e and e.get("buffer", 0) == 0 and e.get("byteOffset", 0) > o0:
            e["byteOffset"] += shift
    bv["byteLength"] = len(new)
    j["buffers"][0]["byteLength"] = len(out)
    return out


def clean(img, female=False):
    """img: atlas RGB (H, W, 3) uint8 → tozalangan nusxa. Faqat ko'z atrofi o'zgaradi."""
    A = GEO["atlas"]
    H, W = img.shape[:2]
    k = W / A
    f = img.astype(np.float32)
    # ish oynasi: ikkala ko'z atrofi (UV px), ±70 px
    pts = np.array([p for t in GEO["upper"] for p in t]) * k
    x0, y0 = np.maximum(0, pts.min(0) - 70 * k).astype(int)
    x1, y1 = np.minimum([W, H], pts.max(0) + 70 * k).astype(int)
    sub = f[y0:y1, x0:x1].copy()
    h, w = sub.shape[:2]
    P = lambda q: np.round((np.array(q) * k - [x0, y0]) * SS).astype(np.int32)
    # 1) yuqori qovoq maskasi (geometriya)
    m = np.zeros((h * SS, w * SS), np.uint8)
    for t in GEO["upper"]:
        cv2.fillPoly(m, [P(t)], 255)
    lid = (cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA) > 40).astype(np.uint8)
    el = lambda a, b: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (a, b))
    zone = cv2.dilate(lid, el(31, 31))
    ring = cv2.dilate(zone, el(15, 15)) - zone
    lum = sub @ np.array([0.299, 0.587, 0.114], np.float32)
    hsv = cv2.cvtColor(sub.astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.float32)
    skin_l, skin_s = np.median(lum[ring > 0]), np.median(hsv[..., 1][ring > 0])
    skin = np.median(sub[ring > 0], 0)
    # 2) bo'yoq (rang bo'yicha) — qovoqqa tegib turgan bo'laklar (qanot uchi, pastki soya); qosh/soqol qolmaydi
    # gisterezis: kuchli bo'yoq (qora yoki to'q sariq) qovoqqa tegsa — urug'; uning yoyilgan chegarasi (kuchsiz) urug'ga ulansa qo'shiladi
    big = cv2.dilate(lid, el(121, 61)) > 0
    sat, hue = hsv[..., 1], hsv[..., 0]
    val, skin_v = hsv[..., 2], np.median(hsv[..., 2][ring > 0])
    orange = (hue < 25) & (val > skin_v * 0.75)            # to'q sariq bo'yoq yorug' (qosh/soqol jigarrangi to'q — tushmaydi)
    dark = (lum < skin_l * DARK_K) & big
    orng = (sat > skin_s + ORANGE_STRONG) & orange & big
    weak = (dark | orng | ((sat > skin_s + ORANGE_DS) & orange)) & big
    def grow(seed_ok, cand):
        n, lab = cv2.connectedComponents(cand.astype(np.uint8))
        keep = np.unique(lab[seed_ok & (lab > 0)])
        return np.isin(lab, keep) & cand
    # qora — faqat qovoqqa tegib turgani (yaqin qosh qora bo'lsa ham qoladi); to'q sariq — 7 px gacha tirqish bilan ham
    paint = grow(cv2.dilate(lid, el(3, 3)) > 0, dark) | grow(cv2.dilate(lid, el(15, 15)) > 0, orng)
    paint = grow(cv2.dilate(paint.astype(np.uint8), el(5, 5)) > 0, weak & ~(dark & ~paint))
    mask = cv2.dilate(lid, el(5, 5)) | cv2.dilate(paint.astype(np.uint8), el(9, 9))   # qovoq chegarasi tor — past qosh (OW2) tegilmasin
    # to'ldirish: faqat toza teri piksellaridan silliq (normallangan Gauss) — qosh/bo'yoq rangi oqib kirmaydi, yuz soyasi saqlanadi
    bad = cv2.dilate(((lum < skin_l * 0.45) | ((sat > skin_s + ORANGE_STRONG) & orange)).astype(np.uint8), el(5, 5))
    known = ((mask == 0) & (bad == 0)).astype(np.float32)
    def est(sg):
        num = cv2.GaussianBlur(sub * known[..., None], (0, 0), sg)
        den = cv2.GaussianBlur(known, (0, 0), sg)[..., None]
        return num / np.maximum(den, 1e-4), den
    fill, _ = est(24)
    for sg in (12, 6, 3):                                  # mayda shkala ustun — u yetmagan joyni yirikrog'i to'ldiradi
        e, den = est(sg)
        wgt = np.clip(den * 3, 0, 1)
        fill = fill * (1 - wgt) + e * wgt
    fm = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 1.8)[..., None]
    shade = 1 - (1 - LID_SHADE) * cv2.GaussianBlur(lid.astype(np.float32), (0, 0), 2.5)[..., None]   # to'qlik faqat qovoqda
    out = sub * (1 - fm) + fill * shade * fm
    # 3) kiprik chizig'i: yuqori chekka bo'ylab (chekkadan 0.8 px yuqorida), uchlari ingichka
    def poly(lines, width, dy):
        L = np.zeros((h * SS, w * SS), np.float32)
        for line in lines:
            q = np.array(line, np.float64)
            if len(q) < 2:
                continue
            if len(q) > 6:                                 # cho'qqilar zinapoyasi — silliqlash (5 nuqta)
                q[2:-2, 1] = np.convolve(q[:, 1], [1 / 5] * 5, "valid")
            q[:, 1] += dy
            nn = len(q)
            for i in range(nn - 1):
                wv = width * (0.45 + 0.55 * np.sin(np.pi * (i + 0.5) / (nn - 1)))
                cv2.line(L, tuple(P(q[i])), tuple(P(q[i + 1])), 1.0, max(1, int(round(SS * wv * k))), cv2.LINE_AA)
        return cv2.GaussianBlur(cv2.resize(L, (w, h), interpolation=cv2.INTER_AREA), (0, 0), 0.5)[..., None]
    lw = LASH_W["female" if female else "default"]
    lash = poly(GEO["upperMargin"], lw, -lw * 0.5 + 0.4)
    # qovoq chekkasining ichki (ko'zga burilgan) qalinligi: ochiq ko'zda yuqori kiprik qatori bo'lib ko'rinadi, yumuqda ichkariga
    # buklanadi (chok ortida) — aks holda ochiq ko'z atrofida och halqa qoladi
    rim = poly(GEO["upperMargin"], RIM_W, RIM_W * 0.5 + 0.2)
    lash = np.maximum(lash, rim)
    out = out * (1 - lash) + out * LASH_K * lash
    # pastki qovoq: chekka va uning ichki (ko'zga burilgan) qalinligi — asl teksturada och pushti, chok/ko'z ostida
    # to'q sariq yaltiroq chiziq bo'lib ko'rinardi
    low = np.maximum(poly(GEO["lowerMargin"], 3.0, 0.8), poly(GEO["lowerMargin"], RIM_W, -RIM_W * 0.5 - 0.2))
    out = out * (1 - low) + out * LOWER_K * low
    # 4) ichki burchak: yuqori va pastki chekka uchrashadigan joy (ko'z yoshi bezi — asl teksturada och pushti/to'q sariq) yumuq
    # ko'zda chok uchida yaltiroq dog' bo'lib qolardi — teri soyasi bilan to'ldiriladi
    corner = np.zeros((h * SS, w * SS), np.float32)
    for up, lo in zip(GEO["upperMargin"], GEO["lowerMargin"]):
        if not up or not lo:
            continue
        inner = 1 if abs(up[-1][0] - 256) < abs(up[0][0] - 256) else 0      # burunga yaqin uch
        a, b = np.array(up[-inner]), np.array(lo[-inner])
        c = (a + b) / 2 + [np.sign(256 - a[0]) * 1.5, 0]
        cv2.ellipse(corner, tuple(P(c)), (int(SS * k * CORNER_R[0]), int(SS * k * CORNER_R[1])), 0, 0, 360, 1.0, -1, cv2.LINE_AA)
    corner = cv2.GaussianBlur(cv2.resize(corner, (w, h), interpolation=cv2.INTER_AREA), (0, 0), 1.0)[..., None]
    out = out * (1 - corner) + fill * CORNER_K * corner
    res = img.copy()
    res[y0:y1, x0:x1] = np.clip(out + 0.5, 0, 255).astype(np.uint8)
    return res, (x0, y0, x1, y1)


def process(path, preview=None, force=False):
    j, BIN = read_glb(path)
    ex = j.setdefault("asset", {}).setdefault("extras", {})
    if ex.get("owLids") == VERSION and not force:
        print(path, "allaqachon tozalangan (owLids)", file=sys.stderr)
        return
    im = next(i for i in j["images"] if i.get("name") == "ow_col")
    bvi = im["bufferView"]
    bv = j["bufferViews"][bvi]
    o = bv.get("byteOffset", 0)
    src = Image.open(io.BytesIO(BIN[o:o + bv["byteLength"]])).convert("RGB")
    female = "ow6" in os.path.basename(path)
    arr, box = clean(np.array(src), female)
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "WEBP", quality=92, method=6)
    BIN = replace_view(j, BIN, bvi, buf.getvalue())
    ex["owLids"] = VERSION
    write_glb(path, j, BIN)
    print(path, "ow_col", bv["byteLength"], "B, oyna", box)
    if preview:
        os.makedirs(preview, exist_ok=True)
        x0, y0, x1, y1 = box
        a, b = np.array(src)[y0:y1, x0:x1], arr[y0:y1, x0:x1]
        row = np.concatenate([a, b], 0)
        Image.fromarray(row).resize((row.shape[1] * 3, row.shape[0] * 3), Image.NEAREST).save(
            os.path.join(preview, os.path.basename(path).replace(".glb", "-lids.png")))


if __name__ == "__main__":
    args = sys.argv[1:]
    prev = args[args.index("--preview") + 1] if "--preview" in args else None
    force = "--force" in args
    files = [a for a in args if a.endswith(".glb")]
    if not files:
        print(__doc__ or "kerak: <ow*.glb> …", file=sys.stderr)
        sys.exit(2)
    for f in files:
        process(f, prev, force)
