#!/usr/bin/env python3
"""Recorte de la figura de Marco cuadro por cuadro (06/12/2026), para poner la palabra grande detrás suyo.

Lee cuadros RGB crudos de stdin (ancho x alto, 8 bits) y escribe la máscara (gris, 8 bits, mismo tamaño) en stdout.
Usa RobustVideoMatting (mobilenetv3, ONNX, CPU): es recurrente, así que la máscara no tiembla entre cuadros.
Instalación en la VPS: /opt/recorte/venv (onnxruntime, numpy) y /opt/recorte/rvm_mobilenetv3_fp32.onnx.

Uso: ffmpeg … -f rawvideo -pix_fmt rgb24 - | recorte.py 540 960 | ffmpeg -f rawvideo -pix_fmt gray -s 540x960 …
"""
import os
import sys

import numpy as np
import onnxruntime as ort

MODELO = os.environ.get('RECORTE_MODELO', '/opt/recorte/rvm_mobilenetv3_fp32.onnx')


def main() -> None:
    ancho, alto = int(sys.argv[1]), int(sys.argv[2])
    # A 540x960, 0.4 deja la red en ~216x384: buen borde y rápido en dos núcleos.
    bajada = float(sys.argv[3]) if len(sys.argv) > 3 else 0.4
    opciones = ort.SessionOptions()
    opciones.intra_op_num_threads = 2
    sesion = ort.InferenceSession(MODELO, opciones, providers=['CPUExecutionProvider'])
    estado = [np.zeros([1, 1, 1, 1], dtype=np.float32) for _ in range(4)]
    ratio = np.array([bajada], dtype=np.float32)
    tam = ancho * alto * 3
    entrada, salida = sys.stdin.buffer, sys.stdout.buffer
    while True:
        crudo = entrada.read(tam)
        if len(crudo) < tam:
            break
        cuadro = np.frombuffer(crudo, dtype=np.uint8).reshape(alto, ancho, 3)
        src = (cuadro.astype(np.float32) / 255.0).transpose(2, 0, 1)[None]
        _, pha, *estado = sesion.run(None, {
            'src': src, 'r1i': estado[0], 'r2i': estado[1], 'r3i': estado[2], 'r4i': estado[3], 'downsample_ratio': ratio,
        })
        salida.write((np.clip(pha[0, 0], 0, 1) * 255).astype(np.uint8).tobytes())
    salida.flush()


if __name__ == '__main__':
    main()
