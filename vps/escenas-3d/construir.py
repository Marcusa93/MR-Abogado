# Escena 3D de guía para los videos del universo «Escenario» (docs/contenidos/plan-constitucion.md, fase 3).
#
# Lee una descripción en JSON (la escribe la IA en MR System: _shared/escenas3d-core.ts, validada) y arma la escena
# con piezas conocidas: el lugar (paredes, piso, ventanas), objetos simples y la cámara con su recorrido. La IA nunca
# escribe Python: solo elige piezas y posiciones, así que no puede correr nada en la VPS.
#
# Saca dos cuadros en gris (inicio y final del movimiento de cámara) que después un modelo de imágenes viste con el
# estilo del universo y un modelo de video anima entre los dos: la escena fija el espacio, el encuadre y el recorrido.
#
#   /opt/blender/blender -b --factory-startup -noaudio -P construir.py -- escena.json salida/
#
# Sin placa de video: Cycles en CPU, pocas muestras y el limpiador de ruido.

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector

args = sys.argv[sys.argv.index("--") + 1:]
spec = json.loads(Path(args[0]).read_text())
salida = Path(args[1])
salida.mkdir(parents=True, exist_ok=True)

ANCHO_PX, ALTO_PX = 720, 1280  # 9:16, lo que pide el modelo de video
MUESTRAS = int(spec.get("muestras", 24))

# ── Escena limpia ────────────────────────────────────────────────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
escena = bpy.context.scene
escena.render.engine = "CYCLES"
escena.cycles.device = "CPU"
escena.cycles.samples = MUESTRAS
escena.cycles.use_denoising = True
escena.render.resolution_x = ANCHO_PX
escena.render.resolution_y = ALTO_PX
escena.render.image_settings.file_format = "PNG"
escena.view_settings.view_transform = "AgX"

# Materiales: gris arcilla y un acento (lo que el modelo de imágenes después cambia por el estilo).
def material(nombre, color, rugosidad=0.8, emision=0.0):
    m = bpy.data.materials.new(nombre)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rugosidad
    if emision:
        bsdf.inputs["Emission Color"].default_value = (*color, 1)
        bsdf.inputs["Emission Strength"].default_value = emision
    return m

ARCILLA = material("arcilla", (0.72, 0.71, 0.69))
OSCURO = material("oscuro", (0.32, 0.31, 0.30))
MADERA = material("madera", (0.55, 0.42, 0.30))
ACENTO = material("acento", (0.40, 0.67, 0.80))
VIDRIO = material("vidrio", (0.85, 0.90, 0.95), 0.05, 1.5)


def caja(nombre, centro, medidas, mat=ARCILLA, rot=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=centro, rotation=(0, 0, math.radians(rot)))
    o = bpy.context.object
    o.name = nombre
    o.scale = medidas
    o.data.materials.append(mat)
    return o


def cilindro(nombre, centro, radio, alto, mat=ARCILLA):
    bpy.ops.mesh.primitive_cylinder_add(radius=radio, depth=alto, location=centro, vertices=24)
    o = bpy.context.object
    o.name = nombre
    o.data.materials.append(mat)
    return o


# ── Lugar ────────────────────────────────────────────────────────────────────
ancho = float(spec.get("ancho", 8))
largo = float(spec.get("largo", 10))
alto = float(spec.get("alto", 3.4))
lugar = spec.get("lugar", "sala")

caja("piso", (0, 0, -0.05), (ancho, largo, 0.1), MADERA if lugar in ("tribunal", "oficina", "biblioteca") else ARCILLA)
if lugar != "obra":
    caja("pared_norte", (0, largo / 2, alto / 2), (ancho, 0.15, alto))
    caja("pared_oeste", (-ancho / 2, 0, alto / 2), (0.15, largo, alto))
    caja("pared_este", (ancho / 2, 0, alto / 2), (0.15, largo, alto))
    caja("techo", (0, 0, alto + 0.05), (ancho, largo, 0.1), OSCURO)

PAREDES = {
    "norte": (lambda d: (d, largo / 2 - 0.1), 0),
    "oeste": (lambda d: (-ancho / 2 + 0.1, d), 90),
    "este": (lambda d: (ancho / 2 - 0.1, d), -90),
}


