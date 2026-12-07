# Mundo low-poly del universo «Escenario» (docs/contenidos/plan-constitucion.md, fase 3).
#
# Lee un mundo en JSON (lo escribe la IA en MR System: _shared/escenas3d-core.ts, validado) y lo arma con piezas
# conocidas: un solo lugar que dura todo el video, objetos de bloques con colores de una paleta cerrada, personajes sin
# rasgos, carteles y etiquetas que miran a la cámara. Cada toma (una por escena del guion) tiene un movimiento de
# cámara y acciones sobre los objetos (aparecer, subir, partir, inclinar…) que quedan hechas para las tomas siguientes:
# el mundo es continuo, como en un video de animación.
#
# La IA nunca escribe Python: elige piezas, colores, posiciones y acciones de listas; los textos van como cuerpo de un
# objeto de texto de Blender.
#
#   /opt/blender/blender -b --factory-startup -noaudio -P construir.py -- mundo.json salida/
#
# Dos motores (variable MOTOR_3D):
#   EEVEE: luz real (sol bajo, cielo, sombras suaves, fondo desenfocado). Pide placa de video: corre en Modal
#          (modal_render.py, una L4, unos 0,75 s por cuadro a 1080x1920).
#   WORKBENCH (por defecto): sin placa de video, en la VPS (unos 0,75 s por cuadro, 1 GB); queda de respaldo.
# Saca salida/toma-N/0001.png… y al final imprime ESCENARIO_LISTO con los cuadros de cada toma.

import json
import math
import os
import shutil
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
spec = json.loads(Path(args[0]).read_text())
salida = Path(args[1])
salida.mkdir(parents=True, exist_ok=True)

FPS = 24
ANCHO_PX, ALTO_PX = 1080, 1920
FUENTE = os.environ.get("FUENTE_3D", "/opt/fabrica-reels/fuentes/Montserrat-ExtraBold.ttf")
EEVEE = os.environ.get("MOTOR_3D", "").upper() == "EEVEE"

# ── Escena ───────────────────────────────────────────────────────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
esc = bpy.context.scene
esc.render.engine = "BLENDER_WORKBENCH"
esc.render.resolution_x = ANCHO_PX
# Storyboard (06/12/2026): cuadros chicos y rápidos (PORCENTAJE_3D=50).
esc.render.resolution_percentage = max(10, min(100, int(os.environ.get("PORCENTAJE_3D", "100"))))
esc.render.resolution_y = ALTO_PX
esc.render.fps = FPS
esc.render.image_settings.file_format = "PNG"
esc.view_settings.view_transform = "Standard"
esc.view_settings.exposure = 0.15
if EEVEE:
    esc.render.engine = "BLENDER_EEVEE"
    esc.eevee.taa_render_samples = int(os.environ.get("MUESTRAS_3D", "32"))
    esc.view_settings.view_transform = "AgX"
    esc.view_settings.exposure = float(os.environ.get("EXPOSICION_3D", "0"))
    try:
        esc.view_settings.look = os.environ.get("LOOK_3D", "AgX - Punchy")
    except (TypeError, ValueError):
        pass
# Fase 2 del mandato audiovisual (docs/contenidos/protocolos-escenario.md): cada mejora es un módulo con su interruptor,
# para compararla contra la versión anterior en el benchmark de Martín y volver atrás sin tocar código.
def modulo(nombre, defecto="no"):
    return os.environ.get(nombre, defecto).lower() in ("si", "sí", "1", "cine", "true")


LUZ_CINE = EEVEE and modulo("LUZ_3D")            # P03: luz por lugar (principal, contraluz, rebote y prácticas)
LUGAR_PROPIO = EEVEE and modulo("LUGAR_3D")      # P03: cada lugar con su piso, su pared de fondo y sus detalles
CAMARA_CINE = modulo("CAMARA_3D")                # P01: composición descentrada, lentes por plano, acercamiento y visibilidad
ACTUAR = modulo("ACTUAR_3D")                     # P02: quien escucha mira y asiente; poses que llegan rápido y se sostienen
SOL = float(os.environ.get("SOL_3D", "1"))          # multiplicador de la luz del sol
AMBIENTE = float(os.environ.get("AMBIENTE_3D", "1"))  # multiplicador del cielo y la luz de techo


def poner(objeto, attr, valor):
    try:
        setattr(objeto, attr, valor)
    except (AttributeError, TypeError, ValueError):
        pass


sh = esc.display.shading
poner(esc.view_settings, "look", "Medium High Contrast")  # colores limpios, como el reel de referencia
poner(sh, "light", "FLAT")
poner(sh, "color_type", "MATERIAL")
poner(sh, "show_shadows", True)
poner(sh, "shadow_intensity", 0.5)
poner(sh, "show_cavity", True)
poner(sh, "cavity_type", "BOTH")
poner(sh, "show_specular_highlight", False)
poner(esc.display, "light_direction", (0.45, -0.35, 0.82))
poner(esc.display, "shadow_shift", 0.1)
poner(esc.display, "shadow_focus", 0.4)
poner(esc.display, "render_aa", "FXAA")  # 8 muestras cuadruplican el tiempo sin placa de video


# ── Colores (paleta cerrada: la IA elige por nombre) ─────────────────────────
def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


COLORES = {
    "navy": "#0a1929", "azul": "#2f5d9e", "celeste": "#66accc", "mostaza": "#f2b544", "naranja": "#e8743b",
    "rojo": "#c8463d", "bordo": "#7b2d3b", "verde": "#4c9a62", "oliva": "#7d8f4a", "gris": "#8c929b",
    "gris_claro": "#c9cdd2", "blanco": "#f4f1ea", "crema": "#efe3c8", "arena": "#d9c3a0", "madera": "#a8754a",
    "madera_oscura": "#6b4a32", "negro": "#26282c", "piel": "#e0a982", "piel_oscura": "#a8714e", "dorado": "#d4a43a",
    "violeta": "#6f5aa8", "rosa": "#e59aa6",
}
_mats = {}


def mat(nombre):
    nombre = nombre if nombre in COLORES else "gris"
    if nombre not in _mats:
        m = bpy.data.materials.new(nombre)
        r, g, b = hex_rgb(COLORES[nombre])
        m.diffuse_color = (r, g, b, 1)
        if EEVEE:
            m.use_nodes = True
            bsdf = m.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b)]
                bsdf.inputs["Base Color"].default_value = (*lin, 1)
                bsdf.inputs["Roughness"].default_value = 0.2 if nombre in ("celeste",) else 0.7
        _mats[nombre] = m
    return _mats[nombre]


def color_de(o, defecto):
    c = o.get("color")
    return c if c in COLORES else defecto


# ── Piezas en coordenadas locales (el frente mira a -y) ─────────────────────
def grupo(nombre, pos, rot=0.0, escala=1.0):
    bpy.ops.object.empty_add(location=pos, rotation=(0, 0, math.radians(rot)))
    g = bpy.context.object
    g.name = nombre
    g.scale = (escala, escala, escala)
    return g


def parte(padre, centro, medidas, color, forma="caja", rot=(0, 0, 0)):
    if forma == "cil":
        bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1, vertices=12, location=(0, 0, 0))
    elif forma == "bola":
        bpy.ops.mesh.primitive_ico_sphere_add(radius=0.5, subdivisions=1, location=(0, 0, 0))
    else:
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = bpy.context.object
    o.data.materials.append(mat(color))
    o.parent = padre
    o.location = centro
    o.rotation_euler = [math.radians(a) for a in rot]
    o.scale = medidas
    if EEVEE and forma == "caja" and min(medidas) > 0.05:
        b = o.modifiers.new("bisel", "BEVEL")
        b.width = min(0.04, min(medidas) * 0.15)
        b.segments = 2
        b.use_clamp_overlap = True
    return o


def bola(padre, centro, radio, color, sub=2, escala=(1, 1, 1)):
    """Esfera facetada (cabezas, manos, copas de árboles): el look low-poly de la referencia."""
    bpy.ops.mesh.primitive_ico_sphere_add(radius=radio, subdivisions=sub, location=(0, 0, 0))
    o = bpy.context.object
    o.data.materials.append(mat(color))
    o.parent = padre
    o.location = centro
    o.scale = escala
    return o


_fuente = None


def texto(padre, cuerpo, centro, tam, color, plano=False, ancho=None):
    """Texto de un renglón. plano=False: parado, mirando a -y; plano=True: en el plano XY (etiquetas).
    ancho: lo que puede ocupar como máximo (achica la letra para que entre)."""
    global _fuente
    cuerpo = str(cuerpo)[:28]
    if ancho and cuerpo:
        tam = min(tam, ancho / (0.72 * len(cuerpo)))
    cu = bpy.data.curves.new("texto", type="FONT")
    cu.body = cuerpo
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.size = tam
    cu.extrude = 0.01
    if _fuente is None and Path(FUENTE).exists():
        _fuente = bpy.data.fonts.load(FUENTE)
    if _fuente:
        cu.font = _fuente
    o = bpy.data.objects.new("texto", cu)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat(color))
    o.parent = padre
    o.location = centro
    if not plano:
        o.rotation_euler = (math.radians(90), 0, 0)
    return o


ALTURAS = {}  # id → altura del objeto (para poner etiquetas arriba)
PIVOTES = {}  # id → parte que se inclina (balanza, gancho de la grúa)


def persona(g, o):
    """Personaje low-poly: cabeza facetada con pelo, ojos de punto y boca; saco con solapas, camisa y corbata;
    manos y zapatos. Nadie reconocible (sin rasgos de una persona real)."""
    if USAR_MODELOS:
        try:
            return persona_modelo(g, o)
        except Exception as e:  # un modelo roto no frena el video: sale el personaje de bloques
            print(f"  modelo de personaje con error ({e}); uso el de bloques")
    ropa = color_de(o, "azul")
    piel = "piel_oscura" if o.get("piel") == "oscura" else "piel"
    pelo = {"gris": "gris_claro", "rubio": "mostaza", "castano": "madera_oscura"}.get(o.get("pelo"), "negro")
    pantalon = "negro" if ropa not in ("negro", "navy") else "gris"
    piernas = []
    for lado in (-0.11, 0.11):
        piernas.append(parte(g, (lado, 0, 0.42), (0.16, 0.18, 0.74), pantalon))
        piernas.append(parte(g, (lado, -0.04, 0.05), (0.17, 0.28, 0.1), "negro"))
    parte(g, (0, 0, 1.1), (0.52, 0.3, 0.66), ropa)
    parte(g, (0, -0.151, 1.22), (0.16, 0.01, 0.4), "blanco")
    if o.get("corbata", ropa in ("azul", "navy", "gris", "negro", "bordo")):
        parte(g, (0, -0.158, 1.18), (0.06, 0.01, 0.32), "bordo" if ropa != "bordo" else "celeste")
    for lado in (-1, 1):
        parte(g, (0.075 * lado, -0.16, 1.26), (0.07, 0.012, 0.3), ropa, rot=(0, -14 * lado, 0))
        parte(g, (0.33 * lado, 0, 1.08), (0.14, 0.15, 0.58), ropa)
        bola(g, (0.33 * lado, 0, 0.74), 0.07, piel, 1)
    parte(g, (0, 0, 1.47), (0.13, 0.13, 0.12), piel, "cil")
    cabeza = [
        bola(g, (0, 0, 1.68), 0.2, piel, 2, (1, 0.95, 1.1)),
        bola(g, (0, 0.03, 1.79), 0.205, pelo, 2, (1.03, 1.0, 0.62)),
        parte(g, (0, 0.1, 1.7), (0.4, 0.18, 0.2), pelo),
    ]
    cejas = []
    for lado in (-1, 1):
        cabeza.append(bola(g, (0.07 * lado, -0.185, 1.7), 0.022, "negro", 1))
        cejas.append(parte(g, (0.07 * lado, -0.19, 1.76), (0.07, 0.01, 0.015), pelo))
    cabeza += cejas
    boca = parte(g, (0, -0.195, 1.61), (0.08, 0.01, 0.014), "bordo")
    cabeza.append(boca)
    if EEVEE:
        # Cuerpo articulado: cadera (se inclina), cuello, los dos hombros y la cara (cejas y boca), para los gestos
        # que se reconocen sin audio (gritar, bajar la cabeza, entregar, celebrar…) y la vida mientras hablan.
        torso = [o_ for o_ in g.children if o_.type == "MESH" and o_ not in piernas]
        cadera = articulacion(g, (0, 0, 0.85), torso)
        cuello = articulacion(cadera, (0, 0, 0.65), cabeza)
        brazos = {}
        for lado in (-1, 1):
            brazo = [o_ for o_ in cadera.children if o_.type == "MESH" and abs(o_.location.x - 0.33 * lado) < 0.01]
            brazos[lado] = articulacion(cadera, (0.33 * lado, 0, 0.51), brazo)
        VIDAS.append((cuello, brazos[1], str(o.get("id") or len(VIDAS))))
        if o.get("id"):
            PERSONAS[o["id"]] = {"cadera": cadera, "cuello": cuello, "hd": brazos[1], "hi": brazos[-1], "boca": boca, "cejas": cejas}
    return 1.95


PERSONAS = {}  # id → pivotes del cuerpo y partes de la cara (solo Eevee)
OCUPADO = {}   # pivote → [(desde, hasta)] cuadros con un gesto (la vida no los pisa)


VIDAS = []  # (cuello, hombro, semilla) de cada personaje


def articulacion(g, pos, partes):
    bpy.ops.object.empty_add(location=(0, 0, 0))
    piv = bpy.context.object
    piv.parent = g
    piv.location = pos
    for o_ in partes:
        o_.parent = piv
        o_.location = (o_.location.x - pos[0], o_.location.y - pos[1], o_.location.z - pos[2])
    return piv


# ── Personajes con esqueleto (solo Eevee) ────────────────────────────────────
# Modelos CC0 de Quaternius (Ultimate Animated Character Pack): ropa distinta y movimientos de verdad (caminar,
# festejar, abatido, recibir un golpe). Los gestos sin movimiento propio (gritar, señalar, firmar…) se arman con la
# misma tabla G de poses, girando torso, cabeza y brazos encima del movimiento de base.
MODELOS_DIR = Path(os.environ.get("PERSONAJES_3D", "/opt/escenas-3d/quaternius/uacp"))
USAR_MODELOS = EEVEE and MODELOS_DIR.exists() and os.environ.get("MODELOS_3D", "") != "no"
ESCALA_MODELO = 0.56  # 3,28 unidades del modelo → 1,84 m
ANIM = {}  # id → {arm, acts, huesos, seg: [(desde, hasta, clip, modo)], gestos: [(desde, hasta)], ...}
PIEL = {"clara": (0.80, 0.58, 0.45, 1), "oscura": (0.42, 0.27, 0.18, 1)}
PELO_RGB = {"gris": (0.42, 0.42, 0.44, 1), "rubio": (0.78, 0.6, 0.3, 1), "rubio_marco": (0.62, 0.45, 0.2, 1), "castano": (0.075, 0.038, 0.016, 1), "negro": (0.04, 0.035, 0.03, 1)}
HUESOS_GESTO = {"cadera": "Torso", "cuello": "Neck", "hd": "UpperArm.L", "hi": "UpperArm.R"}
ANTEBRAZOS = {"hd": "LowerArm.L", "hi": "LowerArm.R"}  # con el brazo levantado, el antebrazo se estira (si no, colgaba)


def rgba(nombre):
    if nombre == "navy":
        return (0.012, 0.02, 0.055, 1)  # el traje del abogado del estudio (como en la prueba que le gustó a Marco)
    c = COLORES.get(nombre)
    if c is None:
        return None
    return tuple(v ** 2.2 for v in hex_rgb(c)) + (1,)


def elegir_modelo(o):
    ident = str(o.get("id") or "")
    ropa = color_de(o, "azul")
    mujer = o.get("genero") == "mujer" or (o.get("genero") != "hombre" and ident.rstrip("0123456789_").endswith("a")
                                             and not ident.startswith(("abogado", "cliente_")))
    if ident.startswith("abogado") and not mujer:
        return "Suit_Male", "navy"
    sufijo = "Female" if mujer else "Male"
    # OldClassy trae galera y bigote (parecía un personaje de juego de mesa): las canas van con traje.
    if ropa in ("navy", "negro", "gris", "bordo") or o.get("corbata") or o.get("pelo") == "gris":
        return f"Suit_{sufijo}", ropa
    return (f"Casual_{sufijo}" if sum(map(ord, ident)) % 2 else f"Casual2_{sufijo}"), ropa


ZAPATOS = {"Suit": (0.035, 0.022, 0.015, 1), "Casual": (0.05, 0.05, 0.06, 1), "Casual2": (0.06, 0.08, 0.16, 1)}


def calzar(objetos, nombre):
    """Los modelos vienen descalzos (el pie es la misma piel). Las caras de piel debajo del ruedo del pantalón (0,17 del
    modelo, recién importado) pasan a un material de zapato: de cuero con traje, zapatillas blancas o azules si no."""
    color = ZAPATOS.get(nombre.split("_")[0], ZAPATOS["Suit"])
    m = bpy.data.materials.new(f"zapatos_{nombre}")
    m.diffuse_color = color
    m.use_nodes = True
    n = m.node_tree.nodes.get("Principled BSDF")
    if n is not None:
        n.inputs["Base Color"].default_value = color
        n.inputs["Roughness"].default_value = 0.45 if nombre.startswith("Suit") else 0.8
    for ob in objetos:
        if ob.type != "MESH" or not ob.data.materials:
            continue
        piel = [i for i, x in enumerate(ob.data.materials) if x is not None and x.name.startswith("Skin")]
        if not piel:
            continue
        ob.data.materials.append(m)
        nuevo = len(ob.data.materials) - 1
        mw = ob.matrix_world
        for poli in ob.data.polygons:
            if poli.material_index in piel and max((mw @ ob.data.vertices[v].co).z for v in poli.vertices) < 0.19:
                poli.material_index = nuevo


