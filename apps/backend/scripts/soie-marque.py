"""La soie du logo « Le sillage » : produit assets/marque/soie-jour.png (et l'ancienne soie de nuit).

⚠️ Depuis le 2026-12-27, soie-nuit.png n'est PLUS cette soie : c'est l'eau de l'accueil, tout autour du « S » (fondateur :
« Icône 1 »). Elle vient d'une image du film de nuit (apps/mobile/assets/marque/eau, l'accueil une fois calme), agrandie pour
que son « S » prenne exactement la place de celui du logo ; ses couleurs sont celles de « nuit » ci-dessous, et la place de la
lettre est remplie avec l'eau qui l'entoure. Ce script ne l'écrase donc plus : la nuit, il demande où écrire (--sortie).

Dessin validé par le fondateur le 2026-12-23 : le « S » file sur une soie, et la
soie se plisse derrière lui. L'étoffe est une vraie surface, éclairée par un
moteur de rendu (Blender, gratuit). Le « S » n'est PAS sur ces images : il reste
un tracé net, posé dessus par scripts/images-marque.ts. Il compte seulement ici
pour la forme des plis et pour l'ombre qu'il porte sur l'étoffe.

À relancer uniquement pour CHANGER la soie : les deux images sont dans le dépôt,
ni l'app, ni le serveur, ni les tests ne lancent ce fichier. Dans un dossier à
part, hors du dépôt (Python 3.13) :

    uv venv --python 3.13 blender
    uv pip install --python blender/bin/python bpy==5.2.6 scipy pillow
    blender/bin/python <dépôt>/apps/backend/scripts/soie-marque.py jour
    blender/bin/python <dépôt>/apps/backend/scripts/soie-marque.py nuit --sortie=ancienne-nuit.png

puis `pnpm --filter backend images-marque`. Compter quelques minutes par image.
Options : --pixels=2048 --echantillons=64 --sortie=chemin.png
"""
import math
import re
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt
from scipy.ndimage import gaussian_filter as flou
from scipy.signal import fftconvolve

RACINE = Path(__file__).resolve().parents[2]
NUIT = sys.argv[1:2] == ["nuit"]
if sys.argv[1:2] not in (["jour"], ["nuit"]):
    sys.exit("Préciser « jour » ou « nuit ».")
OPTIONS = dict(a[2:].split("=", 1) for a in sys.argv[2:])
if NUIT and "sortie" not in OPTIONS:
    sys.exit("La nuit, préciser --sortie=chemin.png : soie-nuit.png est maintenant l'eau de l'icône.")
PIXELS = int(OPTIONS.get("pixels", 2048))
ECHANTILLONS = int(OPTIONS.get("echantillons", 64))
SORTIE = Path(OPTIONS.get("sortie", RACINE / f"backend/assets/marque/soie-{'nuit' if NUIT else 'jour'}.png"))
N = 1024  # le dessin, comme dans images-marque.ts
U = 0.01  # une unité du dessin dans la scène
# Le « S » est au centre exact de l'image (fondateur, 2026-12-24). Les plis validés la veille ont été dessinés autour
# d'un « S » posé 50 unités plus à gauche et 6 plus haut : ils sont calculés là, à l'identique, puis le cadre se décale.
CADRE = (50, 6)
RAB = 64  # l'étoffe dépasse le dessin d'autant, pour remplir le cadre décalé

# Couleurs posées sur la lumière de l'étoffe, du plus sombre au plus clair. « repos » : la soie sans pli,
# exactement le fond du logo (LOGO.jour.fond et LOGO.nuit.fond d'images-marque.ts).
TEINTES = {
    "jour": lambda r: [(0, "5A2F18"), (r * 0.5, "8A5230"), (r * 0.76, "BE8A5C"), (r * 0.93, "E4CDA8"), (r, "EFE4CB"), (r + 0.18, "F9F1DF"), (1.2, "FFFDF6")],
    "nuit": lambda r: [(0, "060605"), (r, "0F0F0E"), (r + 0.09, "1B1714"), (r + 0.22, "5E3A24"), (r + 0.40, "B98558"), (r + 0.56, "DDB78C"), (r + 0.72, "F6E3C2"), (1.2, "FFF6E4")],
}