def local(x, y, rot, dx, dy):
    """Punto (dx, dy) del objeto girado rot grados: -y es el frente (lo que mira al cuarto)."""
    v = Vector((dx, dy, 0))
    v.rotate(Euler((0, 0, math.radians(rot))))
    return x + v.x, y + v.y

# ── Objetos ──────────────────────────────────────────────────────────────────
def objeto(o):
    t = o.get("tipo")
    x, y = float(o.get("x", 0)), float(o.get("y", 0))
    rot = float(o.get("rot", 0))
    e = float(o.get("escala", 1))
    if t in ("cuadro", "ventana", "puerta", "estante") and o.get("pared") in PAREDES:
        pos, rot_pared = PAREDES[o["pared"]]
        x, y = pos(float(o.get("x", 0)))
        rot = rot_pared
    if t == "mesa":
        caja("mesa", (x, y, 0.75 * e), (1.8 * e, 0.9 * e, 0.06), MADERA, rot)
        for dx in (-0.8, 0.8):
            for dy in (-0.38, 0.38):
                v = Vector((dx * e, dy * e, 0)); v.rotate(Euler((0, 0, math.radians(rot))))
                caja("pata", (x + v.x, y + v.y, 0.37 * e), (0.06, 0.06, 0.74 * e), MADERA)
    elif t == "silla":
        caja("asiento", (x, y, 0.45 * e), (0.45 * e, 0.45 * e, 0.05), MADERA, rot)
        caja("respaldo", (*local(x, y, rot, 0, 0.21 * e), 0.75 * e), (0.45 * e, 0.04, 0.6 * e), MADERA, rot)
        for dx in (-0.19, 0.19):
            for dy in (-0.19, 0.19):
                caja("pata", (*local(x, y, rot, dx * e, dy * e), 0.215 * e), (0.04, 0.04, 0.43 * e), MADERA, rot)
    elif t == "banco":  # banco largo de tribunal o de espera
        caja("banco", (x, y, 0.45), (2.6 * e, 0.5, 0.08), MADERA, rot)
        caja("banco_resp", (*local(x, y, rot, 0, 0.25), 0.8), (2.6 * e, 0.06, 0.6), MADERA, rot)
        for lado in (-1.25, 1.25):  # laterales hasta el piso: si no, el banco parece flotar
            v = Vector((lado * e, 0, 0)); v.rotate(Euler((0, 0, math.radians(rot))))
            caja("banco_lado", (x + v.x, y + v.y, 0.4), (0.06, 0.5, 0.8), MADERA, rot)
    elif t == "estrado":
        caja("estrado", (x, y, 0.55), (3.2 * e, 1.2, 1.1), MADERA, rot)
    elif t == "estante":  # abierto al frente: fondo, laterales, cuatro tablas y libros de alturas distintas
        ancho_e, alto_e = 1.6 * e, 2.2 * e
        caja("estante_fondo", (*local(x, y, rot, 0, 0.17), alto_e / 2), (ancho_e, 0.06, alto_e), MADERA, rot)
        for lado in (-1, 1):
            caja("estante_lado", (*local(x, y, rot, lado * ancho_e / 2, 0), alto_e / 2), (0.05, 0.4, alto_e), MADERA, rot)
        paso = (alto_e - 0.1) / 4
        colores = (OSCURO, ACENTO, MADERA, OSCURO, ARCILLA)
        for k in range(5):
            caja("estante_tabla", (*local(x, y, rot, 0, 0), 0.03 + k * paso), (ancho_e, 0.4, 0.03), MADERA, rot)
            if k == 4:
                continue
            tramos = 5
            for j in range(tramos):
                alto_l = paso * (0.55 + 0.08 * ((j * 7 + k * 3) % 4))
                dx = -ancho_e / 2 + 0.05 + (j + 0.5) * (ancho_e - 0.1) / tramos
                caja("libros", (*local(x, y, rot, dx, 0.02), 0.045 + k * paso + alto_l / 2),
                     ((ancho_e - 0.1) / tramos * 0.92, 0.28, alto_l), colores[(j + k) % 5], rot)
    elif t == "cuadro":
        caja("marco", (x, y, float(o.get("z", 1.8))), (1.0 * e, 0.06, 1.3 * e), MADERA, rot)
        caja("lienzo", (x, y - 0.03 if rot == 0 else y, float(o.get("z", 1.8))), (0.85 * e, 0.07, 1.1 * e), ACENTO, rot)
    elif t == "ventana":
        caja("ventana", (x, y, 1.7), (1.4 * e, 0.2, 1.9 * e), VIDRIO, rot)
    elif t == "puerta":
        caja("puerta", (x, y, 1.05), (1.0 * e, 0.2, 2.1), OSCURO, rot)
    elif t == "columna":
        cilindro("columna", (x, y, alto / 2), 0.25 * e, alto)
    elif t == "papeles":
        for k in range(int(o.get("cantidad", 3))):
            caja("papel", (x + k * 0.05, y + k * 0.03, float(o.get("z", 0.79)) + k * 0.004), (0.21, 0.297, 0.004), ARCILLA, rot + k * 7)
    elif t == "lampara":
        cilindro("lampara", (x, y, float(o.get("z", 0.95))), 0.12, 0.3, ACENTO)
    elif t == "persona":  # maniquí sin cara: marca dónde va alguien y su altura
        cilindro("cuerpo", (x, y, 0.9 * e), 0.2 * e, 1.1 * e, OSCURO)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.13 * e, location=(x, y, 1.6 * e))
        bpy.context.object.data.materials.append(OSCURO)
    elif t == "grua":
        caja("torre", (x, y, 9), (0.6, 0.6, 18), OSCURO)
        caja("pluma", (x + 5, y, 17.6), (12, 0.4, 0.4), OSCURO)
    elif t == "edificio":
        caja("edificio", (x, y, float(o.get("pisos", 4)) * 1.6), (float(o.get("frente", 8)), 6, float(o.get("pisos", 4)) * 3.2), ARCILLA, rot)
    elif t == "caja":
        caja("caja", (x, y, 0.25 * e), (0.5 * e, 0.5 * e, 0.5 * e), ARCILLA, rot)