def persona_modelo(g, o):
    nombre, ropa = elegir_modelo(o)
    antes = set(bpy.data.objects)
    acts0 = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=str(MODELOS_DIR / f"{nombre}.gltf"))
    for ob in [x for x in bpy.data.objects if x not in antes and x.name.startswith("Icosphere")]:
        bpy.data.objects.remove(ob)
    nuevos = [x for x in bpy.data.objects if x not in antes]
    calzar(nuevos, nombre)
    arm = next(x for x in nuevos if x.type == "ARMATURE")
    arm.parent = g
    arm.location = (0, 0, 0)
    arm.scale = (ESCALA_MODELO,) * 3
    acts = {a.name.split(".")[0]: a for a in bpy.data.actions if a not in acts0}
    piel = PIEL["oscura" if o.get("piel") == "oscura" else "clara"]
    # El abogado del estudio es rubio, como Marco (05/12/2026; antes canoso).
    pelo = PELO_RGB.get("rubio_marco" if str(o.get("id", "")).startswith("abogado") else o.get("pelo"), None)
    traje = rgba(ropa)
    vistos = set()
    for ob in nuevos:
        if ob.type != "MESH":
            continue
        ob.data = ob.data.copy() if ob.data.users > 1 else ob.data
        for i, m in enumerate(ob.data.materials):
            if m is None:
                continue
            base = m.name.split(".")[0]
            color = None
            if base.startswith("Skin"):
                color = piel
            elif base.startswith("Hair") and pelo:
                color = pelo
            elif base in ("Black", "Suit") and traje:
                color = traje
            elif base == "Shirt" and traje and nombre.startswith(("Casual", "Worker")):
                color = traje  # la ropa de los informales es la camisa (Martín: celeste); antes quedaba la gris del modelo
            elif base.startswith("Face"):
                color = (0.018, 0.016, 0.02, 1)  # ojos y cejas oscuros (en blanco parecían lágrimas)
            if color is None:
                continue
            m2 = m.copy()
            nodo = m2.node_tree.nodes.get("Principled BSDF") if m2.use_nodes else None
            if nodo is not None:
                # Si el color venía de una textura, se corta el enlace: si no, el color nuevo no se veía (06/12/2026:
                # Martín salía con el pelo claro y la camisa gris del modelo).
                if not base.startswith(("Skin", "Face")):
                    for enlace in list(nodo.inputs["Base Color"].links):
                        m2.node_tree.links.remove(enlace)
                nodo.inputs["Base Color"].default_value = color
                if "Roughness" in nodo.inputs:
                    nodo.inputs["Roughness"].default_value = 0.75
            ob.data.materials[i] = m2
            vistos.add(base)
    arm.animation_data_create()
    for pista in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(pista)
    ident = o.get("id") or f"_p{len(ANIM)}"
    ANIM[ident] = {"arm": arm, "acts": acts, "seg": [], "gestos": [], "grupo": g, "sentado": o.get("tipo") == "persona_sentada"}
    preparar_gestos(ANIM[ident])
    if o.get("id"):
        PERSONAS[o["id"]] = {"modelo": ident}
    print(f"  personaje {ident}: {nombre} ({ropa})")
    return 1.85


def clip_largo(act):
    a, b = act.frame_range
    return max(1.0, b - a)


def poner_accion(arm, act):
    arm.animation_data.action = act
    if act is not None and getattr(act, "slots", None) and len(act.slots):
        arm.animation_data.action_slot = act.slots[0]


def preparar_gestos(A):
    """Pose de reposo (Idle, primer cuadro) de los huesos que giran los gestos y de sus padres, en el espacio del
    esqueleto. Se toma al crear el personaje, cuando todavía no hay nada animado (frame_set no pisa nada)."""
    arm = A["arm"]
    poner_accion(arm, A["acts"].get("Idle"))
    esc.frame_set(1)
    bpy.context.view_layer.update()
    pose = {}
    for h in set(HUESOS_GESTO.values()) | {"Abdomen", "Shoulder.L", "Shoulder.R", "Torso"}:
        if h in arm.pose.bones:
            pose[h] = arm.pose.bones[h].matrix.copy()
    A["idle"] = pose
    A["idle_ante"] = {h: arm.pose.bones[h].rotation_quaternion.copy() for h in ANTEBRAZOS.values() if h in arm.pose.bones}
    poner_accion(arm, None)


def pose_modelo(A, f, pose):
    """Clave de la pose (grados en el espacio del personaje, como en G) en la acción de gestos del personaje.
    Cuenta a mano (sin frame_set ni depsgraph): girar el reposo alrededor de la cadera y de cada articulación, y pasar
    de la matriz del hueso a su rotación local."""
    from mathutils import Euler, Matrix
    arm, idle = A["arm"], A["idle"]
    C = arm.matrix_basis.to_3x3().normalized()
    Ci = C.inverted()

    def rot(k):
        x, y, z = pose.get(k, (0, 0, 0))
        return (Ci @ Euler((math.radians(x), math.radians(y), math.radians(z))).to_matrix() @ C).to_4x4()

    def girar(M, R, centro):
        return Matrix.Translation(centro) @ R @ Matrix.Translation(-centro) @ M

    centro = idle["Torso"].translation.copy()
    Rc = rot("cadera")
    obj = {h: girar(M, Rc, centro) for h, M in idle.items() if h != "Abdomen"}
    obj["Abdomen"] = idle["Abdomen"]
    n = obj["Neck"]
    obj["Neck"] = girar(n, rot("cuello"), n.translation.copy())
    for k in ("hd", "hi"):
        h = HUESOS_GESTO[k]
        obj[h] = girar(obj[h], rot(k), obj[h].translation.copy())
    acc = A.get("accion_gestos")
    if acc is None:
        acc = bpy.data.actions.new(f"gestos_{A['grupo'].name}")
        A["accion_gestos"] = acc
    for k, h in HUESOS_GESTO.items():
        b = arm.data.bones[h]
        padre = b.parent
        local = padre.matrix_local.inverted() @ b.matrix_local
        base = obj.get(padre.name, idle.get(padre.name)) @ local
        q = (base.inverted() @ obj[h]).to_quaternion()
        ruta = f'pose.bones["{h}"].rotation_quaternion'
        for i_ in range(4):
            fc = curva_de(acc, arm, ruta, i_)
            fc.keyframe_points.insert(f, q[i_], options={"FAST"})
    from mathutils import Quaternion
    for k, h in ANTEBRAZOS.items():
        base_q = A.get("idle_ante", {}).get(h)
        if base_q is None:
            continue
        # Cuánto se levanta el brazo (0 colgando, 1 horizontal o más): de la curva del reposo a casi recto.
        sube = min(1.0, max(0.0, -pose.get(k, (0, 0, 0))[0] / 70))
        q = base_q.slerp(Quaternion(), 0.85 * sube)
        codo = pose.get(f"codo_{k}")
        if codo:  # codo doblado (la mano al mentón en «pensar»): giro del antebrazo sobre su eje
            eje = os.environ.get("CODO_EJE_3D", "Z")  # medido en el benchmark: Z negativo lleva la mano al mentón
            q = q @ Quaternion({"X": (1, 0, 0), "Y": (0, 1, 0), "Z": (0, 0, 1)}[eje], math.radians(codo[0] * float(os.environ.get("CODO_SIGNO_3D", "-1"))))
        ruta = f'pose.bones["{h}"].rotation_quaternion'
        for i_ in range(4):
            curva_de(acc, arm, ruta, i_).keyframe_points.insert(f, q[i_], options={"FAST"})


def curva_de(acc, arm, ruta, indice):
    """Curva de la acción de gestos sin asignarla al esqueleto (Blender 5: acciones por capas y ranuras)."""
    if hasattr(acc, "layers"):
        if not len(acc.slots):
            acc.slots.new(id_type="OBJECT", name=arm.name)
        if not len(acc.layers):
            acc.layers.new("gestos").strips.new(type="KEYFRAME")
        bolsa = acc.layers[0].strips[0].channelbag(acc.slots[0], ensure=True)
        fc = bolsa.fcurves.find(ruta, index=indice)
        return fc or bolsa.fcurves.new(ruta, index=indice)
    fc = acc.fcurves.find(ruta, index=indice)
    return fc or acc.fcurves.new(ruta, index=indice)


def segmento(A, desde, hasta, clip, modo="loop"):
    if clip in A["acts"] and hasta > desde:
        A["seg"].append((int(desde), int(hasta), clip, modo))


def tramo_nla(base, d, h, clip, modo, act, fase):
    """Un tramo de la pista de base: en bucle, una vez y queda en el final, o quieto en el último cuadro."""
    a0, a1 = act.frame_range
    largo = max(1.0, a1 - a0)
    dur = h - d + 1
    tiras = []
    if modo == "fin":
        tira = base.strips.new(f"{clip}_{d}", d, act)
        tira.action_frame_start, tira.action_frame_end = a1 - 1, a1
        tira.scale = dur
        tiras.append(tira)
    elif modo == "una":
        tira = base.strips.new(f"{clip}_{d}", d, act)
        tiras.append(tira)
        if dur < largo:
            tira.action_frame_end = a0 + dur
        elif dur > largo + 1:
            ini = int(math.ceil(tira.frame_end))
            resto = base.strips.new(f"{clip}_{d}_q", ini, act)
            resto.action_frame_start, resto.action_frame_end = a1 - 1, a1
            resto.scale = max(1, h + 1 - ini)
            tiras.append(resto)
    else:
        tira = base.strips.new(f"{clip}_{d}", d, act)
        if clip == "Idle" and largo > 4:
            tira.action_frame_start = a0 + fase % int(largo - 2)
            tira.action_frame_end = a1
        tira.repeat = max(0.05, dur / max(1.0, tira.action_frame_end - tira.action_frame_start))
        tiras.append(tira)
    for t_ in tiras:
        if getattr(act, "slots", None) and len(act.slots):
            try:
                t_.action_slot = act.slots[0]
            except (AttributeError, TypeError):
                pass
    return tiras


def armar_animaciones(total):
    """Pista de base (Idle entre movimientos, o sentado) y pista de gestos con influencia animada."""
    for ident, A in ANIM.items():
        arm, acts = A["arm"], A["acts"]
        ad = arm.animation_data
        ad.action = None
        base = ad.nla_tracks.new()
        base.name = "base"
        fondo = ("SitDown", "fin") if A["sentado"] else ("Idle", "loop")
        segs = sorted(A["seg"])
        tramos = []
        f = 1
        for d, h, clip, modo in segs:
            d = max(d, f)
            if d > f:
                tramos.append((f, d - 1, *fondo))
            if h >= d:
                tramos.append((d, h, clip, modo))
                f = h + 1
        if f <= total:
            tramos.append((f, total, *fondo))
        fase = sum(map(ord, ident)) % 40  # cada uno respira a su ritmo
        for d, h, clip, modo in tramos:
            act = acts.get(clip)
            if act is None:
                continue
            try:
                tramo_nla(base, d, h, clip, modo, act, fase)
            except RuntimeError as e:
                print(f"  {ident}: tramo {clip} {d}-{h} no entra ({e})")

        for t_ in base.strips:
            t_.blend_in = t_.blend_out = 0
            t_.extrapolation = "NOTHING" if t_ != base.strips[-1] else "HOLD_FORWARD"
            t_.use_auto_blend = False
        acc = A.get("accion_gestos")
        if acc is not None and A["gestos"]:
            pista = ad.nla_tracks.new()
            pista.name = "gestos"
            tira = pista.strips.new("gestos", 1, acc)
            if getattr(acc, "slots", None) and len(acc.slots):
                tira.action_slot = acc.slots[0]
            tira.action_frame_start = 1
            tira.action_frame_end = max(2, total)
            tira.extrapolation = "HOLD"
            tira.blend_type = "REPLACE"
            tira.use_animated_influence = True
            tira.influence = 0
            tira.keyframe_insert("influence", frame=1)
            for d, h in sorted(A["gestos"]):
                for f_, v in ((d, 0.0), (d + 5, 1.0), (max(d + 6, h - 5), 1.0), (h, 0.0)):
                    tira.influence = v
                    tira.keyframe_insert("influence", frame=f_)
        print(f"  {ident}: {len(tramos)} tramos de movimiento, {len(A['gestos'])} gestos")


def dar_vida(total):
    """Movimientos chicos y continuos, como alguien que habla: la cabeza asiente y gira un poco, y cada tanto el brazo
    acompaña con un gesto. Siempre los mismos para el mismo personaje (semilla fija)."""
    import random

    def libre_(piv, desde, hasta):
        return all(hasta < a - 6 or desde > b + 6 for a, b in OCUPADO.get(piv.name, []))

    for cuello, hombro, semilla in VIDAS:
        r = random.Random(semilla)
        f = 1
        while f <= total:
            if libre_(cuello, f, f):
                clave(cuello, "rotation_euler", f, (math.radians(r.uniform(-5, 4)), 0, math.radians(r.uniform(-9, 9))))
            f += r.randint(16, 30)
        f = 1
        while f <= total:
            if not libre_(hombro, f, f + 32):
                f += 8
                continue
            clave(hombro, "rotation_euler", f, (0, 0, 0))
            if r.random() < 0.45 and f + 30 <= total:
                gesto = (math.radians(r.uniform(-45, -25)), math.radians(r.uniform(-15, 5)), 0)
                clave(hombro, "rotation_euler", f + 10, gesto)
                clave(hombro, "rotation_euler", f + 22, gesto)
                clave(hombro, "rotation_euler", f + 32, (0, 0, 0))
                f += 32
            f += r.randint(24, 48)