def contour_du_s(pas=14):
    """Le « S » exact du logo, lu dans l'icône : une suite de points, en unités du dessin."""
    svg = next((RACINE / "mobile/assets/marque/Spotto.icon/Assets").glob("S-*.svg")).read_text()
    tx, ty, kx, ky = map(float, re.search(r'translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+) ([-\d.]+)\)', svg).groups())
    jetons = re.findall(r"[MLQZ]|-?\d+\.?\d*", re.search(r' d="([^"]+)"', svg).group(1))
    points, i, ici, commande = [], 0, None, ""
    pose = lambda x, y: (tx + kx * x, ty + ky * y)
    while i < len(jetons):
        if jetons[i] in "MLQZ":
            commande = jetons[i]
            i += 1
            if commande == "Z":
                continue
        if commande in "ML":
            ici = (float(jetons[i]), float(jetons[i + 1]))
            i += 2
            points.append(pose(*ici))
        else:
            a, b = (float(jetons[i]), float(jetons[i + 1])), (float(jetons[i + 2]), float(jetons[i + 3]))
            i += 4
            for k in range(1, pas + 1):
                t = k / pas
                points.append(pose(*[(1 - t) ** 2 * ici[c] + 2 * t * (1 - t) * a[c] + t * t * b[c] for c in (0, 1)]))
            ici = b
    if math.dist(points[0], points[-1]) < 1e-6:
        points.pop()
    return points


def masque(points, cote):
    grand = Image.new("L", (cote * 2, cote * 2), 0)
    ImageDraw.Draw(grand).polygon([(x * cote * 2 / N, y * cote * 2 / N) for x, y in points], fill=255)
    return np.asarray(grand.resize((cote, cote), Image.Resampling.BOX), np.float32) / 255


def plis(points):
    """La hauteur de l'étoffe en chaque point du dessin."""
    plein = Image.new("L", (N * 2, N * 2), 0)
    ImageDraw.Draw(plein).polygon([(x * 2, y * 2) for x, y in points], fill=255)
    s = (np.asarray(plein) > 127)[::2, ::2]
    net = distance_transform_edt(~s).astype(np.float32)
    # Distance au « S » sans arête là où deux plis se rejoignent.
    r = np.arange(-600, 601)
    noyau = np.exp(-np.hypot(*np.meshgrid(r, r)) / 27)
    doux = -27 * np.log(np.clip(fftconvolve(np.pad(s.astype(np.float64), 300), noyau, mode="same")[300:-300, 300:-300], 1e-15, None))
    doux -= np.median(doux[(net > 0) & (net < 3)])
    k = np.clip(net / 45, 0, 1)
    k = k * k * (3 - 2 * k)
    d = net * (1 - k) + doux * k
    yy, xx = np.mgrid[0:N, 0:N]
    # Les plis naissent dans le sillage : à droite et un peu en bas, comme l'ombre d'avant.
    gy, gx = np.gradient(flou(net, 5))
    sillage = flou(np.clip((gx * 0.94 + gy * 0.34) / (np.hypot(gx, gy) + 1e-6), 0, 1) ** 0.7, 12)
    hasard = np.random.default_rng(5)

    def nappe(sx, sy):
        z = flou(hasard.normal(0, 1, (N, N)), (sy, sx))
        return z / z.std()

    # Des plis tirés à la main : jamais tout à fait parallèles, jamais tous de la même force.
    phase = 2 * np.pi * ((d + nappe(70, 60) * 3.2 * np.clip(d / 60, 0, 1)) / 33) ** 0.90
    force = np.clip(1 + 0.38 * nappe(80, 45), 0.25, 1.9)
    h = (np.cos(phase) * 0.5 + 0.5) ** 1.7 * np.exp(-d / 115) * sillage * force * 0.21 * np.clip(d / 12, 0, 1)
    h += (np.cos(phase * 0.37 + nappe(120, 90) * 0.8) * 0.5 + 0.5) * np.exp(-d / 220) * sillage * 0.16 * np.clip(d / 60, 0, 1)
    # Sous le pied du « S », l'étoffe reste calme.
    h *= flou(1 - 0.95 * np.exp(-(((xx - 300) / 120.0) ** 4)) * np.clip((yy - 800) / 24, 0, 1), 8)
    return flou(h, 1.6) + nappe(130, 60) * 0.02


def matiere(nom):
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    return m, m.node_tree.nodes["Principled BSDF"].inputs