for o in spec.get("objetos", [])[:40]:
    objeto(o)

# ── Luz ──────────────────────────────────────────────────────────────────────
mundo = bpy.data.worlds.new("mundo")
escena.world = mundo
mundo.use_nodes = True
fondo = mundo.node_tree.nodes["Background"]
luz = spec.get("luz", "interior")
fondo.inputs["Color"].default_value = {"dia": (0.75, 0.82, 0.95, 1), "tarde": (0.95, 0.65, 0.45, 1)}.get(luz, (0.6, 0.6, 0.62, 1))
fondo.inputs["Strength"].default_value = 1.0 if lugar == "obra" else 0.35
bpy.ops.object.light_add(type="SUN", rotation=(math.radians(50), 0, math.radians(35 if luz != "tarde" else 75)))
bpy.context.object.data.energy = 3.0 if luz != "interior" else 1.5
if lugar != "obra":
    bpy.ops.object.light_add(type="AREA", location=(0, 0, alto - 0.2))
    bpy.context.object.data.energy = 400
    bpy.context.object.data.size = max(ancho, largo) * 0.6

# ── Cámara y recorrido ───────────────────────────────────────────────────────
cam = spec.get("camara", {})
bpy.ops.object.camera_add()
camara = bpy.context.object
escena.camera = camara
camara.data.lens = float(cam.get("lente", 28))
camara.data.sensor_width = 36


def apuntar(desde, hacia):
    camara.location = Vector(desde)
    camara.rotation_euler = (Vector(hacia) - Vector(desde)).to_track_quat("-Z", "Y").to_euler()


cuadros = {
    "inicio": (cam.get("desde", [0, -largo / 2 + 1, 1.6]), cam.get("hacia", [0, largo / 2, 1.4])),
    "final": (cam.get("hasta", cam.get("desde", [0, -largo / 2 + 1, 1.6])), cam.get("hacia_final", cam.get("hacia", [0, largo / 2, 1.4]))),
}
for nombre, (desde, hacia) in cuadros.items():
    apuntar(desde, hacia)
    escena.render.filepath = str(salida / f"{nombre}.png")
    bpy.ops.render.render(write_still=True)

print("ESCENA_LISTA", json.dumps({k: str(salida / f"{k}.png") for k in cuadros}))
