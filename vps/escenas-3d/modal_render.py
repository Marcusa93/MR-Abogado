"""Render del Escenario con placa de video en Modal (Blender + Eevee en una L4, se paga por segundo).

La VPS arma el pedido (script de Blender, mundo.json y variables) y llama a `renderizar`; vuelve un .tar con los
cuadros PNG de cada toma. Publicar: `modal deploy modal_render.py` con MODAL_TOKEN_ID / MODAL_TOKEN_SECRET
(/etc/fabrica-contenidos/modal.env en la VPS). Probar: `modal run modal_render.py --script x.py --mundo m.json`.
"""
import io
import os
import subprocess
import tarfile
import tempfile
import time
from pathlib import Path

import modal

BLENDER_URL = "https://download.blender.org/release/Blender5.3/blender-5.3.0-linux-x64.tar.xz"
FUENTE = "/opt/fabrica-reels/fuentes/Montserrat-ExtraBold.ttf"  # la misma ruta en la VPS y en el contenedor
PERSONAJES = "/opt/escenas-3d/quaternius/uacp"
MUEBLES = "/opt/escenas-3d/polyfork"
LOGO = "/opt/escenas-3d/marca/mr-logo-azul.png"  # el logo del estudio (placa en el estudio y en su fachada)

imagen = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install(
        "wget", "xz-utils", "ffmpeg", "libegl1", "libgl1", "libglvnd0", "libx11-6", "libxi6", "libxxf86vm1", "libxfixes3",
        "libxrender1", "libxkbcommon0", "libsm6", "libice6", "libgomp1", "libxext6",
    )
    .run_commands(
        f"wget -q {BLENDER_URL} -O /tmp/b.tar.xz && mkdir -p /opt/blender && "
        "tar -xf /tmp/b.tar.xz -C /opt/blender --strip-components=1 && rm /tmp/b.tar.xz",
        # EGL de NVIDIA para Eevee sin pantalla (el controlador lo monta Modal en el contenedor).
        "mkdir -p /usr/share/glvnd/egl_vendor.d && "
        "echo '{\"file_format_version\":\"1.0.0\",\"ICD\":{\"library_path\":\"libEGL_nvidia.so.0\"}}' "
        "> /usr/share/glvnd/egl_vendor.d/10_nvidia.json",
    )
    .env({"NVIDIA_DRIVER_CAPABILITIES": "all", "FUENTE_3D": FUENTE})
    .add_local_file(FUENTE, FUENTE)
    # Personajes con esqueleto (Quaternius, CC0): la misma ruta que en la VPS.
    .add_local_dir(PERSONAJES, PERSONAJES)
    # Muebles low-poly de Polyfork (uso comercial libre): oficina, estudio, casa.
    .add_local_dir(MUEBLES, MUEBLES)
    .add_local_file(LOGO, LOGO)
)

app = modal.App("escenario-3d", image=imagen)


@app.function(gpu="L4", timeout=3600, max_containers=4)
def renderizar(script: bytes, archivos: dict[str, bytes], argumentos: list[str], variables: dict[str, str]) -> bytes:
    """Corre `blender -b -P script -- argumentos` en una carpeta con `archivos`; devuelve un .tar de la salida."""
    with tempfile.TemporaryDirectory() as d:
        dd = Path(d)
        (dd / "script.py").write_bytes(script)
        for nombre, datos in archivos.items():
            (dd / Path(nombre).name).write_bytes(datos)
        salida = dd / "salida"
        salida.mkdir()
        args = [a.replace("{dir}", str(dd)).replace("{salida}", str(salida)) for a in argumentos]
        env = {**os.environ, **variables, "HOME": str(dd)}
        t = time.time()
        p = subprocess.run(
            ["/opt/blender/blender", "-b", "--factory-startup", "-P", str(dd / "script.py"), "--", *args],
            cwd=dd, env=env, capture_output=True, text=True,
        )
        (salida / "blender.log").write_text(p.stdout[-20000:] + "\n--- stderr ---\n" + p.stderr[-8000:])
        (salida / "segundos.txt").write_text(f"{time.time() - t:.1f}")
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w") as tar:
            tar.add(salida, arcname=".")
        return buf.getvalue()


@app.function(gpu="L4", timeout=3600, max_containers=4)
def toma(script: bytes, mundo: bytes, k: int, variables: dict[str, str]) -> dict:
    """Renderiza la toma k del mundo y la devuelve como clip H.264 (24 cuadros por segundo), con el registro."""
    import json

    with tempfile.TemporaryDirectory() as d:
        dd = Path(d)
        (dd / "script.py").write_bytes(script)
        spec = json.loads(mundo)
        spec["solo_toma"] = k
        (dd / "mundo.json").write_text(json.dumps(spec))
        env = {**os.environ, **variables, "HOME": str(dd)}
        t = time.time()
        p = subprocess.run(
            ["/opt/blender/blender", "-b", "--factory-startup", "-noaudio", "-P", str(dd / "script.py"), "--",
             str(dd / "mundo.json"), str(dd / "salida")],
            cwd=dd, env=env, capture_output=True, text=True,
        )
        seg = round(time.time() - t, 1)
        carpeta = dd / "salida" / f"toma-{k}"
        log = (p.stdout[-6000:] + "\n--- stderr ---\n" + p.stderr[-3000:])
        if p.returncode != 0 or not carpeta.exists() or not any(carpeta.glob("*.png")):
            return {"ok": False, "segundos": seg, "log": log}
        clip = dd / "toma.mp4"
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-framerate", "24", "-pattern_type", "glob", "-i", str(carpeta / "*.png"),
             "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", str(clip)],
            check=True,
        )
        return {"ok": True, "segundos": seg, "cuadros": len(list(carpeta.glob("*.png"))), "mp4": clip.read_bytes(), "log": log[-4000:]}


@app.local_entrypoint()
def prueba(script: str, salida: str = "salida.tar", mundo: str = "", variables: str = ""):
    archivos = {Path(mundo).name: Path(mundo).read_bytes()} if mundo else {}
    argumentos = [f"{{dir}}/{Path(mundo).name}", "{salida}"] if mundo else ["{salida}"]
    env = dict(kv.split("=", 1) for kv in variables.split(",") if kv)
    t = time.time()
    tar = renderizar.remote(Path(script).read_bytes(), archivos, argumentos, env)
    Path(salida).write_bytes(tar)
    print("LISTO", round(time.time() - t, 1), "s en total;", len(tar) // 1024, "KB")