def edificio(g, o):
    pisos = int(min(12, max(1, o.get("pisos", 4))))
    frente = float(min(20, max(4, o.get("frente", 8))))
    fondo = 6.0
    fachada = color_de(o, "crema")
    for p in range(pisos):
        z = p * 3.0
        parte(g, (0, 0, z + 1.5), (frente, fondo, 2.96), fachada)
        if p == 0:
            parte(g, (0, -fondo / 2 - 0.05, 2.45), (frente + 0.2, 0.15, 0.7), "naranja" if fachada != "naranja" else "navy")
            parte(g, (0, -fondo / 2 - 0.02, 1.1), (frente * 0.7, 0.08, 1.9), "celeste")
            if es_el_estudio(o):
                # El estudio jurídico: el logo en una placa blanca sobre la franja, en lugar del texto.
                placa_logo(g, (0, -fondo / 2 - 0.2, 2.45), min(2.2, frente * 0.45), fondo_placa="blanco")
            elif o.get("texto"):
                texto(g, str(o["texto"]).upper(), (0, -fondo / 2 - 0.15, 2.45), 0.5, "blanco", ancho=frente * 0.8)
            continue
        n = max(2, int(frente // 1.8))
        for k in range(n):
            x = -frente / 2 + (k + 0.5) * frente / n
            parte(g, (x, -fondo / 2 - 0.02, z + 1.55), (0.9, 0.06, 1.3), "celeste")
            parte(g, (x, -fondo / 2 - 0.06, z + 0.85), (1.0, 0.1, 0.1), "blanco")
    parte(g, (0, 0, pisos * 3.0 + 0.15), (frente + 0.3, fondo + 0.3, 0.3), "gris")
    return pisos * 3.0 + 0.5


LOGO = os.environ.get("LOGO_3D", "/opt/escenas-3d/marca/mr-logo-azul.png")


def placa_logo(padre, centro, ancho, fondo_placa=None):
    """El logo del estudio (PNG con transparencia) en un plano que mira a -y, como una placa. Sin el archivo, el
    nombre en letras."""
    if not os.path.exists(LOGO):
        texto(padre, "MARCO ROSSI ABOGADO", centro, ancho * 0.08, "navy", plano=True, ancho=ancho)
        return
    img = bpy.data.images.load(LOGO, check_existing=True)
    alto = ancho * img.size[1] / max(1, img.size[0])
    if fondo_placa:
        parte(padre, (centro[0], centro[1] + 0.03, centro[2]), (ancho * 1.12, 0.03, alto * 1.35), fondo_placa)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
    pl = bpy.context.object
    pl.name = "logo_estudio"
    pl.parent = padre
    pl.location = centro
    pl.rotation_euler = (math.radians(90), 0, 0)  # de pie, mirando a -y, sin espejar
    pl.scale = (ancho, alto, 1)
    m = bpy.data.materials.new("logo_estudio")
    m.diffuse_color = (0.05, 0.16, 0.36, 1)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    if b:
        nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
        nt.links.new(tex.outputs["Alpha"], b.inputs["Alpha"])
        b.inputs["Roughness"].default_value = 0.45
    try:
        m.surface_render_method = "DITHERED"
    except (AttributeError, TypeError):
        m.blend_method = "HASHED"
    pl.data.materials.append(m)


def es_el_estudio(o):
    """Un edificio o cartel que es el estudio jurídico (lleva el logo)."""
    t = str(o.get("texto", "")).lower()
    return "estudio" in t or "abogad" in t


def pivote(g, ident, pos):
    bpy.ops.object.empty_add(location=(0, 0, 0))
    piv = bpy.context.object
    piv.parent = g
    piv.location = pos
    PIVOTES[ident] = piv
    return piv


# ── Muebles de Polyfork (solo Eevee) ─────────────────────────────────────────
# Modelos low-poly de uso libre (polyfork.dev, licencia Polyfork: comercial, sin atribución), en metros, apoyados en el
# piso y centrados. Reemplazan a los de bloques para que cada lugar se reconozca (una oficina con escritorios y
# computadoras, un estudio con biblioteca). Si falta el archivo, el de bloques.
MUEBLES_DIR = Path(os.environ.get("MUEBLES_3D", "/opt/escenas-3d/polyfork"))
USAR_MUEBLES = EEVEE and MUEBLES_DIR.exists() and os.environ.get("MUEBLES_3D_USAR", "") != "no"
MUEBLES = {  # tipo → (modelo, altura que se suma arriba, alto del objeto)
    "escritorio": ("office-desk-021eb3", 0, 1.2),
    "mesa": ("dining-table-7af83a", 0, 0.8),
    "silla": ("office-chair-7c9874", 0, 0.9),
    "estante": ("alcove-bookcase-83894d", 0, 2.2),
    "planta": ("floor-houseplant-8fad17", 0, 1.5),
    "caja": ("cardboard-delivery-box-59cc68", 0, 0.45),
    "computadora": ("desk-monitor-32cfce", 0.75, 1.2),
    "impresora": ("multifunction-printer-3aa70b", 0, 1.1),
    "archivero": ("filing-cabinet-f8a251", 0, 0.7),
    "sofa": ("sofa-9c0e7e", 0, 0.96),
    "pizarra": ("flipchart-easel-6d1844", 0, 1.75),
    "mostrador": ("reception-counter-module-7a9c01", 0, 1.17),
    "sillon": ("lounge-armchair-5a72ca", 0, 0.9),
    "notebook": ("laptop-e775ba", 0.76, 0.95),
}


def importar_glb(g, archivo, z=0.0):
    antes = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(archivo))
    nuevos = [x for x in bpy.data.objects if x not in antes]
    for ob in nuevos:
        if ob.parent is None:
            ob.parent = g
            ob.location = (ob.location.x, ob.location.y, ob.location.z + z)
    return nuevos


def mueble(g, t, o):
    """Pone el modelo de Polyfork del tipo; devuelve su alto o None si no hay modelo."""
    if not USAR_MUEBLES or t not in MUEBLES:
        return None
    if t == "caja" and o.get("medidas"):
        return None  # la caja de la heladera va a medida y se desarma (caja_grande): el modelo es una caja chica
    nombre, z, alto = MUEBLES[t]
    archivo = MUEBLES_DIR / f"{nombre}.glb"
    if not archivo.exists():
        return None
    try:
        if t == "computadora":
            z = float(o.get("z", z))
        if t == "notebook":
            z = mueble_debajo(o) or z
        importar_glb(g, archivo, z)
        if t == "escritorio" and o.get("computadora", True):
            mon = MUEBLES_DIR / "desk-monitor-32cfce.glb"
            if mon.exists():
                for ob in importar_glb(g, mon, 0.75):
                    if ob.parent is g:
                        ob.location.y += 0.12  # contra el fondo del escritorio, mirando a quien se sienta
            pila = MUEBLES_DIR / "paper-stack-713359.glb"
            if pila.exists():
                for ob in importar_glb(g, pila, 0.75):
                    if ob.parent is g:
                        ob.location.x -= 0.45
        return alto
    except Exception as e_:
        print(f"  mueble {t} con error ({e_}); uso el de bloques")
        return None


ALTO_TAPA = {"mesa": 0.76, "escritorio": 0.76, "mostrador": 1.05}


def mueble_debajo(o):
    """Alto de la tapa de la mesa, el escritorio o el mostrador que está debajo del objeto, o None si no hay."""
    x0, y0 = float(o.get("x", 0)), float(o.get("y", 0))
    for x in spec.get("objetos", []):
        if x.get("tipo") in ALTO_TAPA and abs(float(x.get("x", 0)) - x0) < 0.7 and abs(float(x.get("y", 0)) - y0) < 0.45:
            return ALTO_TAPA[x["tipo"]]
    return None


CAJAS = {}  # id → (tapas, paredes): pivotes con su eje y su ángulo de apertura
MEDIDAS_CAJA = {}  # id → (ancho, profundidad, alto)


def caja_grande(g, ident, o):
    """Caja de cartón a la medida de lo que tiene adentro: base, cuatro paredes y dos tapas con bisagra (se abre y se
    desarma al desembalar, y deja ver lo que contiene)."""
    an, pr, al = (max(0.2, min(3.0, float(v))) for v in (o["medidas"] + [1, 1, 1])[:3])
    c = color_de(o, "madera")  # cartón (el arena se confundía con la heladera y las paredes)
    parte(g, (0, 0, 0.01), (an, pr, 0.02), c)
    paredes = []
    for pos, eje, ang, medida, centro in (
        ((0, -pr / 2, 0.03), 0, 90, (an, 0.02, al), (0, 0, al / 2)),
        ((0, pr / 2, 0.03), 0, -90, (an, 0.02, al), (0, 0, al / 2)),
        ((-an / 2, 0, 0.03), 1, -90, (0.02, pr, al), (0, 0, al / 2)),
        ((an / 2, 0, 0.03), 1, 90, (0.02, pr, al), (0, 0, al / 2)),
    ):
        bpy.ops.object.empty_add(location=(0, 0, 0))
        piv = bpy.context.object
        piv.parent = g
        piv.location = pos
        parte(piv, centro, medida, c)
        if pos[1] < 0:  # la etiqueta del frente y la flecha «este lado arriba»
            parte(piv, (an * 0.18, -0.015, al * 0.62), (an * 0.36, 0.01, al * 0.22), "blanco")
            parte(piv, (-an * 0.28, -0.015, al * 0.75), (0.06, 0.01, al * 0.2), "madera_oscura")
        paredes.append((piv, eje, ang))
    tapas = []
    for signo in (-1, 1):
        bpy.ops.object.empty_add(location=(0, 0, 0))
        piv = bpy.context.object
        piv.parent = paredes[0 if signo < 0 else 1][0]  # cae con su pared (antes quedaba flotando a 1,9 m)
        piv.location = (0, 0, al)
        parte(piv, (0, -signo * pr / 4, 0.01), (an, pr / 2, 0.02), c)
        parte(piv, (0, -signo * pr / 4, 0.025), (0.08, pr / 2, 0.01), "madera_oscura")  # la cinta
        tapas.append((piv, 0, 120 * -signo))
    CAJAS[ident] = (tapas, paredes)
    MEDIDAS_CAJA[ident] = (an, pr, al)
    return al


def objeto(o):
    t = o.get("tipo")
    ident = o.get("id") or t
    x, y = float(o.get("x", 0)), float(o.get("y", 0))
    rot = float(o.get("rot", 0))
    e = float(o.get("escala", 1))
    pared = o.get("pared")
    if pared in PAREDES and t in ("cuadro", "ventana", "puerta", "estante", "cartel_pared"):
        pos, rot = PAREDES[pared]
        x, y = pos(float(o.get("x", 0)))
    g = grupo(ident, (x, y, 0), rot, e)
    alto = 1.0
    alto_mueble = mueble(g, t, o)
    if alto_mueble is not None:
        ALTURAS[ident] = alto_mueble * e
        return g
    if t in ("persona", "persona_sentada"):
        alto = persona(g, o)
        if t == "persona_sentada" and (o.get("id") or "") in PERSONAS and "modelo" in PERSONAS[o.get("id")]:
            ANIM[PERSONAS[o["id"]]["modelo"]]["sentado"] = False  # SitDown lo sentaba en el piso: queda parado
        elif t == "persona_sentada":
            g.location.z = -0.35
            alto -= 0.35
    elif t == "mesa":
        c = color_de(o, "madera")
        parte(g, (0, 0, 0.75), (1.8, 0.9, 0.07), c)
        for dx in (-0.8, 0.8):
            for dy in (-0.38, 0.38):
                parte(g, (dx, dy, 0.37), (0.07, 0.07, 0.74), c)
        alto = 0.8
    elif t == "escritorio":
        c = color_de(o, "madera")
        parte(g, (0, 0, 0.75), (1.6, 0.8, 0.07), c)
        parte(g, (-0.6, 0, 0.37), (0.4, 0.75, 0.74), c)
        parte(g, (0.75, 0, 0.37), (0.06, 0.75, 0.74), c)
        parte(g, (0.2, 0.15, 0.98), (0.5, 0.04, 0.32), "negro")
        parte(g, (0.2, 0.18, 0.8), (0.08, 0.08, 0.1), "negro")
        alto = 1.2
    elif t == "silla":
        c = color_de(o, "madera")
        parte(g, (0, 0, 0.45), (0.45, 0.45, 0.06), c)
        parte(g, (0, 0.21, 0.75), (0.45, 0.04, 0.6), c)
        for dx in (-0.19, 0.19):
            for dy in (-0.19, 0.19):
                parte(g, (dx, dy, 0.215), (0.04, 0.04, 0.43), c)
        alto = 1.05
    elif t == "banco":
        c = color_de(o, "madera")
        parte(g, (0, 0, 0.45), (2.6, 0.5, 0.08), c)
        parte(g, (0, 0.25, 0.8), (2.6, 0.06, 0.6), c)
        for lado in (-1.25, 1.25):
            parte(g, (lado, 0, 0.4), (0.06, 0.5, 0.8), c)
        alto = 1.1
    elif t == "estrado":
        c = color_de(o, "madera_oscura")
        parte(g, (0, 0, 0.25), (4.0, 2.0, 0.5), c)
        parte(g, (0, -0.3, 0.95), (3.4, 0.9, 1.0), c)
        parte(g, (0, -0.76, 0.95), (3.4, 0.04, 0.7), "madera")
        alto = 1.5
    elif t == "estante":
        c = color_de(o, "madera")
        ancho_e, alto_e = 1.6, 2.2
        parte(g, (0, 0.17, alto_e / 2), (ancho_e, 0.06, alto_e), c)
        for lado in (-1, 1):
            parte(g, (lado * ancho_e / 2, 0, alto_e / 2), (0.05, 0.4, alto_e), c)
        paso = (alto_e - 0.1) / 4
        libros = ("bordo", "navy", "verde", "mostaza", "celeste")
        for k in range(5):
            parte(g, (0, 0, 0.03 + k * paso), (ancho_e, 0.4, 0.03), c)
            if k == 4:
                continue
            for j in range(5):
                alto_l = paso * (0.55 + 0.08 * ((j * 7 + k * 3) % 4))
                dx = -ancho_e / 2 + 0.05 + (j + 0.5) * (ancho_e - 0.1) / 5
                parte(g, (dx, 0.02, 0.045 + k * paso + alto_l / 2), ((ancho_e - 0.1) / 5 * 0.92, 0.28, alto_l), libros[(j + k) % 5])
        alto = alto_e
    elif t == "cuadro":
        zc = float(o.get("z", 1.9))
        parte(g, (0, 0, zc), (1.0, 0.06, 1.3), "madera_oscura")
        parte(g, (0, -0.04, zc), (0.85, 0.02, 1.1), color_de(o, "celeste"))
    elif t == "ventana":
        parte(g, (0, 0, 1.7), (1.5, 0.12, 2.0), "blanco")
        parte(g, (0, -0.04, 1.7), (1.3, 0.1, 1.8), "celeste")
        parte(g, (0, -0.1, 1.7), (0.05, 0.04, 1.8), "blanco")
    elif t == "puerta":
        parte(g, (0, 0, 1.08), (1.1, 0.12, 2.16), "blanco")
        parte(g, (0, -0.04, 1.05), (0.95, 0.1, 2.1), color_de(o, "madera_oscura"))
        parte(g, (0.35, -0.11, 1.05), (0.08, 0.04, 0.08), "dorado")
    elif t == "cartel_pared":
        zc = float(o.get("z", 2.2))
        if es_el_estudio(o):  # el cartel del estudio jurídico es el logo, no un texto
            placa_logo(g, (0, -0.07, min(zc, 2.0)), 1.6, fondo_placa="blanco")
        else:
            parte(g, (0, -0.03, zc), (2.4, 0.06, 0.6), color_de(o, "navy"))
            texto(g, str(o.get("texto", "")).upper(), (0, -0.07, zc), 0.3, "blanco", ancho=2.2)
    elif t == "columna":
        parte(g, (0, 0, ALTO / 2), (0.5, 0.5, ALTO), color_de(o, "blanco"), "cil")
        alto = ALTO
    elif t == "papeles":
        for k in range(int(o.get("cantidad", 3))):
            parte(g, (k * 0.05, k * 0.03, float(o.get("z", 0.79)) + k * 0.006), (0.21, 0.297, 0.006), "blanco", rot=(0, 0, k * 7))
    elif t == "documento":
        tapa = mueble_debajo(o)
        # Sobre una mesa siempre se apoya, aunque la IA le haya puesto altura (06/12/2026, capítulo del alquiler: con
        # «z» salía el documento símbolo, parado y de 85 cm, al lado de la mesa).
        if tapa is not None:
            # Sobre una mesa: una hoja de verdad, apoyada, con renglones (antes era un cartel de 85 cm que flotaba).
            parte(g, (0, 0, tapa + 0.004), (0.24, 0.32, 0.008), "blanco")
            for k in range(5):
                parte(g, (0, 0.1 - k * 0.05, tapa + 0.009), (0.17 if k else 0.11, 0.012, 0.002), "gris")
            alto = tapa + 0.05
        else:
            # Sin mesa: una hoja de tamaño real (A4), nunca el cartel de 85 cm parado (Marco: «el papel siempre aparece
            # parado gigante; tenés que aprender la relación de las cosas»). Si alguien la lleva, va en su mano.
            parte(g, (0, 0, 0.004), (0.21, 0.297, 0.006), "blanco")
            for k in range(5):
                parte(g, (0, 0.09 - k * 0.045, 0.008), (0.15 if k else 0.1, 0.01, 0.002), "gris")
            alto = 0.05
    elif t == "lampara":
        # De escritorio si hay una mesa o un escritorio debajo; si no, de pie (antes quedaba flotando a 80 cm).
        sobre = "z" in o or mueble_debajo(o) is not None
        zc = float(o.get("z", 0.79)) if sobre else 1.25
        if not sobre:
            parte(g, (0, 0, 0.02), (0.32, 0.32, 0.04), "negro", "cil")
            parte(g, (0, 0, zc / 2), (0.04, 0.04, zc), "negro", "cil")
        parte(g, (0, 0, zc + 0.2), (0.04, 0.04, 0.4), "negro", "cil")
        parte(g, (0, 0, zc + 0.42), (0.3, 0.3, 0.18), color_de(o, "mostaza"), "cil")
    elif t == "arbol":
        parte(g, (0, 0, 0.7), (0.24, 0.24, 1.4), "madera_oscura", "cil")
        parte(g, (0, 0, 2.1), (1.8, 1.8, 1.8), color_de(o, "verde"), "bola")
        alto = 3.0
    elif t == "auto":
        c = color_de(o, "rojo")
        parte(g, (0, 0, 0.55), (1.8, 4.0, 0.6), c)
        parte(g, (0, 0.2, 1.08), (1.6, 2.0, 0.5), c)
        parte(g, (0, -0.82, 1.08), (1.5, 0.05, 0.42), "celeste")
        for dx in (-0.9, 0.9):
            for dy in (-1.3, 1.3):
                parte(g, (dx, dy, 0.35), (0.7, 0.7, 0.3), "negro", "cil", rot=(0, 90, 0))
        alto = 1.4
    elif t == "calle":
        largo_c = float(o.get("largo", 60))
        parte(g, (0, 0, 0.01), (7, largo_c, 0.02), "gris")
        for k in range(int(largo_c // 4)):
            parte(g, (0, -largo_c / 2 + 2 + k * 4, 0.025), (0.15, 1.6, 0.01), "blanco")
        for lado in (-4.5, 4.5):
            parte(g, (lado, 0, 0.08), (2.0, largo_c, 0.16), "gris_claro")
        alto = 0.2
    elif t == "edificio":
        alto = edificio(g, o)
    elif t == "cartel":
        c = color_de(o, "navy")
        for lado in (-0.7, 0.7):
            parte(g, (lado, 0, 1.0), (0.08, 0.08, 2.0), "negro")
        parte(g, (0, 0, 2.2), (2.0, 0.1, 0.7), c)
        texto(g, str(o.get("texto", "")).upper(), (0, -0.07, 2.2), 0.36, "blanco", ancho=1.85)
        alto = 2.6
    elif t == "balanza":
        c = color_de(o, "dorado")
        parte(g, (0, 0, 0.05), (0.9, 0.9, 0.1), c, "cil")
        parte(g, (0, 0, 0.85), (0.1, 0.1, 1.6), c, "cil")
        piv = pivote(g, ident, (0, 0, 1.65))
        parte(piv, (0, 0, 0), (2.0, 0.08, 0.08), c)
        for lado in (-0.95, 0.95):
            parte(piv, (lado, 0, -0.35), (0.02, 0.02, 0.7), "negro")
            parte(piv, (lado, 0, -0.72), (0.6, 0.6, 0.06), c, "cil")
        alto = 1.9
    elif t == "grua":
        c = color_de(o, "mostaza")
        altura = float(o.get("altura", 16))
        parte(g, (0, 0, altura / 2), (0.7, 0.7, altura), c)
        parte(g, (4, 0, altura + 0.3), (12, 0.5, 0.5), c)
        parte(g, (-2.5, 0, altura + 0.3), (3, 0.5, 0.5), c)
        parte(g, (-3.5, 0, altura - 0.3), (1.0, 0.9, 1.0), "gris")
        parte(g, (0, 0, altura + 1.4), (0.5, 0.5, 2.2), c)
        piv = pivote(g, ident, (8, 0, altura))
        parte(piv, (0, 0, -3), (0.04, 0.04, 6), "negro")
        parte(piv, (0, 0, -6.1), (0.4, 0.4, 0.3), "rojo")
        alto = altura + 2.5
    elif t == "moneda":
        parte(g, (0, 0, 0.35), (0.6, 0.6, 0.08), "dorado", "cil", rot=(90, 0, 0))
        texto(g, "$", (0, -0.05, 0.35), 0.35, "madera_oscura")
        alto = 0.7
    elif t == "martillo":
        parte(g, (0, 0, 0.82), (0.05, 0.05, 0.45), "madera_oscura", "cil", rot=(0, 90, 0))
        parte(g, (-0.22, 0, 0.82), (0.16, 0.16, 0.3), "madera_oscura", "cil")
        alto = 1.0
    elif t == "caja" and o.get("medidas"):
        alto = caja_grande(g, ident, o)
    elif t == "caja":
        parte(g, (0, 0, 0.3), (0.6, 0.6, 0.6), color_de(o, "arena"))
        parte(g, (0, -0.31, 0.45), (0.6, 0.02, 0.08), "madera_oscura")
        alto = 0.6
    elif t == "libre":
        # Lo que no tiene modelo, fabricado con piezas simples (la IA las describe como números; nunca código).
        alto = 0.3
        for pz in (o.get("piezas") or [])[:16]:
            try:
                an, pr, al = (max(0.02, min(3.0, float(pz.get(k, 0.3)))) for k in ("an", "pr", "al"))
                cx, cy, cz = (max(-2.0, min(3.5, float(pz.get(k, 0)))) for k in ("x", "y", "z"))
            except (TypeError, ValueError):
                continue
            forma = pz.get("forma") if pz.get("forma") in ("cil", "bola") else "caja"
            parte(g, (cx, cy, cz), (an, pr, al), color_de(pz, "gris"), forma)
            alto = max(alto, cz + al / 2)
    elif t == "planta":
        parte(g, (0, 0, 0.2), (0.4, 0.4, 0.4), "madera_oscura", "cil")
        parte(g, (0, 0, 0.7), (0.7, 0.7, 0.8), "verde", "bola")
        alto = 1.1
    elif t == "computadora":
        z = float(o.get("z", 0.75))
        parte(g, (0, 0, z + 0.25), (0.6, 0.04, 0.36), "negro")
        parte(g, (0, 0.03, z + 0.05), (0.08, 0.08, 0.1), "negro")
        alto = z + 0.45
    elif t == "impresora":
        parte(g, (0, 0, 0.5), (0.7, 0.7, 1.0), "gris_claro")
        parte(g, (0, -0.1, 1.03), (0.5, 0.4, 0.06), "gris")
        alto = 1.1
    elif t == "archivero":
        parte(g, (0, 0, 0.35), (0.45, 0.6, 0.7), "gris")
        for k in range(2):
            parte(g, (0, -0.305, 0.18 + k * 0.33), (0.3, 0.01, 0.04), "negro")
        alto = 0.7
    elif t == "sofa":
        c = color_de(o, "azul")
        parte(g, (0, 0, 0.22), (2.0, 0.9, 0.44), c)
        parte(g, (0, 0.38, 0.6), (2.0, 0.2, 0.7), c)
        for lado in (-0.95, 0.95):
            parte(g, (lado, 0, 0.45), (0.15, 0.9, 0.5), c)
        alto = 0.96
    elif t == "pizarra":
        parte(g, (0, 0, 1.2), (0.8, 0.04, 1.0), "blanco")
        for lado in (-0.35, 0.35):
            parte(g, (lado, 0.05, 0.6), (0.04, 0.04, 1.2), "gris")
        alto = 1.75
    elif t == "mostrador":
        parte(g, (0, 0, 0.55), (1.6, 0.8, 1.1), color_de(o, "madera"))
        parte(g, (0, 0, 1.12), (1.7, 0.9, 0.05), "blanco")
        alto = 1.17
    # ── De una casa (05/12/2026): el frente mira al sur (-y), como todo lo demás. ──
    elif t == "heladera":
        c = color_de(o, "blanco")
        parte(g, (0, 0.02, 0.9), (0.72, 0.64, 1.8), c)  # el cuerpo (adentro, blanco con estantes)
        for z in (0.45, 0.85, 1.4):
            parte(g, (0, -0.2, z), (0.62, 0.3, 0.02), "gris_claro")
        parte(g, (0, 0.05, 0.03), (0.66, 0.6, 0.06), "negro")  # zócalo
        # Las dos puertas giran desde la bisagra de la izquierda (abrir).
        for k, (z0, alto_p) in enumerate(((0.06, 1.14), (1.22, 0.56))):
            piv = pivote(g, ident if k == 0 else f"{ident}:f", (-0.36, -0.3, z0))
            parte(piv, (0.36, -0.03, alto_p / 2), (0.72, 0.06, alto_p), c)
            parte(piv, (0.63, -0.08, alto_p * (0.7 if k == 0 else 0.3)), (0.035, 0.04, min(0.45, alto_p * 0.6)), "gris")
        alto = 1.8
    elif t == "cocina":
        parte(g, (0, 0, 0.45), (0.62, 0.6, 0.9), color_de(o, "blanco"))
        parte(g, (0, 0, 0.91), (0.62, 0.6, 0.03), "negro")
        for dx in (-0.15, 0.15):
            for dy in (-0.13, 0.13):
                parte(g, (dx, dy, 0.93), (0.16, 0.16, 0.02), "gris", forma="cil")
        parte(g, (0, -0.302, 0.42), (0.46, 0.01, 0.3), "negro")  # vidrio del horno
        parte(g, (0, -0.32, 0.64), (0.4, 0.03, 0.025), "gris")
        for k in range(4):
            parte(g, (-0.21 + k * 0.14, -0.31, 0.8), (0.05, 0.05, 0.03), "negro", forma="cil", rot=(90, 0, 0))
        alto = 0.95
    elif t == "lavarropas":
        parte(g, (0, 0, 0.43), (0.6, 0.6, 0.86), color_de(o, "blanco"))
        parte(g, (0, -0.31, 0.42), (0.42, 0.42, 0.03), "gris", forma="cil", rot=(90, 0, 0))
        parte(g, (0, -0.32, 0.42), (0.3, 0.3, 0.02), "celeste", forma="cil", rot=(90, 0, 0))
        parte(g, (0, -0.302, 0.78), (0.5, 0.01, 0.1), "gris_claro")
        alto = 0.86
    elif t == "televisor":
        parte(g, (0, 0, 0.25), (1.5, 0.42, 0.5), color_de(o, "madera_oscura"))  # mueble de la tele
        tv = MUEBLES_DIR / "flat-screen-television-97b1f3.glb"
        if USAR_MUEBLES and tv.exists():
            try:
                importar_glb(g, tv, 0.5)
            except Exception as e_:
                print(f"  televisor con error ({e_}); uso el de bloques")
                tv = None
        if not (USAR_MUEBLES and tv and tv.exists()):
            parte(g, (0, 0.02, 0.92), (1.2, 0.05, 0.7), "negro")
            parte(g, (0, 0.05, 0.54), (0.3, 0.15, 0.06), "negro")
        alto = 1.3
    elif t == "cama":
        parte(g, (0, 0, 0.2), (1.5, 2.0, 0.4), color_de(o, "madera"))
        parte(g, (0, 0, 0.48), (1.42, 1.92, 0.18), "blanco")  # colchón
        parte(g, (0, -0.25, 0.59), (1.46, 1.3, 0.05), "azul")  # frazada
        parte(g, (0, 0.72, 0.62), (1.1, 0.35, 0.12), "crema")  # almohada
        parte(g, (0, 0.98, 0.6), (1.5, 0.06, 1.2), color_de(o, "madera"))  # respaldo, contra la pared
        alto = 1.2
    elif t == "sillon":
        c = color_de(o, "bordo")
        parte(g, (0, 0, 0.22), (0.85, 0.8, 0.44), c)
        parte(g, (0, 0.33, 0.62), (0.85, 0.16, 0.66), c)
        for lado in (-0.37, 0.37):
            parte(g, (lado, 0, 0.5), (0.12, 0.8, 0.36), c)
        alto = 0.95
    elif t == "notebook":
        z0 = mueble_debajo(o) or 0.76
        parte(g, (0, 0, z0 + 0.012), (0.34, 0.24, 0.022), "gris")
        parte(g, (0, 0.12, z0 + 0.13), (0.34, 0.015, 0.22), "gris", rot=(-12, 0, 0))
        parte(g, (0, 0.11, z0 + 0.13), (0.3, 0.005, 0.18), "celeste", rot=(-12, 0, 0))
        alto = z0 + 0.25
    ALTURAS[ident] = alto * e
    return g


# ── Lugar ────────────────────────────────────────────────────────────────────
lugar = spec.get("lugar", "sala")
afuera = lugar in ("calle", "obra")
ANCHO = float(spec.get("ancho", 8))
LARGO = float(spec.get("largo", 10))
ALTO = float(spec.get("alto", 3.4))

mundo = bpy.data.worlds.new("mundo")
esc.world = mundo
mundo.color = hex_rgb(COLORES.get(spec.get("cielo"), "#b9d6e8") if afuera else "#d8cdb8")
poner(sh, "background_type", "WORLD")


def luz_real():
    """Sol bajo de la tarde (sombras largas y suaves) y cielo en degradé; adentro, además, luz de techo."""
    sol = bpy.data.lights.new("sol", "SUN")
    sol.energy = (4.5 if afuera else 3.0) * SOL
    sol.angle = math.radians(8)
    sol.color = (1.0, 0.95, 0.86)
    so = bpy.data.objects.new("sol", sol)
    bpy.context.collection.objects.link(so)
    so.rotation_euler = (math.radians(55 if afuera else 30), 0, math.radians(-35))
    mundo.use_nodes = True
    nt = mundo.node_tree
    fondo = nt.nodes["Background"]
    if afuera:
        grad = nt.nodes.new("ShaderNodeTexGradient")
        coord = nt.nodes.new("ShaderNodeTexCoord")
        mapa = nt.nodes.new("ShaderNodeMapping")
        mapa.inputs["Rotation"].default_value = (0, math.radians(-90), 0)
        rampa = nt.nodes.new("ShaderNodeValToRGB")
        rampa.color_ramp.elements[0].color = (0.62, 0.78, 0.9, 1)
        rampa.color_ramp.elements[1].color = (0.16, 0.38, 0.68, 1)
        nt.links.new(coord.outputs["Generated"], mapa.inputs["Vector"])
        nt.links.new(mapa.outputs["Vector"], grad.inputs["Vector"])
        nt.links.new(grad.outputs["Fac"], rampa.inputs["Fac"])
        nt.links.new(rampa.outputs["Color"], fondo.inputs["Color"])
        fondo.inputs["Strength"].default_value = 1.0 * AMBIENTE
    else:
        fondo.inputs["Color"].default_value = (0.75, 0.68, 0.58, 1)
        fondo.inputs["Strength"].default_value = 0.6 * AMBIENTE
        techo = bpy.data.lights.new("techo", "AREA")
        techo.energy = 40 * ANCHO * LARGO * AMBIENTE
        techo.size = max(ANCHO, LARGO) * 0.7
        techo.color = (1.0, 0.96, 0.9)
        to = bpy.data.objects.new("techo", techo)
        bpy.context.collection.objects.link(to)
        to.location = (0, 0, ALTO - 0.05)


def kelvin(k):
    """Color de una luz por su temperatura (aproximación de Tanner Helland, 1000–12000 K)."""
    t = k / 100.0
    r = 1.0 if t <= 66 else min(1.0, 1.292936 * (t - 60) ** -0.1332047592)
    g = (0.390081579 * math.log(t) - 0.631841444) if t <= 66 else 1.129890861 * (t - 60) ** -0.0755148492
    b = 1.0 if t >= 66 else (0.0 if t <= 19 else 0.543206789 * math.log(t - 10) - 1.196254089)
    return (max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)))


# Receta de luz por lugar: temperatura de la principal y del contraluz, cuánto queda del cielo y de la luz de techo,
# y el color del acento del fondo. Lo cálido acerca (casa, estudio); lo frío aleja (fábrica, tribunal).
LUZ_LUGAR = {
    "oficina": {"k": 4800, "rim": 7500, "mundo": 0.3, "techo": 0.15, "sol": 0.5, "acento": 6500},
    "sala": {"k": 2600, "rim": 8000, "mundo": 0.12, "techo": 0.06, "sol": 0.0, "acento": 9000},
    "estudio": {"k": 3300, "rim": 6500, "mundo": 0.3, "techo": 0.15, "sol": 0.6, "acento": 2400},
    "biblioteca": {"k": 3000, "rim": 7000, "mundo": 0.25, "techo": 0.25, "sol": 0.4, "acento": 2400},
    "tribunal": {"k": 4200, "rim": 7000, "mundo": 0.3, "techo": 0.35, "sol": 0.6, "acento": 2800},
    "espera": {"k": 4500, "rim": 7000, "mundo": 0.35, "techo": 0.4, "sol": 0.4, "acento": 6000},
    "calle": {"k": 3600, "rim": 7500, "mundo": 0.75, "techo": 0, "sol": 1.0, "acento": 0},
    "obra": {"k": 4500, "rim": 7500, "mundo": 0.8, "techo": 0, "sol": 1.0, "acento": 0},
}


def area(nombre, energia, k, tam, pos, mira_a, sombra=True):
    luz = bpy.data.lights.new(nombre, "AREA")
    luz.energy = energia
    luz.size = tam
    luz.color = kelvin(k)
    poner(luz, "use_shadow", sombra)
    ob_ = bpy.data.objects.new(nombre, luz)
    bpy.context.collection.objects.link(ob_)
    ob_.location = pos
    d_ = Vector(mira_a) - Vector(pos)
    ob_.rotation_euler = d_.to_track_quat("-Z", "Y").to_euler()
    return ob_


def luz_cine():
    """P03: luz con dirección. Principal de costado y adelante (modela las caras), contraluz frío desde atrás (separa a
    las personas del fondo), rebote cálido desde abajo (en vez de relleno) y el cielo y el techo bajos, para que haya
    sombra y profundidad sin quedar a oscuras. Valores de partida tomados de aaksa/cinematicanimation (MIT), más claros:
    acá se explica, no es cine negro."""
    r = LUZ_LUGAR.get(lugar, LUZ_LUGAR["oficina"])
    for nombre_ in ("sol", "techo"):
        ob_ = bpy.data.objects.get(nombre_)
        if ob_ is not None:
            ob_.data.energy *= r["sol"] if nombre_ == "sol" else r["techo"]
    fondo_ = mundo.node_tree.nodes["Background"]
    fondo_.inputs["Strength"].default_value *= r["mundo"]
    centro = (0, 0.4, 1.2)
    if afuera:
        sol_ = bpy.data.objects.get("sol")
        if sol_ is not None:  # sol de la tarde, bajo y dorado: sombras largas que dan volumen
            sol_.rotation_euler = (math.radians(68), 0, math.radians(-40))
            sol_.data.color = kelvin(r["k"])
            sol_.data.energy = 5.0 * SOL
        area("contraluz", 900, r["rim"], 6, (4, 8, 5), centro)
        return
    escala_ = max(1.0, ANCHO * LARGO / 80)
    area("principal", 1100 * escala_, r["k"], 2.2, (-ANCHO * 0.32, -LARGO * 0.3, ALTO - 0.35), centro)
    area("contraluz", 650 * escala_, r["rim"], 1.6, (ANCHO * 0.3, LARGO * 0.38, ALTO - 0.3), centro)
    area("rebote", 160 * escala_, 2700, 3.0, (0, -0.6, 0.15), (0, -0.6, 3), sombra=False)
    if r["acento"]:  # un color lejos, sobre la pared del fondo: el fondo deja de ser plano
        area("acento", 260 * escala_, r["acento"], 1.2, (ANCHO * 0.25, LARGO / 2 - 0.6, ALTO - 0.4), (ANCHO * 0.25, LARGO / 2, 0.6), sombra=False)


if EEVEE:
    luz_real()
    if LUZ_CINE:
        luz_cine()
        # Medio punto menos de exposición: las paredes claras dejan de quemarse y aparecen las sombras.
        esc.view_settings.exposure = float(os.environ.get("EXPOSICION_3D", "-0.6"))
        # Sombras y luz rebotada con trazado de rayos en pantalla (contacto de pies y muebles con el piso).
        # (El trazado de rayos de Eevee sin pantalla sacaba cuadros oscuros vacíos en el benchmark: queda apagado.)
        poner(esc.eevee, "shadow_ray_count", 2)
        poner(esc.eevee, "shadow_step_count", 8)
        poner(esc.eevee, "shadow_pool_size", "1024")
        poner(esc.eevee, "use_shadows", True)
        # Sombras a media resolución (06/12/2026, capítulo del alquiler): con la resolución entera, en un cuarto grande con
        # muchos muebles la memoria de sombras de Eevee se llena y las luces quedan «en sombra»: tramos de segundos con
        # la escena a un 40 % de brillo que no se arreglan volviendo a sacar el cuadro. A media resolución se ve igual.
        poner(esc.eevee, "shadow_resolution_scale", float(os.environ.get("SOMBRA_3D", "0.5")))

if afuera:
    piso = grupo("suelo", (0, 0, 0))
    parte(piso, (0, 0, -0.05), (max(ANCHO, 80), max(LARGO, 120), 0.1), "arena" if lugar == "obra" else ("negro" if LUGAR_PROPIO else "gris_claro"))
    if LUGAR_PROPIO and lugar == "calle":
        # Asfalto oscuro con líneas blancas y vereda clara del lado de los edificios: la calle deja de ser un gris liso.
        parte(piso, (0, LARGO / 2 + 2, 0.01), (max(ANCHO, 80), 5, 0.02), "gris_claro")
        for x_ in range(-30, 31, 4):
            parte(piso, (x_, -LARGO / 4, 0.012), (2, 0.15, 0.02), "blanco")
    if EEVEE:
        # Ciudad de fondo: torres en dos filas detrás del lugar, para que el cielo nunca quede vacío.
        fondo_c = grupo("ciudad", (0, 0, 0))
        tonos = ["gris_claro", "celeste", "crema", "gris"]
        for fila, (y0, alto0) in enumerate(((LARGO / 2 + 14, 20), (LARGO / 2 + 30, 34))):
            for i in range(-6, 7):
                alto_t = alto0 + ((i * 7 + fila * 5) % 5) * 4
                x = i * 11 + fila * 5
                parte(fondo_c, (x, y0, alto_t / 2), (9, 9, alto_t), tonos[(i + fila) % len(tonos)])
                for p in range(2, int(alto_t // 3.2)):
                    parte(fondo_c, (x, y0 - 4.55, p * 3.2), (7.2, 0.1, 1.1), "celeste" if (i + p) % 4 else "mostaza")
else:
    cuarto = grupo("cuarto", (0, 0, 0))
    pisos = {"tribunal": "madera", "oficina": "madera", "biblioteca": "madera_oscura", "estudio": "madera"}
    if LUGAR_PROPIO:  # cada lugar con su piso: la fábrica de cemento, la casa de madera clara, el estudio de madera oscura
        pisos = {"tribunal": "madera", "oficina": "gris", "biblioteca": "madera_oscura", "estudio": "madera_oscura",
                 "sala": "madera", "espera": "gris_claro"}
    parte(cuarto, (0, 0, -0.05), (ANCHO, LARGO, 0.1), pisos.get(lugar, "arena"))
    pared = color_de(spec, "crema")
    if LUGAR_PROPIO and lugar == "oficina" and pared in ("gris_claro", "blanco", "crema"):
        pared = "gris"  # la fábrica: paredes de cemento, más oscuras que el estudio
    # Cuatro paredes más altas que el cuarto (sin techo: con techo, la sombra de Workbench oscurece todo) para que
    # la cámara nunca vea el cielo por arriba ni por detrás.
    alto_p = ALTO + 6
    caja_cuarto = [
        parte(cuarto, (0, LARGO / 2, alto_p / 2), (ANCHO, 0.15, alto_p), pared),
        parte(cuarto, (0, -LARGO / 2, alto_p / 2), (ANCHO, 0.15, alto_p), pared),
        parte(cuarto, (-ANCHO / 2, 0, alto_p / 2), (0.15, LARGO, alto_p), pared),
        parte(cuarto, (ANCHO / 2, 0, alto_p / 2), (0.15, LARGO, alto_p), pared),
    ]
    # Con Eevee el techo va siempre (la luz de techo queda debajo): así un plano bajo nunca ve el fondo gris.
    if EEVEE or spec.get("techo"):
        cielo_raso = parte(cuarto, (0, 0, ALTO + 0.05), (ANCHO, LARGO, 0.1), "blanco")
        caja_cuarto.append(cielo_raso)
        if EEVEE:
            # La luz de techo apunta para abajo y el cielorraso quedaba gris: que brille un poco, como uno real.
            m_ = bpy.data.materials.new("cielorraso")
            m_.use_nodes = True
            b_ = m_.node_tree.nodes.get("Principled BSDF")
            if b_:
                b_.inputs["Base Color"].default_value = (0.9, 0.88, 0.84, 1)
                for nombre_ in ("Emission Color", "Emission"):
                    if nombre_ in b_.inputs:
                        b_.inputs[nombre_].default_value = (0.95, 0.93, 0.9, 1)
                        break
                if "Emission Strength" in b_.inputs:
                    # Con la luz por lugar el techo casi no brilla: si no, lava todo el cuadro desde arriba.
                    b_.inputs["Emission Strength"].default_value = 0.25 if LUZ_CINE else 1.6
            cielo_raso.data.materials.clear()
            cielo_raso.data.materials.append(m_)
    if EEVEE:
        # Casa de muñecas: paredes y techo no hacen sombra, así el sol entra al cuarto y nada queda gris.
        for o_ in caja_cuarto:
            o_.visible_shadow = False
    parte(cuarto, (0, LARGO / 2 - 0.09, 0.06), (ANCHO, 0.04, 0.12), "madera_oscura")
    if LUGAR_PROPIO:
        # La pared del fondo, un tono más oscura que las otras: se retira y las personas se despegan de ella.
        fondo_p = caja_cuarto[0]
        m_f = bpy.data.materials.new("pared_fondo")
        base_ = COLORES.get(pared, "#e9dfc9")
        m_f.diffuse_color = tuple(c * 0.72 for c in hex_rgb(base_)[:3]) + (1,)
        m_f.use_nodes = True
        b_f = m_f.node_tree.nodes.get("Principled BSDF")
        if b_f:
            b_f.inputs["Base Color"].default_value = m_f.diffuse_color
            b_f.inputs["Roughness"].default_value = 0.8
        fondo_p.data.materials.clear()
        fondo_p.data.materials.append(m_f)
        # Zócalo, alfombra y guarda según el lugar: detalles chicos que dicen dónde estamos.
        if lugar in ("sala", "estudio", "biblioteca"):
            parte(cuarto, (0, 0.6, 0.006), (min(3.4, ANCHO * 0.5), min(2.4, LARGO * 0.3), 0.012), "bordo" if lugar == "sala" else "navy")
        if lugar == "oficina":  # franjas de seguridad en el piso y guarda en las paredes de la fábrica
            for x_ in (-ANCHO / 2 + 0.6, ANCHO / 2 - 0.6):
                parte(cuarto, (x_, 0, 0.004), (0.12, LARGO * 0.8, 0.008), "mostaza")
            parte(cuarto, (0, LARGO / 2 - 0.1, 1.1), (ANCHO, 0.04, 0.22), "mostaza")
            for x_ in (-ANCHO / 2 + 0.1, ANCHO / 2 - 0.1):
                parte(cuarto, (x_, 0, 1.1), (0.04, LARGO, 0.22), "mostaza")

PAREDES = {
    "norte": (lambda d: (d, LARGO / 2 - 0.08), 0),
    "oeste": (lambda d: (-ANCHO / 2 + 0.08, d), 90),
    "este": (lambda d: (ANCHO / 2 - 0.08, d), -90),
}

GRUPOS = {}
TODOS = []  # (tipo, grupo, spec) de cada objeto, con id o sin él (para los controles)
for o in spec.get("objetos", [])[:60]:
    g = objeto(o)
    TODOS.append((o.get("tipo"), g, o))
    if o.get("id"):
        GRUPOS[o["id"]] = g
# Lo que va embalado queda adentro de su caja y viaja con ella.
for o in spec.get("objetos", [])[:60]:
    if o.get("tipo") == "caja" and o.get("contiene") in GRUPOS and o.get("id") in GRUPOS:
        hijo = GRUPOS[o["contiene"]]
        hijo.parent = GRUPOS[o["id"]]
        hijo.location = (0, 0, 0.02)
        hijo.rotation_euler = (0, 0, 0)

# El estudio jurídico lleva el logo en la pared del fondo, donde menos lo tapan los muebles (a la altura de la cabeza
# de quien está parado, para que entre en los planos medios).
if lugar == "estudio" and not afuera:
    cerca = [Vector((gr.location.x, gr.location.y)) for _t, gr, _o in TODOS if gr.location.y > LARGO / 2 - 1.3]
    ancho_logo = min(1.7, ANCHO * 0.3)
    xs = [0.0, -ANCHO / 4, ANCHO / 4, -ANCHO / 3, ANCHO / 3]
    x_logo = max(xs, key=lambda x_: min([abs(v.x - x_) for v in cerca] or [9]) - abs(x_) * 0.05)
    marca = grupo("marca_estudio", (x_logo, LARGO / 2 - 0.07, 0))
    placa_logo(marca, (0, 0, 1.95), ancho_logo, fondo_placa="blanco")


def unir(padre):
    """Junta las piezas de un objeto en una sola malla (Workbench va mucho más rápido y usa menos memoria)."""
    textos = [h for h in padre.children if h.type == "FONT"]
    for tx in textos:
        with bpy.context.temp_override(active_object=tx, selected_objects=[tx], selected_editable_objects=[tx], object=tx):
            bpy.ops.object.convert(target="MESH")
    piezas = [h for h in padre.children if h.type == "MESH"]
    if len(piezas) < 2:
        return
    with bpy.context.temp_override(active_object=piezas[0], selected_objects=piezas, selected_editable_objects=piezas, object=piezas[0]):
        bpy.ops.object.join()


# Lo que se parte en la animación conserva sus piezas; el resto se une.
partidos = {a.get("id") for t in spec.get("tomas", []) for a in t.get("acciones", []) if a.get("accion") == "partir"}
for ob in [] if EEVEE else [o for o in bpy.data.objects if o.type == "EMPTY" and o.parent is None]:
    if ob.name in partidos:
        continue
    unir(ob)
    for h in list(ob.children):
        if h.type == "EMPTY":
            unir(h)

# ── Cámara (mira a un punto que también se mueve) ────────────────────────────
bpy.ops.object.empty_add(location=(0, 0, 1.4))
mira = bpy.context.object
mira.name = "mira"
bpy.ops.object.camera_add()
camara = bpy.context.object
esc.camera = camara
camara.data.sensor_width = 36
seguir = camara.constraints.new("TRACK_TO")
seguir.target = mira
seguir.track_axis = "TRACK_NEGATIVE_Z"
seguir.up_axis = "UP_Y"
if EEVEE:
    # Foco en lo que se mira: el fondo se desenfoca como en la referencia.
    camara.data.dof.use_dof = True
    camara.data.dof.focus_object = mira
    camara.data.dof.aperture_fstop = float(os.environ.get("DIAFRAGMA_3D", "4"))


def clave(obj, ruta, cuadro, valor=None):
    if valor is not None:
        setattr(obj, ruta, valor)
    obj.keyframe_insert(data_path=ruta, frame=cuadro)


# ── Etiquetas (píldora blanca con texto que mira a la cámara) ────────────────
def etiqueta(txt, pos, desde, hasta):
    txt = str(txt)[:26].upper()
    bpy.ops.object.empty_add(location=pos)
    e = bpy.context.object
    mirar = e.constraints.new("TRACK_TO")
    mirar.target = camara
    mirar.track_axis = "TRACK_Z"
    mirar.up_axis = "UP_Y"
    largo_t = 0.17 * len(txt) + 0.2
    parte(e, (0, 0, -0.03), (largo_t, 0.44, 0.04), "blanco")
    for lado in (-largo_t / 2, largo_t / 2):
        parte(e, (lado, 0, -0.03), (0.44, 0.44, 0.04), "blanco", "cil", rot=(0, 0, 0))
    texto(e, txt, (0, -0.01, 0.0), 0.24, "navy", plano=True)
    unir(e)
    # Aparece con un saltito y se va al terminar la toma.
    clave(e, "scale", 1, (0.0, 0.0, 0.0))
    clave(e, "scale", max(1, desde), (0.0, 0.0, 0.0))
    clave(e, "scale", desde + 5, (1.12, 1.12, 1.12))
    clave(e, "scale", desde + 8, (1.0, 1.0, 1.0))
    clave(e, "scale", max(desde + 9, hasta - 4), (1.0, 1.0, 1.0))
    clave(e, "scale", hasta, (0.0, 0.0, 0.0))


# ── Gestos de cuerpo (Eevee): poses de cadera, cuello y brazos, en grados (x adelante/atrás, y de costado, z giro) ──
# Brazo: x negativo lo levanta hacia adelante (-90 = horizontal, -170 = arriba). Cadera y cuello: x positivo, inclinarse.
G = {
    "gritar": [(6, {"cadera": (10, 0, 0), "cuello": (-8, 0, 0), "hd": (-88, 0, 0), "hi": (-10, 18, 0)}),
               "temblar", ("cara", "enojo")],
    "senalar": [(6, {"cadera": (4, 0, 0), "hd": (-90, 0, 0)}), ("cara", "serio")],
    "cabizbajo": [(12, {"cadera": (8, 0, 0), "cuello": (30, 0, 0), "hd": (-6, 0, -4), "hi": (-6, 0, 4)}), ("cara", "triste")],
    "entregar": [(8, {"cadera": (12, 0, 0), "cuello": (10, 0, 0), "hd": (-52, 0, 0)})],  # a la altura del pecho, no de la cara
    "dar_la_mano": [(8, {"cadera": (6, 0, 0), "hd": (-58, 0, -6)}), "estrechar", ("cara", "alegre")],
    "celebrar": [(6, {"cuello": (-12, 0, 0), "hd": (-165, -18, 0), "hi": (-165, 18, 0)}), "rebotar", ("cara", "alegre")],
    "golpear_mesa": [(6, {"cadera": (-4, 0, 0), "hd": (-120, 0, 0)}), (11, {"cadera": (14, 0, 0), "hd": (-40, 0, 0)}),
                     (17, {"cadera": (2, 0, 0), "hd": (-115, 0, 0)}), (22, {"cadera": (14, 0, 0), "hd": (-40, 0, 0)}), ("cara", "enojo")],
    "pensar": [(10, {"cuello": (10, 0, -10), "hd": (-55, 22, 0), "codo_hd": (115, 0, 0), "hi": (-12, 0, -5)}), ("cara", "serio")],
    "firmar": [(8, {"cadera": (20, 0, 0), "cuello": (20, 0, 0), "hd": (-55, 0, 0)}), "escribir"],
    "negar": [(4, {"cuello": (0, 0, 0)}), "no", ("cara", "serio")],
    "asentir": [(4, {"cuello": (0, 0, 0)}), "si", ("cara", "alegre")],
    "hablar": [(6, {"hd": (-50, 0, 8), "cuello": (-3, 0, 0)}), "explicar"],
    "llevar": [(6, {"cadera": (3, 0, 0), "hd": (-62, 0, 8), "hi": (-62, 0, -8)})],
    # Mira el celular (06/12/2026: el WhatsApp de la inmobiliaria no se veía): la mano al pecho y la cabeza baja.
    "celular": [(6, {"cuello": (22, 0, 0), "hd": (-75, 0, -30), "codo_hd": (70, 0, 0)}), ("cara", "serio")],
}
PIVOTES_CUERPO = ("cadera", "cuello", "hd", "hi")
# Con los personajes con esqueleto, estos gestos usan el movimiento del modelo en lugar de la pose armada.
CLIP_GESTO = {"celebrar": ("Victory", "loop")}  # Defeat abre los brazos: cabizbajo va con la pose de G
LLEVA = {}  # id del personaje → grupo que lleva en brazos
LLEVA_FIN = []  # (id, cuadro): al terminar la toma deja lo que lleva en el piso, al lado (si no, quedaba flotando)
GRANDES = set()  # quienes empujan una caja grande: al terminar la dejan donde está
EMPUJA = {}  # id del personaje → id de la caja grande que empuja


def dejar_lo_que_lleva():
    for ident, f in LLEVA_FIN:
        g, cosa = GRUPOS.get(ident), LLEVA.get(ident)
        if g is None or cosa is None or ident in GRANDES:
            continue
        esc.frame_set(f)
        lado = (math.cos(g.rotation_euler.z) * 0.55, math.sin(g.rotation_euler.z) * 0.55)
        clave(cosa, "location", max(1, f - 6), tuple(cosa.matrix_world.translation))
        clave(cosa, "location", f, (g.matrix_world.translation.x + lado[0], g.matrix_world.translation.y + lado[1], 0))


def poner_pose(P, f, pose):
    if "modelo" in P:
        pose_modelo(ANIM[P["modelo"]], f, pose)
        return
    for k in PIVOTES_CUERPO:
        x, y, z = pose.get(k, (0, 0, 0))
        clave(P[k], "rotation_euler", f, (math.radians(x), math.radians(y), math.radians(z)))


def cara(P, t0, t1, tipo):
    """Cejas y boca: enojo (cejas en V, boca grande), triste (cejas caídas hacia afuera), alegre (boca ancha), serio."""
    if "modelo" in P:
        return
    boca, cejas = P["boca"], P["cejas"]
    base_boca = tuple(boca.scale)
    giro = {"enojo": 24, "triste": -22, "serio": 10, "alegre": -6}.get(tipo, 0)
    boca_f = {"enojo": (1.3, 1, 4.5), "alegre": (1.6, 1, 1.6), "triste": (0.8, 1, 1), "serio": (1, 1, 1)}.get(tipo, (1, 1, 1))
    for f, activo in ((t0, False), (t0 + 5, True), (max(t0 + 6, t1 - 5), True), (t1, False)):
        clave(boca, "scale", f, tuple(b * (k if activo else 1) for b, k in zip(base_boca, boca_f)))
        for c in cejas:
            lado = 1 if c.location.x < 0 else -1
            clave(c, "rotation_euler", f, (0, math.radians(giro * lado if activo else 0), 0))


TELEFONOS = {}  # id del personaje → su celular (uno por persona, aparece en la mano cuando lo mira)
CEL_GESTOS = []  # (celular, persona, desde, hasta): con modelo, al final se pega al puño cuadro a cuadro


def celulares_a_la_mano():
    """Con el personaje con esqueleto, el celular va en el puño (Fist.L, el brazo del gesto), no en un punto fijo
    delante del pecho (quedaba a la altura de la boca, lejos de la mano). Se hace al final, con todo animado."""
    for tel, ident, f0, f1 in CEL_GESTOS:
        A = ANIM.get((PERSONAS.get(ident) or {}).get("modelo"))
        pb = A["arm"].pose.bones.get("Fist.L") if A else None
        if pb is None:
            continue
        arm = A["arm"]
        for f in range(f0, f1 + 1):
            esc.frame_set(f)
            cab = arm.matrix_world @ pb.head
            punta = arm.matrix_world @ pb.tail
            clave(tel, "location", f, tuple(cab + (punta - cab) * 0.7))


def telefono_en_mano(g, ident, t0, t1):
    """Un celular de verdad (7 × 15 cm, pantalla encendida) en la mano, delante del pecho, mientras dura el gesto: el
    mensaje que cuenta la voz se ve (con el globo del mensaje que pone la fábrica)."""
    tel = TELEFONOS.get(ident)
    if tel is None:
        tel = grupo(f"celular_{ident}", (0, 0, -5))
        parte(tel, (0, 0, 0), (0.075, 0.012, 0.15), "negro")
        pantalla = parte(tel, (0, 0.007, 0.004), (0.066, 0.002, 0.13), "blanco")
        if EEVEE and pantalla is not None:
            m_ = bpy.data.materials.new(f"pantalla_{ident}")
            m_.use_nodes = True
            b_ = m_.node_tree.nodes.get("Principled BSDF")
            if b_:
                b_.inputs["Base Color"].default_value = (0.85, 0.95, 0.9, 1)
                for nombre_ in ("Emission Color", "Emission"):
                    if nombre_ in b_.inputs:
                        b_.inputs[nombre_].default_value = (0.85, 0.97, 0.9, 1)
                        break
                if "Emission Strength" in b_.inputs:
                    b_.inputs["Emission Strength"].default_value = 2.5
            pantalla.data.materials.clear()
            pantalla.data.materials.append(m_)
        TELEFONOS[ident] = tel
    rz = g.rotation_euler.z
    frente = (math.sin(rz), -math.cos(rz))
    derecha = (math.cos(rz), math.sin(rz))
    pos = (g.location.x + frente[0] * 0.3 + derecha[0] * 0.05, g.location.y + frente[1] * 0.3 + derecha[1] * 0.05, 1.12)
    tel.rotation_euler = (math.radians(-35), 0, rz)
    # Fuera de cuadro hasta el gesto, en la mano mientras lo mira, y se guarda al terminar.
    clave(tel, "location", 1, (0, 0, -5))
    clave(tel, "location", max(1, t0 + 3), (0, 0, -5))
    clave(tel, "location", t0 + 4, pos)
    clave(tel, "rotation_euler", t0 + 4)
    clave(tel, "location", max(t0 + 5, t1 - 3), pos)
    clave(tel, "location", max(t0 + 6, t1 - 2), (0, 0, -5))
    # Aparece y se guarda de golpe: las curvas del celular quedan en CONSTANT al final (ver «curvas»).
    CEL_GESTOS.append((tel, ident, int(t0 + 4), int(max(t0 + 5, t1 - 3))))


def gesto(a, g, t0, t1, fin_toma):
    P = PERSONAS.get(a.get("id"))
    tipo = a.get("accion")
    if not P or tipo not in G:
        return
    # Se gira hacia a quien le habla (el giro más corto).
    otro = GRUPOS.get(a.get("a"))
    if otro is not None:
        ang = math.atan2(otro.location.x - g.location.x, -(otro.location.y - g.location.y))
        actual = g.rotation_euler.z
        while ang - actual > math.pi:
            ang -= 2 * math.pi
        while ang - actual < -math.pi:
            ang += 2 * math.pi
        clave(g, "rotation_euler", max(1, t0 - 2))
        r = g.rotation_euler.copy()
        r.z = ang
        clave(g, "rotation_euler", t0 + 6, r)
        if a.get("a") in PERSONAS:
            # Quien escucha también se gira hacia quien le habla (antes seguía mirando a la cámara).
            vuelta = math.atan2(g.location.x - otro.location.x, -(g.location.y - otro.location.y))
            actual = otro.rotation_euler.z
            while vuelta - actual > math.pi:
                vuelta -= 2 * math.pi
            while vuelta - actual < -math.pi:
                vuelta += 2 * math.pi
            clave(otro, "rotation_euler", max(1, t0 - 2))
            r2 = otro.rotation_euler.copy()
            r2.z = vuelta
            clave(otro, "rotation_euler", t0 + 10, r2)
    if "modelo" in P:
        A = ANIM[P["modelo"]]
        if tipo in CLIP_GESTO:
            clip, modo = CLIP_GESTO[tipo]
            segmento(A, t0, t1, clip, modo)
            return
        A["gestos"].append((t0, fin_toma if tipo == "llevar" else t1))
        if tipo == "gritar" and a.get("a") in PERSONAS and "modelo" in PERSONAS[a["a"]]:
            # Quien recibe el grito se encoge (y después queda abatido si el gesto sigue).
            B = ANIM[PERSONAS[a["a"]]["modelo"]]
            segmento(B, t0 + 4, t0 + 22, "RecieveHit", "una")
    if tipo == "celular":
        telefono_en_mano(g, a.get("id"), t0, t1)
    if tipo == "llevar":
        t1 = fin_toma
        caja = GRUPOS.get(a.get("objeto"))
        if caja is not None:
            LLEVA[a.get("id")] = caja
            if a.get("objeto") in CAJAS:
                GRANDES.add(a.get("id"))  # una caja grande va por el piso, delante: la empuja por su camino (mover)
                EMPUJA[a.get("id")] = a.get("objeto")
            else:
                tipo_obj = next((t_ for t_, gg, _o in TODOS if gg is caja), "")
                if tipo_obj in ("documento", "papeles"):
                    # Un papel se lleva en la mano, al costado y a la altura de la cintura (06/12/2026: el documento
                    # símbolo, de 85 cm, iba delante del pecho y le tapaba la cara).
                    rz = g.rotation_euler.z
                    lado = (math.cos(rz) * 0.32 + math.sin(rz) * 0.12, math.sin(rz) * 0.32 - math.cos(rz) * 0.12)
                    clave(caja, "location", max(1, t0 - 1))
                    clave(caja, "scale", max(1, t0 - 1))
                    clave(caja, "location", t0 + 6, (g.location.x + lado[0], g.location.y + lado[1], 0.55))
                    clave(caja, "scale", t0 + 6, (1, 1, 1))  # ya es de tamaño real
                else:
                    frente = (math.sin(g.rotation_euler.z) * 0.45, -math.cos(g.rotation_euler.z) * 0.45)
                    clave(caja, "location", max(1, t0 - 1))
                    clave(caja, "location", t0 + 6, (g.location.x + frente[0], g.location.y + frente[1], 0.75))
    for piv in PIVOTES_CUERPO if "modelo" not in P else ():
        OCUPADO.setdefault(P[piv].name, []).append((t0, t1))
    poner_pose(P, t0, {})
    pose = {}
    ultimo = t0
    for paso in G[tipo]:
        if isinstance(paso, tuple) and paso[0] == "cara":
            cara(P, t0, t1, paso[1])
        elif isinstance(paso, tuple):
            f, pose = paso
            if ACTUAR and ultimo == t0:  # P02: la primera pose llega en 3–6 cuadros y se sostiene (antes, de 6 a 12)
                f = max(3, int(round(f * 0.55)))
            ultimo = min(t1 - 2, t0 + f)
            poner_pose(P, ultimo, pose)
        else:
            # Movimiento que se repite mientras dura el gesto.
            f = ultimo + 4
            k = 0
            while f < t1 - 6:
                p2 = {kk: tuple(v) for kk, v in pose.items()}
                sig = 1 if k % 2 else -1
                if paso == "temblar":
                    p2["hd"] = (pose["hd"][0] + 12 * sig, 0, 0)
                    p2["cadera"] = (pose["cadera"][0] + 3 * sig, 0, 0)
                elif paso == "estrechar":
                    p2["hd"] = (pose["hd"][0] + 8 * sig, 0, pose["hd"][2])
                elif paso == "escribir":
                    p2["hd"] = (pose["hd"][0], 0, 8 * sig)
                elif paso == "no":
                    p2["cuello"] = (0, 0, 20 * sig)
                elif paso == "si":
                    p2["cuello"] = (12 if sig > 0 else -4, 0, 0)
                elif paso == "explicar":
                    p2["hd"] = (pose["hd"][0] + 14 * sig, 0, pose["hd"][2] + 6 * sig)
                elif paso == "rebotar" and "modelo" not in P:
                    clave(g, "location", f, (g.location.x, g.location.y, 0.12 if sig > 0 else 0))
                poner_pose(P, f, p2)
                f += 5 if paso in ("temblar", "no", "si") else 6
                k += 1
            if paso == "rebotar" and "modelo" not in P:
                clave(g, "location", f, (g.location.x, g.location.y, 0))
            poner_pose(P, max(ultimo + 1, t1 - 6), pose)
    poner_pose(P, max(ultimo + 2, t1 - 6), pose)
    poner_pose(P, t1, {})
    if tipo == "llevar":
        LLEVA_FIN.append((a.get("id"), t1))


# ── Lo que pasa en las historias (05/12/2026): abrir, desembalar, romper, caer, chocar ──
def girar_pivote(piv, eje, grados, t0, t1):
    clave(piv, "rotation_euler", 1, (0, 0, 0))
    clave(piv, "rotation_euler", max(1, t0))
    r = [0.0, 0.0, 0.0]
    r[eje] = math.radians(grados)
    clave(piv, "rotation_euler", max(t0 + 1, t1), tuple(r))


def abrir(ident, g, t0, t1):
    if ident in CAJAS:
        for piv, eje, ang in CAJAS[ident][0]:
            girar_pivote(piv, eje, ang, t0, t1)
        return
    piv = PIVOTES.get(ident)
    if piv is not None:
        girar_pivote(piv, 2, -105, t0, t1)


def desembalar(ident, t0, t1):
    """Se abren las tapas y las cuatro paredes caen hacia afuera: queda a la vista lo que tenía adentro."""
    if ident not in CAJAS:
        return
    tapas, paredes = CAJAS[ident]
    medio = t0 + (t1 - t0) // 3
    for piv, eje, ang in tapas:
        girar_pivote(piv, eje, ang, t0, medio)
    for k, (piv, eje, ang) in enumerate(paredes):
        girar_pivote(piv, eje, ang, medio + k * 2, t1 + k * 2)


def efecto(pos, radio, color, t0, t1, subir=0.0, desvio=(0.0, 0.0)):
    """Una bolita que aparece, se mueve y desaparece (humo, chispas, piezas que vuelan)."""
    bpy.ops.mesh.primitive_ico_sphere_add(radius=radio, subdivisions=1, location=pos)
    b = bpy.context.object
    b.data.materials.append(mat(color))
    clave(b, "scale", 1, (0, 0, 0))
    clave(b, "scale", max(1, t0), (0, 0, 0))
    clave(b, "scale", t0 + max(2, (t1 - t0) // 3), (1, 1, 1))
    clave(b, "scale", t1, (0, 0, 0))
    clave(b, "location", max(1, t0), pos)
    clave(b, "location", t1, (pos[0] + desvio[0], pos[1] + desvio[1], pos[2] + subir))
    return b


def romper(ident, g, t0, t1):
    """Lo que está roto se nota: tiembla, echa humo y chispas, aparece una rajadura y, si es de agua, gotea."""
    esc.frame_set(max(1, t0))  # dónde está en ese momento (la caja pudo haberla traído)
    w = g.matrix_world.translation.copy()
    alto = ALTURAS.get(ident, 1.0)
    base = g.location.copy()  # local: puede estar adentro de su caja
    for k in range(6):  # tiembla
        f = t0 + k * 3
        clave(g, "location", f, (base.x + (0.03 if k % 2 else -0.03), base.y, base.z))
    clave(g, "location", t0 + 18, tuple(base))
    # Heladera y lavarropas sin humo ni chispas (06/12/2026): el humo low-poly parecía una piedra flotando; se nota roto
    # por la rajadura, el temblor y el charco.
    de_agua = any(t == "heladera" or t == "lavarropas" for t, gg, _ in TODOS if gg is g)
    for k in range(0 if de_agua else 5):  # humo gris que sube
        f = t0 + 4 + k * 6
        efecto((w.x + (k - 2) * 0.08, w.y, w.z + alto + 0.05), 0.12 + 0.03 * k, "gris", f, f + 30, subir=0.7)
    for k in range(0 if de_agua else 6):  # chispas
        f = t0 + 2 + k * 3
        ang = k * 1.05
        efecto((w.x, w.y - 0.3, w.z + alto * 0.7), 0.03, "mostaza", f, f + 8, subir=0.25, desvio=(math.cos(ang) * 0.3, -0.15))
    # Una rajadura oscura en el frente.
    bpy.ops.object.empty_add(location=(0, 0, 0))
    raja = bpy.context.object
    raja.parent = g
    for k in range(3):
        parte(raja, (0.06 * k - 0.06, -0.4, alto * (0.55 + 0.08 * k)), (0.02, 0.02, 0.16), "negro", rot=(0, 25 if k % 2 else -25, 0))
    clave(raja, "scale", 1, (0, 0, 0))
    clave(raja, "scale", max(1, t0 + 3), (0, 0, 0))
    clave(raja, "scale", t0 + 6, (1, 1, 1))
    if de_agua:
        bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=0.01, vertices=16, location=(w.x + 0.1, w.y - 0.6, 0.006))
        charco = bpy.context.object
        charco.data.materials.append(mat("celeste"))
        clave(charco, "scale", 1, (0, 0, 1))
        clave(charco, "scale", max(1, t0 + 6), (0, 0, 1))
        clave(charco, "scale", t1 + 30, (1.4, 0.9, 1))


def caer(g, t0, t1):
    """Se cae hacia adelante y queda en el piso."""
    clave(g, "rotation_euler", max(1, t0))
    clave(g, "location", max(1, t0))
    r = g.rotation_euler.copy()
    r.x += math.radians(84)
    fin = t0 + max(6, min(t1 - t0, 12))
    clave(g, "rotation_euler", fin, r)
    clave(g, "location", fin, (g.location.x, g.location.y, g.location.z + 0.1))


def chocar(g, h, ident_h, t0, t1):
    """Un auto contra otro (o contra una persona): avanza, choca, el otro sale despedido, vuelan piezas y humo."""
    if h is None:
        return
    esc.frame_set(max(1, t0))
    p, q = g.matrix_world.translation.copy(), h.matrix_world.translation.copy()
    dx, dy = q.x - p.x, q.y - p.y
    d = math.hypot(dx, dy) or 1.0
    ux, uy = dx / d, dy / d
    contra_auto = any(t == "auto" for t, gg, _ in TODOS if gg is h)
    llega = max(0.0, d - (2.2 if contra_auto else 1.3))
    golpe = t0 + int((t1 - t0) * 0.6)
    ang = math.atan2(dx, -dy)
    clave(g, "rotation_euler", max(1, t0 - 1))
    r = g.rotation_euler.copy()
    r.z = ang
    clave(g, "rotation_euler", t0, r)
    clave(g, "location", t0)
    clave(g, "location", golpe, (p.x + ux * llega, p.y + uy * llega, g.location.z))
    clave(g, "location", golpe + 6, (p.x + ux * (llega - 0.3), p.y + uy * (llega - 0.3), g.location.z))
    # El otro sale despedido.
    clave(h, "location", golpe)
    clave(h, "rotation_euler", golpe)
    empuje = 0.9 if contra_auto else 1.4
    clave(h, "location", golpe + 10, (h.location.x + ux * empuje, h.location.y + uy * empuje, h.location.z))
    r2 = h.rotation_euler.copy()
    if contra_auto:
        r2.z += math.radians(22)
    else:
        r2.x += math.radians(84)
    clave(h, "rotation_euler", golpe + 10, r2)
    # Piezas que vuelan y humo en el punto del choque.
    cx, cy = p.x + ux * (llega + 1.0), p.y + uy * (llega + 1.0)
    for k in range(8):
        a_ = k * 0.8
        efecto((cx, cy, 0.8), 0.07, "gris_claro" if k % 2 else "negro", golpe, golpe + 20, subir=0.4,
               desvio=(math.cos(a_) * 1.2, math.sin(a_) * 1.2))
    for k in range(4):
        efecto((cx + (k - 1.5) * 0.3, cy, 1.0), 0.3, "gris", golpe + k * 3, golpe + 40, subir=1.4)


# ── Acciones sobre los objetos (quedan hechas para las tomas siguientes) ─────
def accion(a, inicio, fin_toma=None):
    g = GRUPOS.get(a.get("id"))
    if not g:
        return
    t0 = inicio + int(float(a.get("en", 0)) * FPS)
    t1 = t0 + max(4, int(float(a.get("dura", 1.0)) * FPS))
    tipo = a.get("accion")
    v = a.get("valor")
    if tipo in G:
        gesto(a, g, t0, t1, fin_toma or t1)
        return
    if tipo == "aparecer":
        final = tuple(g.scale)
        clave(g, "scale", 1, (0.0, 0.0, 0.0))
        clave(g, "scale", t0, (0.0, 0.0, 0.0))
        clave(g, "scale", t1, final)
    elif tipo == "desaparecer":
        clave(g, "scale", t0)
        clave(g, "scale", t1, (0.0, 0.0, 0.0))
    elif tipo in ("subir", "bajar"):
        d = float(v or 1.5) * (1 if tipo == "subir" else -1)
        clave(g, "location", t0)
        clave(g, "location", t1, (g.location.x, g.location.y, g.location.z + d))
    elif tipo == "mover" and a.get("salto"):
        # Aparece ahí en el corte (llega por la puerta): sin caminar.
        hasta = a.get("hasta") or [g.location.x, g.location.y]
        clave(g, "location", max(1, t0 - 1))
        clave(g, "location", t0, (float(hasta[0]), float(hasta[1]), g.location.z))
        lleva = LLEVA.get(a.get("id"))
        if lleva is not None:
            clave(lleva, "location", max(1, t0 - 1))
            clave(lleva, "location", t0, (float(hasta[0]) + 0.9, float(hasta[1]), lleva.location.z))
    elif tipo == "mover":
        hasta = a.get("hasta") or [g.location.x, g.location.y]
        # Puntos de paso que calculó el director esquivando muebles y personas (05/12/2026); sin ruta, derecho.
        ruta = [p_ for p_ in (a.get("ruta") or []) if isinstance(p_, (list, tuple)) and len(p_) >= 2] or [hasta]

        def adentro_(p_):  # adentro nadie atraviesa una pared: si «sale», camina hasta cerca de la pared
            if afuera:
                return (float(p_[0]), float(p_[1]))
            return (max(-ANCHO / 2 + 0.7, min(ANCHO / 2 - 0.7, float(p_[0]))),
                    max(-LARGO / 2 + 0.7, min(LARGO / 2 - 0.7, float(p_[1]))))
        puntos = [(g.location.x, g.location.y)] + [adentro_(p_) for p_ in ruta]
        tramos = [math.hypot(q[0] - p_[0], q[1] - p_[1]) for p_, q in zip(puntos, puntos[1:])]
        total = sum(tramos) or 1e-6
        fin = puntos[-1]
        dx, dy = fin[0] - puntos[0][0], fin[1] - puntos[0][1]
        z = g.location.z
        A = ANIM.get(a.get("id"))
        antes = g.rotation_euler.copy()

        def angulo(ang, ref):
            while ang - ref > math.pi:
                ang -= 2 * math.pi
            while ang - ref < -math.pi:
                ang += 2 * math.pi
            return ang
        if A is not None and total > 0.3:
            rapido = total / max(0.1, (t1 - t0) / FPS) > 2.2
            lleva_ = a.get("id") in LLEVA
            segmento(A, t0, t1, ("Run_Carry" if lleva_ else "Run") if rapido else ("Walk_Carry" if lleva_ else "Walk"))
            clave(g, "rotation_euler", max(1, t0 - 1), antes)
        clave(g, "location", t0)
        hecho, ref = 0.0, antes.z
        for i, (p_, q) in enumerate(zip(puntos, puntos[1:])):
            f0 = t0 + int(round((t1 - t0) * hecho / total))
            hecho += tramos[i]
            f1 = t0 + int(round((t1 - t0) * hecho / total))
            if A is not None and tramos[i] > 0.05:
                # Gira hacia donde va en cada tramo (en 5 cuadros, como una persona que dobla).
                ref = angulo(math.atan2(q[0] - p_[0], -(q[1] - p_[1])), ref)
                r = antes.copy()
                r.z = ref
                clave(g, "rotation_euler", min(f1, f0 + 5), r)
                clave(g, "rotation_euler", max(f0 + 5, f1 - 3) if f1 - f0 > 10 else f1, r)
            if f1 > f0:
                clave(g, "location", f1, (q[0], q[1], z))
        clave(g, "location", t1, (fin[0], fin[1], z))
        if A is not None and total > 0.3:
            # Al llegar mira a quien vino a ver; si no, vuelve a como estaba.
            otro = GRUPOS.get(a.get("mira")) if a.get("mira") else None
            r = antes.copy()
            if otro is not None:
                r.z = angulo(math.atan2(otro.location.x - fin[0], -(otro.location.y - fin[1])), ref)
            else:
                r.z = angulo(antes.z, ref)
            clave(g, "rotation_euler", t1 + 8, r)
            g.rotation_euler = r
        lleva = LLEVA.get(a.get("id"))
        if lleva is not None and EMPUJA.get(a.get("id")) in MEDIDAS_CAJA:
            # La caja grande va por el piso, delante de quien la empuja, por el mismo camino (como el director la
            # calcula: delante = 0,45 m + media caja, en la dirección de cada tramo).
            delante = 0.45 + MEDIDAS_CAJA[EMPUJA[a.get("id")]][1] / 2
            hecho = 0.0
            for i, (p_, q) in enumerate(zip(puntos, puntos[1:])):
                if tramos[i] < 0.05:
                    hecho += tramos[i]
                    continue
                ux, uy = (q[0] - p_[0]) / tramos[i], (q[1] - p_[1]) / tramos[i]
                f0 = t0 + int(round((t1 - t0) * hecho / total))
                hecho += tramos[i]
                f1 = t0 + int(round((t1 - t0) * hecho / total))
                clave(lleva, "location", max(1, f0), (p_[0] + ux * delante, p_[1] + uy * delante, lleva.location.z))
                clave(lleva, "location", max(f0 + 1, f1), (q[0] + ux * delante, q[1] + uy * delante, lleva.location.z))
        elif lleva is not None:
            clave(lleva, "location", t0)
            clave(lleva, "location", t1, (lleva.location.x + dx, lleva.location.y + dy, lleva.location.z))
    elif tipo == "abrir":
        abrir(a.get("id"), g, t0, t1)
    elif tipo == "desembalar":
        desembalar(a.get("id"), t0, t1)
    elif tipo == "romper":
        romper(a.get("id"), g, t0, t1)
    elif tipo == "caer":
        caer(g, t0, t1)
    elif tipo == "chocar":
        chocar(g, GRUPOS.get(a.get("a")), a.get("a"), t0, t1)
    elif tipo == "girar":
        clave(g, "rotation_euler", t0)
        r = g.rotation_euler.copy()
        r.z += math.radians(float(v or 360))
        clave(g, "rotation_euler", t1, r)
    elif tipo == "saltar":
        z = g.location.z
        clave(g, "location", t0)
        clave(g, "location", (t0 + t1) // 2, (g.location.x, g.location.y, z + float(v or 0.5)))
        clave(g, "location", t1, (g.location.x, g.location.y, z))
    elif tipo == "inclinar":
        piv = PIVOTES.get(a.get("id"), g)
        clave(piv, "rotation_euler", t0)
        r = piv.rotation_euler.copy()
        if piv is g:
            r.x += math.radians(float(v or 12))
        else:
            r.y += math.radians(float(v or 12))
        clave(piv, "rotation_euler", t1, r)
    elif tipo == "partir":
        f = float(v or 0.6)
        for h in [h for h in g.children if h.type == "MESH"]:
            clave(h, "location", t0)
            p = h.location.copy()
            clave(h, "location", t1, (p.x * (1 + f), p.y * (1 + f), p.z * (1 + f) + f * 0.6))


# ── Tomas ────────────────────────────────────────────────────────────────────
def libre(desde, hacia):
    """Cámara sin nada en el medio, como en los videojuegos: si entre lo que mira y la cámara hay una pared, una
    columna o un mueble, la acerca hasta antes del choque. Adentro, además, nunca por encima del techo."""
    cam = Vector(tuple(float(v) for v in desde))
    obj = Vector(tuple(float(v) for v in hacia))
    if not afuera:
        # En un cuarto de 3 m, la cámara a la altura de los ojos (más arriba roza el techo y lo desenfoca encima).
        cam.z = min(cam.z, max(1.5, ALTO - 0.75))
    rayo = cam - obj
    largo = rayo.length
    if largo < 0.6:
        return tuple(cam), tuple(obj)
    rayo.normalize()
    capa = bpy.context.evaluated_depsgraph_get()
    # Arranca a 0,45 m del punto mirado (si no, choca con el mismo personaje o el objeto que mira).
    inicio_ = obj + rayo * 0.45
    for _ in range(3):
        golpe, punto_, _n, _i, ob, _m = esc.ray_cast(capa, inicio_, rayo, distance=max(0.0, (cam - inicio_).length))
        if not golpe:
            break
        raiz = ob
        while raiz is not None and raiz.parent is not None:
            raiz = raiz.parent
        if raiz is not None and any(k.type == "TRACK_TO" for k in raiz.constraints):  # una etiqueta flotante
            inicio_ = punto_ + rayo * 0.05
            continue
        cerca = max(0.8, (punto_ - obj).length - 0.3)
        print(f"  cámara acercada de {largo:.1f} a {cerca:.1f} m (choca con {ob.name if ob else '?'})")
        cam = obj + rayo * cerca
        break
    # Nada pegado a la lente (una columna o una pared a 40 cm se ve como un velo gris desenfocado): si algo está
    # muy cerca, la cámara se corre hacia lo que mira, de a 25 cm.
    for _ in range(8):
        cerca_ = False
        for d_ in (Vector((1, 0, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), Vector((0, -1, 0)), Vector((0, 0, 1))):
            golpe, _p, _n, _i, ob, _m = esc.ray_cast(capa, cam, d_, distance=0.45)
            if golpe and not (ob is not None and ob.name.startswith("piso")):
                cerca_ = True
                break
        if not cerca_ or (obj - cam).length < 1.0:
            break
        cam = cam + (obj - cam).normalized() * 0.25
    return tuple(cam), tuple(obj)


RAICES_PERSONAS = {GRUPOS[i].name for i, P in PERSONAS.items() if i in GRUPOS}


def raiz_de(ob):
    while ob is not None and ob.parent is not None:
        ob = ob.parent
    return ob


def ve(cam, punto):
    """P06 (control de cámara): qué hay entre la cámara y el punto. 'ok', 'tapado' (un mueble o una pared en el
    medio) o 'adentro' (la cámara quedó dentro de un objeto: el rayo sale por una cara de atrás)."""
    cam, punto = Vector(cam), Vector(punto)
    d_ = punto - cam
    largo_ = d_.length
    if largo_ < 0.3:
        return "ok"
    d_.normalize()
    capa_ = bpy.context.evaluated_depsgraph_get()
    golpe, _p, normal, _i, ob, _m = esc.ray_cast(capa_, cam + d_ * 0.02, d_, distance=largo_ - 0.4)
    if not golpe:
        return "ok"
    raiz = raiz_de(ob)
    if os.environ.get("DEPURAR_CAMARA_3D"):
        print(f"    golpe {ob.name if ob else '?'} (raíz {raiz.name if raiz else '?'})")
    if raiz is not None and (raiz.name in RAICES_PERSONAS or any(k.type == "TRACK_TO" for k in raiz.constraints)):
        return "ok"
    return "adentro" if normal.dot(d_) > 0 else "tapado"


def cuerpo_visible(cam, h):
    """Rayos a la cabeza, el pecho y la cintura del sujeto, al centro y a 20 cm de cada lado: 'adentro' si la cámara
    quedó dentro de algo, 'tapado' si dos rayos o más chocan antes de llegar, si no 'ok'."""
    lado = Vector(((Vector(h) - Vector(cam)).y, -(Vector(h) - Vector(cam)).x, 0))
    lado = lado.normalized() * 0.2 if lado.length else Vector((0.2, 0, 0))
    # La cámara dentro del cuerpo de otro personaje (el plano por encima del hombro, demasiado pegado) sale oscura.
    for raiz in RAICES_PERSONAS:
        ob_ = bpy.data.objects.get(raiz)
        if ob_ is None:
            continue
        pos = ob_.matrix_world.translation
        if math.hypot(cam[0] - pos.x, cam[1] - pos.y) < 0.42 and cam[2] < pos.z + 2.0:
            return "adentro"
    estados = []
    for dz in (0.45, 0.15, -0.3, -0.7):  # cabeza (los personajes son cabezones), cara, pecho y cintura
        for dx in (-1, 0, 1):
            q = Vector(h) + Vector((0, 0, dz)) + lado * dx
            q.z = max(0.4, q.z)
            estados.append(ve(cam, tuple(q)))
    if os.environ.get("DEPURAR_CAMARA_3D"):
        print(f"  rayos desde {tuple(round(x, 2) for x in cam)} a {tuple(round(x, 2) for x in h)}: {estados}")
    if "adentro" in estados[3:6] or estados.count("adentro") >= 3:
        return "adentro"
    # Con dos rayos tapados ya se nota (una lámpara delante de media cara); antes hacía falta más de un tercio.
    return "tapado" if sum(e != "ok" for e in estados) >= 2 else "ok"


def cuadro_pegado(cam, hacia):
    """Un mueble o una pared pegada a la cámara que llena el cuadro (la pizarra de cerca): rayos repartidos por el
    cuadro; si un cuarto o más choca a menos de 1,3 m, el plano no sirve (una moneda grande tapaba media pantalla)."""
    adelante = Vector(hacia) - Vector(cam)
    if adelante.length < 0.1:
        return False
    adelante.normalize()
    der = adelante.cross(Vector((0, 0, 1)))
    if der.length < 1e-3:
        return False
    der.normalize()
    arriba = der.cross(adelante)
    medio_alto = 18 / camara.data.lens
    medio_ancho = medio_alto * ANCHO_PX / ALTO_PX
    capa_ = bpy.context.evaluated_depsgraph_get()
    golpes = total = 0
    for fy in (-0.7, -0.25, 0.25, 0.7):
        for fx in (-0.7, 0, 0.7):
            d_ = (adelante + der * fx * medio_ancho + arriba * fy * medio_alto).normalized()
            total += 1
            if esc.ray_cast(capa_, Vector(cam) + d_ * 0.02, d_, distance=1.3)[0]:
                golpes += 1
    return golpes >= total / 4


def en_cuadro(cam, hacia, punto, margen=0.12):
    """Si el punto cae adentro del cuadro de una cámara en `cam` que mira a `hacia` (con un margen del borde)."""
    adelante = Vector(hacia) - Vector(cam)
    if adelante.length < 0.1:
        return True
    adelante.normalize()
    der = adelante.cross(Vector((0, 0, 1)))
    if der.length < 1e-3:
        return True
    der.normalize()
    arriba = der.cross(adelante)
    v = Vector(punto) - Vector(cam)
    z = v.dot(adelante)
    if z < 0.2:
        return False
    medio_alto = 18 / camara.data.lens
    medio_ancho = medio_alto * ANCHO_PX / ALTO_PX
    return abs(v.dot(der) / z) < medio_ancho * (1 - margen) and abs(v.dot(arriba) / z) < medio_alto * (1 - margen)


def sujeto_de(punto, f):
    """La persona más cercana al punto al que apunta la cámara (el sujeto del plano), o None."""
    esc.frame_set(f)
    mejor, dist = None, 1.6
    for i in PERSONAS:
        if i not in GRUPOS:
            continue
        pos = GRUPOS[i].matrix_world.translation
        d_ = math.hypot(pos.x - punto[0], pos.y - punto[1])
        if d_ < dist:
            mejor, dist = i, d_
    return mejor


def seguir_sujeto(ident, f0, f1, d0, h0, d1, h1):
    """P01: si el sujeto camina y se sale del cuadro (la cámara quedaba mirando un cuarto vacío), la mira lo sigue.
    Devuelve cuántas veces tuvo que corregir."""
    g_ = GRUPOS[ident]
    pecho = ALTURAS.get(ident, 1.7) * 0.55
    correcciones = 0
    cuadros = list(range(f0 + 10, f1, 10)) + [f1]
    for f in cuadros:
        t = (f - f0) / max(1, f1 - f0)
        s_ = (1 - math.cos(math.pi * t)) / 2  # el mismo arranque y frenado suave de las claves
        d_ = Vector(d0).lerp(Vector(d1), s_)
        h_ = Vector(h0).lerp(Vector(h1), s_)
        esc.frame_set(f)
        p_ = g_.matrix_world.translation + Vector((0, 0, pecho))
        if not en_cuadro(d_, h_, p_):
            clave(mira, "location", f, (p_.x, p_.y, h_.z))
            correcciones += 1
    return correcciones


def de_espaldas(cam, ident):
    """Si la cámara le ve la espalda a la persona (de perfil sirve). Con rotación z = 0 las personas miran a -y."""
    g_ = GRUPOS.get(ident)
    if g_ is None:
        return False
    th = g_.matrix_world.to_euler().z
    frente = Vector((math.sin(th), -math.cos(th)))
    hacia_cam = Vector((cam[0] - g_.matrix_world.translation.x, cam[1] - g_.matrix_world.translation.y))
    if hacia_cam.length < 0.1:
        return False
    return frente.dot(hacia_cam.normalized()) < -0.25


def mirar_libre(desde, hacia, f, sujeto=None):
    """P01: si la cámara quedó tapada, adentro de algo o tuvo que pegarse al personaje, gira alrededor del sujeto
    (misma distancia y altura) hasta encontrar un lado libre. Mira el cuerpo del sujeto, no el punto al que apunta la
    cámara (con la composición descentrada, ese punto está corrido a un costado)."""
    esc.frame_set(f)
    suj = Vector(sujeto if sujeto is not None else hacia)
    d0, h0 = libre(desde, hacia)
    v = Vector(desde) - Vector(hacia)
    estado = cuerpo_visible(d0, tuple(suj))
    if estado == "ok" and (Vector(d0) - Vector(h0)).length < 0.7 * v.length:
        estado = "acercada"
    if estado == "ok" and cuadro_pegado(d0, h0):
        estado = "pegada"
    # Marco (05/12/2026): Martín y el abogado quedaban de espaldas. La cara del sujeto tiene que verse.
    quien_ = sujeto_de(tuple(suj), f)
    if estado == "ok" and quien_ and de_espaldas(d0, quien_):
        estado = "espaldas"
    if estado == "ok":
        return d0, h0, "ok"
    for grados in (25, -25, 45, -45, 70, -70, 100, -100, 135, -135):
        R = Matrix.Rotation(math.radians(grados), 3, "Z")
        d_r = suj + R @ (Vector(desde) - suj)
        h_r = suj + R @ (Vector(hacia) - suj)
        d1, h1 = libre(tuple(d_r), tuple(h_r))
        # Un lado donde la cámara tiene que pegarse al personaje no sirve (el plano medio se volvía un primer plano).
        if (Vector(d1) - Vector(h1)).length < 0.7 * v.length:
            continue
        if cuerpo_visible(d1, tuple(suj)) == "ok" and not cuadro_pegado(d1, h1) and not (quien_ and de_espaldas(d1, quien_)):
            print(f"  cámara girada {grados}° (estaba {estado})")
            return d1, h1, f"girada {grados}"
    return d0, h0, estado


def componer(c, k):
    """P01: lentes por tamaño de plano (nada más angular que 24 mm: deforma), sujeto descentrado (al 38 % o 62 % del
    ancho, con aire hacia donde mira) y, si la cámara está quieta, un acercamiento lento del 6 %."""
    c = dict(c)
    lente = float(c.get("lente", 28))
    if lente < 24:
        f_ = 24 / lente
        for a_, b_ in (("desde", "hacia"), ("hasta", "hacia_final")):
            if c.get(a_) and c.get(b_ if c.get(b_) else "hacia"):
                h_ = Vector(c.get(b_) or c["hacia"])
                c[a_] = list(h_ + (Vector(c[a_]) - h_) * f_)
        c["lente"] = lente = 24
    d_, h_ = Vector(c.get("desde", [0, -3, 1.6])), Vector(c.get("hacia", [0, 0, 1.4]))
    c["_sujeto"], c["_sujeto_final"] = list(h_), list(c.get("hacia_final") or h_)
    hasta_ = Vector(c.get("hasta", c.get("desde", [0, -3, 1.6])))
    if (hasta_ - d_).length < 0.05:
        c["hasta"] = list(d_ + (h_ - d_) * 0.06)
    if not c.get("dos"):  # en el plano de dos, el centro ya está entre los dos
        dist = (h_ - d_).length
        medio_ancho = dist * 18 / lente * (ANCHO_PX / ALTO_PX)
        lado = Vector(((h_ - d_).y, -(h_ - d_).x, 0))
        if lado.length > 0:
            lado.normalize()
            corrida = lado * (0.24 * medio_ancho * (1 if k % 2 else -1))
            for clave_ in ("hacia", "hacia_final"):
                if c.get(clave_):
                    c[clave_] = list(Vector(c[clave_]) + corrida)
    return c


def escuchan(toma, ini, fin):
    """P02: quien escucha también actúa. Mientras otro habla, grita o explica, mira hacia él y asiente de a ratos."""
    hablan = [a for a in toma.get("acciones", []) if a.get("accion") in ("hablar", "gritar", "senalar", "entregar") and a.get("id") in PERSONAS]
    ocupados = {}
    for a in toma.get("acciones", []):
        t0_ = ini + int(float(a.get("en", 0)) * FPS)
        ocupados.setdefault(a.get("id"), []).append((t0_, t0_ + int(float(a.get("dura", 1)) * FPS)))
    extra = []
    for a in hablan:
        t0_ = float(a.get("en", 0))
        dura_ = float(a.get("dura", 2))
        for oyente in [i for i in PERSONAS if i != a.get("id") and i in GRUPOS]:
            go, gh = GRUPOS[oyente], GRUPOS[a["id"]]
            if (go.location - gh.location).length > 4.5:
                continue
            ini_o = ini + int((t0_ + 0.5) * FPS)
            fin_o = min(fin - 2, ini_o + int(min(2.2, dura_) * FPS))
            if fin_o - ini_o < FPS or any(not (fin_o < x or ini_o > y) for x, y in ocupados.get(oyente, [])):
                continue
            extra.append({"id": oyente, "accion": "asentir", "a": a["id"], "en": t0_ + 0.5, "dura": (fin_o - ini_o) / FPS})
            ocupados.setdefault(oyente, []).append((ini_o, fin_o))
    return extra


CONTROL = {"camara": [], "flotantes": []}
# Cada persona arranca mirando hacia donde la puso el director: sin esta clave, el primer giro de una toma posterior
# (girarse hacia un papel en la toma 2) valía desde el cuadro 1 y en la toma 1 quedaba de espaldas (capítulo del alquiler).
for ident_ in PERSONAS:
    if ident_ in GRUPOS:
        clave(GRUPOS[ident_], "rotation_euler", 1)
tomas = spec.get("tomas", [])
cuadro = 1
rangos = []
# Planos que quedan de verdad (sin los cortes descartados): el storyboard saca un cuadro del medio de cada uno.
PLANOS = []
for k, toma in enumerate(tomas):
    n = max(FPS, int(math.ceil(float(toma.get("segundos", 5)) * FPS)))
    ini, fin = cuadro, cuadro + n - 1
    c = toma.get("camara", {})
    acciones_ = toma.get("acciones", [])[:8]
    if ACTUAR:
        acciones_ = acciones_ + escuchan(toma, ini, fin)
    for a in acciones_:
        accion(a, ini, fin)
    # Planos de la toma: el principal y los cortes (cada uno con su recorrido; entre uno y otro, corte seco).
    planos_ = [(ini, c)]
    for corte in (c.get("cortes") or [])[:3]:
        f = ini + int(float(corte.get("en", 0)) * FPS)
        if planos_[-1][0] + FPS <= f <= fin - FPS:
            planos_.append((f, corte))
    lente_prev = float(c.get("lente", 28))
    for j, (f0, cam) in enumerate(planos_):
        f1 = planos_[j + 1][0] - 1 if j + 1 < len(planos_) else fin
        if CAMARA_CINE:
            cam = componer(cam, k * 4 + j)
        camara.data.lens = float(cam.get("lente", 28))
        camara.data.keyframe_insert(data_path="lens", frame=f0)
        desde_, hacia_ = cam.get("desde", [0, -LARGO / 2 + 1, 1.6]), cam.get("hacia", [0, LARGO / 2, 1.4])
        hasta_, hacia_f = cam.get("hasta", desde_), cam.get("hacia_final", hacia_)
        if CAMARA_CINE:
            s0, s1 = cam.get("_sujeto", hacia_), cam.get("_sujeto_final", hacia_f)
            d0, h0, e0 = mirar_libre(desde_, hacia_, f0, s0)
            if e0.startswith("girada"):  # el recorrido gira con la cámara, alrededor del sujeto
                R_ = Matrix.Rotation(math.radians(float(e0.split()[1])), 3, "Z")
                hasta_ = tuple(Vector(s1) + R_ @ (Vector(hasta_) - Vector(s1)))
                hacia_f = tuple(Vector(s1) + R_ @ (Vector(hacia_f) - Vector(s1)))
            # El movimiento termina antes del corte (8 cuadros quieta) y no arranca de golpe.
            f1m = f1 - 8 if f1 - f0 > 36 else f1
            d1, h1, e1 = mirar_libre(hasta_, hacia_f, f1m, s1)
            CONTROL["camara"].append({"toma": k + 1, "plano": j + 1, "inicio": e0, "fin": e1})
            if j > 0 and e0 in ("tapado", "adentro") and e1 in ("tapado", "adentro"):
                # Un corte que queda tapado de punta a punta no se usa: sigue el plano anterior (antes se veía una
                # pared o el interior de un mueble, y la toma terminaba en negro).
                CONTROL["camara"][-1]["descartado"] = True
                if PLANOS and PLANOS[-1]["toma"] == k + 1:
                    PLANOS[-1]["f1"] = f1
                camara.data.lens = lente_prev
                camara.data.keyframe_insert(data_path="lens", frame=f0)
                continue
            lente_prev = camara.data.lens
        else:
            esc.frame_set(f0)
            d0, h0 = libre(desde_, hacia_)
            esc.frame_set(f1)
            d1, h1 = libre(hasta_, hacia_f)
            f1m = f1
            CONTROL["camara"].append({"toma": k + 1, "plano": j + 1, "inicio": cuerpo_visible(d0, h0), "fin": cuerpo_visible(d1, h1)})
        PLANOS.append({"toma": k + 1, "plano": j + 1, "ini": ini, "f0": f0, "f1": f1})
        clave(camara, "location", f0, d0)
        clave(mira, "location", f0, h0)
        clave(camara, "location", f1m, d1)
        clave(mira, "location", f1m, h1)
        if f1m != f1:
            clave(camara, "location", f1, d1)
            clave(mira, "location", f1, h1)
        if CAMARA_CINE:
            quien = sujeto_de(cam.get("_sujeto", hacia_), f0)
            if quien:
                n_ = seguir_sujeto(quien, f0, f1m, d0, h0, d1, h1)
                if n_:
                    CONTROL["camara"][-1]["sigue"] = n_
                    if f1m != f1:  # quieta hasta el corte, mirando donde quedó el sujeto
                        esc.frame_set(f1m)
                        clave(mira, "location", f1, tuple(mira.location))
    for et in toma.get("etiquetas", [])[:3]:
        if et.get("id") in GRUPOS:
            g = GRUPOS[et["id"]]
            pos = (g.location.x, g.location.y, g.location.z + ALTURAS.get(et["id"], 1.0) + 0.5)
        else:
            pos = tuple(et.get("pos", [0, 0, 2]))
        etiqueta(et.get("texto", ""), pos, ini + int(float(et.get("en", 0.4)) * FPS), fin)
    rangos.append((k, ini, fin))
    cuadro = fin + 1


dejar_lo_que_lleva()
dar_vida(cuadro)
armar_animaciones(cuadro)


# Cada movimiento arranca y frena suave, sin mirar al anterior ni al siguiente (entre tomas hay corte seco).
def curvas(accion_):
    if accion_ is None:
        return []
    if hasattr(accion_, "fcurves"):
        try:
            return list(accion_.fcurves)
        except (AttributeError, TypeError):
            pass
    lista = []
    for capa in getattr(accion_, "layers", []):
        for tira in capa.strips:
            for bolsa in getattr(tira, "channelbags", []):
                lista.extend(bolsa.fcurves)
    return lista


celulares_a_la_mano()
for obj in bpy.data.objects:
    de_golpe = obj.name.startswith("celular_")
    for fc in curvas(obj.animation_data.action if obj.animation_data else None):
        for kp in fc.keyframe_points:
            if de_golpe:
                kp.interpolation = "CONSTANT"
                continue
            kp.interpolation = "SINE"
            kp.easing = "EASE_IN_OUT"
for fc in curvas(camara.data.animation_data.action if camara.data.animation_data else None):
    for kp in fc.keyframe_points:
        kp.interpolation = "CONSTANT"

def huella(ruta):
    """Cuadro reducido a 24×42 (lista de r, g, b) para comparar cuadros sin leer la imagen entera."""
    im = bpy.data.images.load(str(ruta), check_existing=False)
    im.scale(24, 42)
    px = list(im.pixels)
    bpy.data.images.remove(im)
    return [px[i:i + 3] for i in range(0, len(px), 4)]


def saturacion(h):
    """Color más contraste del cuadro reducido: el velo gris baja los dos (en escenas claras, sobre todo el contraste)."""
    lum = [0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in h]
    media = sum(lum) / len(lum)
    desvio = (sum((v - media) ** 2 for v in lum) / len(lum)) ** 0.5
    return sum(max(p) - min(p) for p in h) / len(h) + desvio




def brillo(h):
    return sum(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in h) / max(1, len(h))


def sin_parpadeo(carpeta, cuadros):
    """Eevee a veces saca uno a tres cuadros mucho más oscuros en medio de un plano o justo en un corte (en el video,
    un parpadeo). Un tramo así, con cuadros normales de los dos lados, se reemplaza por el cuadro bueno siguiente. Un
    corte a un plano más oscuro no se toca: ahí los cuadros siguientes también son oscuros."""
    lista = [f for f in cuadros if (carpeta / f"{f:04d}.png").exists()]
    b = [brillo(huella(carpeta / f"{f:04d}.png")) for f in lista]
    arreglados, i = 0, 1
    while i < len(lista):
        ref = b[i - 1]
        if ref > 0.02 and b[i] < 0.85 * ref:
            j = next((k for k in range(i + 1, min(i + 4, len(lista))) if b[k] >= 0.85 * ref), None)
            if j is not None:
                for k in range(i, j):
                    shutil.copyfile(carpeta / f"{lista[j]:04d}.png", carpeta / f"{lista[k]:04d}.png")
                    b[k] = b[j]
                    arreglados += 1
                i = j
        i += 1
    if arreglados:
        print(f"  cuadros oscuros reemplazados: {arreglados}")


def bajar_sombras():
    """Si el velo sigue al volver a sacar el cuadro, es la memoria de sombras llena: se baja la resolución de las
    sombras a la mitad (hasta un octavo) y, si no alcanza, se apagan. Vale para el resto de la toma."""
    if not EEVEE or not esc.eevee.use_shadows:
        return
    actual = getattr(esc.eevee, "shadow_resolution_scale", 1.0)
    if actual > 0.13:
        poner(esc.eevee, "shadow_resolution_scale", actual / 2)
        print(f"  sombras a {actual / 2:.3f} de resolución por el velo")
    else:
        esc.eevee.use_shadows = False
        print("  sombras apagadas por el velo")


def render_con_control(carpeta):
    """Eevee sin pantalla a veces saca un cuadro antes de terminar de compilar los materiales: sale con un velo gris
    encima. Cada cuadro se compara con el anterior; si perdió el color de golpe, se vuelve a sacar (hasta 4 veces)."""
    previo = None
    n = 0
    repetidos = 0
    for f in range(esc.frame_start, esc.frame_end + 1, esc.frame_step):
        esc.frame_set(f)
        ruta = carpeta / f"{f:04d}.png"
        esc.render.filepath = str(ruta)
        for intento in range(5):
            bpy.ops.render.render(write_still=True)
            h = huella(ruta)
            s_ = saturacion(h)
            if previo is None:
                # El primero de la toma: se saca dos veces y vale si las dos tienen el mismo color.
                if intento == 0:
                    primero = s_
                    repetidos -= 1
                elif abs(s_ - primero) <= 0.1 * max(s_, primero) or intento == 4:
                    if s_ < primero:  # el anterior era el bueno: se saca otra vez (sale igual)
                        bpy.ops.render.render(write_still=True)
                        s_ = primero
                    break
                else:
                    primero = max(primero, s_)
            elif s_ >= previo * 0.88 or intento == 4:
                break
            repetidos += 1
            if intento >= 1:
                bajar_sombras()
            if previo is not None or intento > 0:
                print(f"  velo gris en el cuadro {f} (color {s_:.3f}), lo saco de nuevo")
        if os.environ.get("VER_COLOR_3D"):
            print(f"  color {f} {s_:.3f}")
        previo = s_
        n += 1
    if repetidos:
        print(f"  cuadros repetidos por velo gris: {repetidos}")
    sin_parpadeo(carpeta, range(esc.frame_start, esc.frame_end + 1, esc.frame_step))
    return n


def flotantes(f):
    """P06: objetos que no apoyan en nada (ni piso ni mueble) en el cuadro f: un rayo para abajo desde su base."""
    esc.frame_set(f)
    capa_ = bpy.context.evaluated_depsgraph_get()
    malos = []
    for tipo_, g, o_ in TODOS:
        ident = o_.get("id") or f"{tipo_}@{o_.get('x', 0)},{o_.get('y', 0)}"
        if g is None or g.name in RAICES_PERSONAS or g.scale.length < 0.05 or o_.get("pared") or tipo_ in (
                "ventana", "cuadro", "cartel_pared", "puerta", "edificio", "calle", "grua", "cartel"):
            continue
        mallas = [h for h in g.children_recursive if h.type == "MESH"]
        if not mallas:
            continue
        zs = [(h.matrix_world @ Vector(v)).z for h in mallas for v in h.bound_box]
        base = min(zs)
        if base < 0.03:
            continue
        xy = g.matrix_world.translation
        golpe, punto_, _n, _i, ob, _m = esc.ray_cast(capa_, Vector((xy.x, xy.y, base - 0.01)), Vector((0, 0, -1)), distance=5)
        hueco = (base - punto_.z) if golpe else base
        if hueco > 0.06:
            malos.append({"id": ident, "cuadro": f, "hueco_m": round(hueco, 2)})
    return malos


for k_, ini_, fin_ in rangos:
    CONTROL["flotantes"].extend(flotantes((ini_ + fin_) // 2))
CONTROL["modulos"] = {"luz": LUZ_CINE, "lugar": LUGAR_PROPIO, "camara": CAMARA_CINE, "actuar": ACTUAR}
print("CONTROL_3D", json.dumps(CONTROL, ensure_ascii=False))

hechos = {}
solo = spec.get("solo_toma")  # para probar: una sola toma
for k, ini, fin in rangos:
    if solo and k + 1 != int(solo):
        continue
    esc.frame_start, esc.frame_end = ini, fin
    if os.environ.get("CUADRO_3D") == "medio":  # pruebas: un solo cuadro por toma
        esc.frame_start = esc.frame_end = (ini + fin) // 2
    elif os.environ.get("CUADRO_3D") == "extremos":  # pruebas: el primero, el del medio y el último
        esc.frame_step = max(1, (fin - ini) // 2)
    elif os.environ.get("CUADRO_3D", "").startswith("cada"):  # pruebas: un cuadro cada N (cada12)
        esc.frame_step = max(1, int(os.environ["CUADRO_3D"][4:] or 12))
    carpeta = salida / f"toma-{k + 1}"
    carpeta.mkdir(exist_ok=True)
    if os.environ.get("CUADRO_3D") == "planos":  # storyboard: un cuadro del medio de cada plano (plano-J.png)
        n_ = 0
        for p_ in [x for x in PLANOS if x["toma"] == k + 1]:
            f_ = (p_["f0"] + p_["f1"]) // 2
            esc.frame_start = esc.frame_end = f_
            esc.frame_step = 1
            if EEVEE:
                render_con_control(carpeta)
            else:
                esc.frame_set(f_)
                esc.render.filepath = str(carpeta / f"{f_:04d}.png")
                bpy.ops.render.render(write_still=True)
            hecho_ = carpeta / f"{f_:04d}.png"
            if hecho_.exists():
                hecho_.rename(carpeta / f"plano-{p_['plano']}.png")
                n_ += 1
        hechos[k + 1] = n_
        continue
    if EEVEE:
        hechos[k + 1] = render_con_control(carpeta)
    else:
        esc.render.filepath = str(carpeta) + "/"
        bpy.ops.render.render(animation=True)
        hechos[k + 1] = fin - ini + 1

print("PLANOS_3D", json.dumps([{"toma": p["toma"], "plano": p["plano"], "desde": round((p["f0"] - p["ini"]) / FPS, 2),
                                  "hasta": round((p["f1"] - p["ini"] + 1) / FPS, 2)} for p in PLANOS]))
print("ESCENARIO_LISTO", json.dumps({"fps": FPS, "tomas": hechos}))