def scene(points, hauteur):
    s = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = ECHANTILLONS
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 10
    s.render.resolution_x = s.render.resolution_y = PIXELS
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGB"
    s.render.image_settings.color_depth = "16"
    s.view_settings.view_transform = "Standard"
    pose = s.collection.objects.link

    camera = bpy.data.cameras.new("camera")
    camera.type, camera.ortho_scale, camera.clip_end = "ORTHO", N * U, 200
    s.camera = bpy.data.objects.new("camera", camera)
    s.camera.location = (-CADRE[0] * U, CADRE[1] * U, 50)
    pose(s.camera)

    q = np.pad(hauteur, RAB, mode="reflect")[::2, ::2]
    c = q.shape[0]
    yy, xx = np.mgrid[-RAB : N + RAB, -RAB : N + RAB][:, ::2, ::2]
    sommets = np.stack([(xx - N / 2) * U * 1.02, (N / 2 - yy) * U * 1.02, q], -1).reshape(-1, 3)
    i = np.arange(c * c).reshape(c, c)
    faces = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)
    soie = bpy.data.meshes.new("soie")
    soie.from_pydata(sommets.tolist(), [], faces.tolist())
    soie.shade_smooth()
    m, e = matiere("soie")
    e["Base Color"].default_value, e["Metallic"].default_value, e["Roughness"].default_value = (0.3, 0.3, 0.3, 1), 0.6, 0.34
    soie.materials.append(m)
    etoffe = bpy.data.objects.new("soie", soie)
    etoffe.location = (0, 0, -0.30)
    pose(etoffe)

    # Le « S » : invisible à l'image, il porte seulement son ombre et son reflet.
    trace = bpy.data.curves.new("s", "CURVE")
    trace.dimensions, trace.fill_mode, trace.extrude, trace.bevel_depth, trace.offset, trace.bevel_resolution = "2D", "BOTH", 0.078, 0.022, -0.022, 5
    ligne = trace.splines.new("POLY")
    ligne.points.add(len(points) - 1)
    for p, (x, y) in zip(ligne.points, points):
        p.co = ((x - N / 2) * U, (N / 2 - y) * U, 0, 1)
    ligne.use_cyclic_u = True
    m, e = matiere("s")
    e["Base Color"].default_value = (0.86, 0.76, 0.56, 1) if NUIT else (0.004, 0.004, 0.003, 1)
    trace.materials.append(m)
    lettre = bpy.data.objects.new("s", trace)
    lettre.location, lettre.visible_camera = (0, 0, -0.1), False
    pose(lettre)

    s.world = bpy.data.worlds.new("monde")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.05 if NUIT else 0.16
    lampes = [((12, 2.5, 5), 2.4, 9, 900), ((-8, 9, 6), 3, 3, 160)] if NUIT else [((12, 2.5, 5), 2.6, 9, 620), ((-8, 9, 10), 6, 6, 520)]
    for lieu, large, haut, puissance in lampes:
        l = bpy.data.lights.new("lampe", "AREA")
        l.shape, l.size, l.size_y, l.energy = "RECTANGLE", large, haut, puissance
        o = bpy.data.objects.new("lampe", l)
        o.location, o.rotation_euler = lieu, (-Vector(lieu)).to_track_quat("-Z", "Y").to_euler()
        pose(o)


def rendu():
    """La lumière reçue par l'étoffe, de 0 à 1 et plus, en gris."""
    with tempfile.TemporaryDirectory() as dossier:
        chemin = str(Path(dossier) / "soie.png")
        bpy.context.scene.render.filepath = chemin
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(chemin)
        image.colorspace_settings.name = "Non-Color"
        valeurs = np.empty(PIXELS * PIXELS * 4, np.float32)
        image.pixels.foreach_get(valeurs)
    return valeurs.reshape(PIXELS, PIXELS, 4)[::-1, :, 0].copy()


def couleur(lumiere, s):
    if not NUIT:  # le fond garde le même ivoire d'un coin à l'autre
        hors = 1 - s
        large = flou(lumiere * hors, 0.17 * PIXELS) / (flou(hors, 0.17 * PIXELS) + 1e-3)
        lumiere = lumiere - (large - np.median(large)) * 0.85
    gauche = CADRE[0] * PIXELS // N  # la même étoffe au repos qu'avant le recadrage : les couleurs ne bougent pas
    repos = float(np.median(lumiere[int(PIXELS * 0.3) : int(PIXELS * 0.7), gauche : gauche + int(PIXELS * 0.12)]))
    arrets = TEINTES["nuit" if NUIT else "jour"](repos)
    reperes = [a for a, _ in arrets]
    lin = lambda v: np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
    image = np.stack([lin(np.interp(lumiere, reperes, [int(h[c : c + 2], 16) / 255 for _, h in arrets])) for c in (0, 2, 4)], -1)
    f = PIXELS // N
    image = image.reshape(N, f, N, f, 3).mean((1, 3))  # réduite en lumière réelle
    image = np.where(image <= 0.0031308, image * 12.92, 1.055 * np.clip(image, 1e-9, None) ** (1 / 2.4) - 0.055) * 255
    # Un grain d'un tiers de niveau, invisible : aucun palier dans les dégradés sombres.
    grain = np.random.default_rng(1).normal(0, 0.35, (N, N, 1))
    return np.clip(image + grain, 0, 255).round().astype(np.uint8)


if PIXELS % N:
    sys.exit("--pixels : un multiple de 1024.")
points = contour_du_s()
dessin = [(x - CADRE[0], y - CADRE[1]) for x, y in points]
scene(dessin, plis(dessin))
SORTIE.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray(couleur(rendu(), masque(points, PIXELS))).save(SORTIE, optimize=True)
print(f"Soie enregistrée : {SORTIE}")
