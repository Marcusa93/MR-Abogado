"""Lo corre la fábrica de la VPS: manda cada toma del mundo a Modal en paralelo y deja toma-N.mp4 en la carpeta.

  /opt/modal/bin/python render_modal.py construir.py mundo.json carpeta_salida
Necesita MODAL_TOKEN_ID y MODAL_TOKEN_SECRET (/etc/fabrica-contenidos/modal.env). Imprime MODAL_LISTO {json}.
Sale con error si alguna toma falla: la fábrica vuelve a Workbench en la VPS.
"""
import json
import sys
import time
from pathlib import Path

import modal

script, mundo, salida = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
salida.mkdir(parents=True, exist_ok=True)
n = len(json.loads(mundo.read_text()).get("tomas", []))
variables = {"MOTOR_3D": "EEVEE"}
# Pruebas: VARIABLES_3D="CUADRO_3D=extremos,EXPOSICION_3D=0.3" se suma a lo de arriba.
import os
variables.update(dict(kv.split("=", 1) for kv in os.environ.get("VARIABLES_3D", "").split(",") if "=" in kv))
toma = modal.Function.from_name("escenario-3d", "toma")
t = time.time()
resultados = list(toma.starmap([(script.read_bytes(), mundo.read_bytes(), k, variables) for k in range(1, n + 1)],
                               return_exceptions=True))
resumen = {"tomas": {}, "segundos": 0}
fallo = False
for k, r in enumerate(resultados, start=1):
    if isinstance(r, Exception) or not r.get("ok"):
        fallo = True
        detalle = str(r) if isinstance(r, Exception) else r.get("log", "")[-1200:]
        print(f"TOMA {k} FALLÓ: {detalle}", file=sys.stderr)
        continue
    (salida / f"toma-{k}.mp4").write_bytes(r["mp4"])
    (salida / f"toma-{k}.log").write_text(r.get("log", ""))
    resumen["tomas"][k] = {"cuadros": r["cuadros"], "segundos": r["segundos"]}
resumen["segundos"] = round(time.time() - t, 1)
print("MODAL_LISTO", json.dumps(resumen))
sys.exit(1 if fallo else 0)
