"""Afina un poco la cara (mejillas y mandíbula), como el «adelgazar rostro» de los editores de video.

Lee cuadros rgb24 de ancho x alto por stdin y escribe los mismos cuadros por stdout. Busca la cara con YuNet (OpenCV)
cada 3 cuadros, suaviza la posición para que no tiemble y, alrededor de la cara, acerca los costados hacia el centro
(un «licuado» horizontal que pesa más de los pómulos para abajo y no toca los ojos). Fuera de la cara no cambia nada.

Uso: python afinar.py <ancho> <alto> <modelo yunet.onnx> [fuerza 0..0.2, por defecto 0.12]
"""
import sys

import cv2
import numpy as np

ancho, alto = int(sys.argv[1]), int(sys.argv[2])
modelo = sys.argv[3]
fuerza = float(sys.argv[4]) if len(sys.argv) > 4 else 0.12

ESCALA = 0.5  # se detecta a media resolución
detector = cv2.FaceDetectorYN.create(modelo, '', (int(ancho * ESCALA), int(alto * ESCALA)), 0.7, 0.3, 5)
tam = ancho * alto * 3
cara = None  # [cx, cy, w, h] suavizado
sin_cara = 0
n = 0


def leer():
    buf = sys.stdin.buffer.read(tam)
    return np.frombuffer(buf, np.uint8).reshape(alto, ancho, 3).copy() if len(buf) == tam else None


def detectar(img):
    """Devuelve [centro x (nariz), centro y, ancho, alto, frontal 0..1] de la cara más grande, o None."""
    peq = cv2.resize(img, None, fx=ESCALA, fy=ESCALA, interpolation=cv2.INTER_AREA)
    _, caras = detector.detect(cv2.cvtColor(peq, cv2.COLOR_RGB2BGR))
    if caras is None or not len(caras):
        return None
    c = max(caras, key=lambda c: c[2] * c[3])[:14] / ESCALA
    x, y, w, h = c[:4]
    ojo_d, ojo_i, nariz = c[4:6], c[6:8], c[8:10]
    entre_ojos = max(1.0, abs(ojo_i[0] - ojo_d[0]))
    # Cabeza girada: la nariz se corre del medio de los ojos. De frente = 1; a medio perfil = 0 (no se afina).
    giro = abs(nariz[0] - (ojo_d[0] + ojo_i[0]) / 2) / entre_ojos
    frontal = float(np.clip(1 - (giro - 0.08) / 0.25, 0, 1))
    # Cara cortada por el borde del cuadro: tampoco.
    if x < 0 or x + w > ancho or y < 0 or y + h > alto:
        frontal = 0.0
    return np.array([nariz[0] * 0.6 + (x + w / 2) * 0.4, y + h / 2, w, h, frontal], np.float32)


def afinar(img, cx, cy, w, h, frontal):
    f = fuerza * frontal
    if f < 0.005:
        return img
    # Zona de trabajo: de la frente al mentón (no baja al cuello ni a la camisa, ni toma las manos de abajo).
    x0, x1 = int(max(0, cx - w * 1.5)), int(min(ancho, cx + w * 1.5))
    y0, y1 = int(max(0, cy - h * 0.6)), int(min(alto, cy + h * 0.95))
    if x1 - x0 < 20 or y1 - y0 < 20:
        return img
    xs = np.arange(x0, x1, dtype=np.float32)
    ys = np.arange(y0, y1, dtype=np.float32)
    gx, gy = np.meshgrid(xs, ys)
    # Peso: óvalo en mejillas y mandíbula, nada en los ojos, y se apaga antes del borde de la zona.
    my = cy + h * 0.15
    peso = np.exp(-(((gx - cx) / (w * 0.6)) ** 2 + ((gy - my) / (h * 0.36)) ** 2))
    peso *= np.clip((gy - (cy - h * 0.08)) / (h * 0.25), 0, 1)
    peso *= np.clip((y1 - gy) / (h * 0.2), 0, 1)
    # Cada punto toma el color de un poco más afuera: la cara se angosta y el fondo de al lado se estira apenas.
    mapa_x = gx + (gx - cx) * f * peso
    zona = cv2.remap(img, mapa_x, gy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    img[y0:y1, x0:x1] = zona
    return img


while True:
    img = leer()
    if img is None:
        break
    if n % 2 == 0:
        d = detectar(img)
        if d is not None:
            if cara is None:
                cara = d
            else:
                # Si se movió, sigue rápido (si el centro queda atrás, un lado se aprieta y el otro se estira).
                salto = np.hypot(d[0] - cara[0], d[1] - cara[1]) / max(1.0, cara[2])
                k = 0.85 if salto > 0.04 else 0.4
                cara = cara * (1 - k) + d * k
            sin_cara = 0
        else:
            sin_cara += 1
            if sin_cara > 3:  # no la encuentra: se suelta de a poco y después no se toca nada
                cara = None if cara is None or cara[4] < 0.05 else np.r_[cara[:4], cara[4] * 0.5]
    if cara is not None:
        img = afinar(img, *cara)
    sys.stdout.buffer.write(img.tobytes())
    n += 1
