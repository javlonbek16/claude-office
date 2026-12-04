# Office Worker rol palitrasi tekshiruvi (CIELAB ΔE): python3 tools/assets/ow_palette_check.py
# Manba jadval public/src/scene/characters/ow-roles.js bilan bir xil bo'lishi kerak (shu skriptdan yaratilgan).
import itertools, json, math
ROLES = {
 # rol: (ko'ylak, shim, galstuk, poyabzal)
 "team-lead":          ("#2E4A7D", "#2B2F3A", "#8C2232", "#3A2418"),
 "system-architect":   ("#1F7A7A", "#4A4D55", "#D9B44A", "#17181B"),
 "backend-developer":  ("#2F6B3A", "#34465F", "#C9C2B0", "#17181B"),
 "frontend-developer": ("#6A4FB3", "#2B2F3A", "#E3C34F", "#17181B"),
 "qa-engineer":        ("#B0303F", "#2B2F3A", "#E8E2D6", "#3A2418"),
 "ui-ux-designer":     ("#B83A8A", "#3A3F4B", "#F2D7E6", "#17181B"),
 "technical-artist":   ("#2A8FB8", "#3A3F4B", "#F0A030", "#3A2418"),
 "project-manager":    ("#B5A222", "#2B2F3A", "#2E4A7D", "#3A2418"),
 "business-analyst":   ("#8CBBE8", "#55585F", "#2E4A7D", "#17181B"),
 "database-engineer":  ("#5B6470", "#1E1F23", "#C24A3A", "#17181B"),
 "database-architect": ("#6B2F5B", "#3A3F4B", "#D6C9A8", "#3A2418"),
 "security-engineer":  ("#1E2127", "#6B7078", "#B0303F", "#17181B"),
 "devops-engineer":    ("#7BA83A", "#34465F", "#2B2F3A", "#17181B"),
 "mobile-developer":   ("#E4572E", "#2B2F3A", "#2E4A7D", "#17181B"),
 "game-designer":      ("#E0E3E8", "#23304A", "#2FA58A", "#3A2418"),
 # ikkinchi nusxalar — o'sha oila, boshqa yorqinlik
 "frontend-developer-2": ("#A08BE0", "#3A3F4B", "#6A4FB3", "#17181B"),
 "backend-developer-2":  ("#7FB08A", "#2B2F3A", "#2F6B3A", "#17181B"),
 "technical-artist-2":   ("#1A5F7E", "#55585F", "#F0A030", "#3A2418"),
 "qa-engineer-2":        ("#E07A8C", "#2B2F3A", "#B0303F", "#17181B"),
 "system-architect-2":   ("#7CC4C0", "#3A3F4B", "#1F7A7A", "#17181B"),
}
SKINS = ["#e2b48f", "#f1c9a5", "#c68e5f", "#a8744f", "#f5d0b5", "#d39a6a"]   # OW_SKIN + looks.js SKINS
def lab(h):
    r, g, b = (int(h[i:i+2], 16) / 255 for i in (1, 3, 5))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = lin(r), lin(g), lin(b)
    x = (0.4124*r + 0.3576*g + 0.1805*b) / 0.95047; y = 0.2126*r + 0.7152*g + 0.0722*b; z = (0.0193*r + 0.1192*g + 0.9505*b) / 1.08883
    f = lambda t: t ** (1/3) if t > 0.008856 else 7.787*t + 16/116
    return (116*f(y) - 16, 500*(f(x) - f(y)), 200*(f(y) - f(z)))
de = lambda a, b: math.dist(lab(a), lab(b))
base = [r for r in ROLES if not r.endswith("-2")]
pairs = sorted(((de(ROLES[a][0], ROLES[b][0]), a, b) for a, b in itertools.combinations(ROLES, 2)))
print("ko'ylak min ΔE (hammasi):", [(round(d, 1), a, b) for d, a, b in pairs[:5]])
pb = sorted(((de(ROLES[a][0], ROLES[b][0]), a, b) for a, b in itertools.combinations(base, 2)))
print("ko'ylak min ΔE (15 asosiy):", [(round(d, 1), a, b) for d, a, b in pb[:3]])
sk = sorted(((min(de(ROLES[r][0], s) for s in SKINS), r) for r in ROLES))
print("teridan min ΔE:", [(round(d, 1), r) for d, r in sk[:4]])
cp = sorted(((de(ROLES[r][0], ROLES[r][1]), r) for r in ROLES))
print("ko'ylak↔shim min ΔE:", [(round(d, 1), r) for d, r in cp[:3]])

