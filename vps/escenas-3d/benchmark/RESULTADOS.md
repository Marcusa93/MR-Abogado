# Benchmark de Martín — resultados (05/12/2026)

Mundo fijo de `martin.ts`: guion y locución de la pieza b6f8d649, 4 lugares, 8 tomas. Renders en Modal (Eevee, L4).
Los renders quedan en la VPS, en `/var/lib/escenas-3d/benchmark/`. El original es `v0-original` y `f0-original`.
También quedan la grilla (`grilla.jpg`) y el video lado a lado (`comparacion.mp4`).

## Medidas objetivas (ffmpeg signalstats, promedio por toma, escala 0 a 1)

| Variante | Brillo medio (fábrica / casa / estudio / calle) | Contraste p90−p10 | Saturación |
|---|---|---|---|
| v0 original | 0,72 / 0,72 / 0,70 / 0,59 | 0,16 / 0,35 / 0,21–0,31 / 0,19 | 0,03–0,04 |
| v1 luz | 0,68 / 0,68 / 0,66 / 0,50 | 0,17 / 0,27 / 0,21–0,27 / 0,24 | 0,04–0,06 |
| v2 cámara | 0,70 / 0,68 / 0,69 / 0,58 | 0,15 / 0,43 / 0,22–0,31 / 0,20 | 0,03–0,04 |
| v3 actuación | igual a v0 (cambia el movimiento, no la imagen) | — | — |
| v4 lugar | 0,72 / 0,66 / 0,67 / 0,59 | 0,17 / 0,37 / 0,32–0,34 / 0,17 | 0,01–0,05 |
| v5 todo (final) | 0,71 / 0,62 / 0,59–0,65 / 0,50 | 0,15 / 0,35 / 0,28–0,43 / 0,20 | 0,01–0,05 |

Umbral de partida de P06: contraste de 0,25 o más.
- Pasan el estudio y la casa: el estudio va de 0,21 a 0,43 en la toma de la consulta.
- Siguen por debajo la fábrica (0,15) y la calle (0,20). Sus paredes y su piso son claros y casi sin color; la luz sola no lo arregla: hace falta otra paleta para esos lugares.

**Control de cámara (QG2):**
- En el original, la toma de la casa quedaba detrás de una lámpara: se veía la pantalla de la lámpara y no a Martín.
- Con `CAMARA_3D`, 5 planos giraron 25° y en todos se ve al personaje entero.

**Objetos flotantes:**
- La lámpara de pie flotaba a 80 cm y el documento a 7 cm; los dos se corrigieron.
- El control no encuentra otros flotantes en la versión final.

## Costo de render

Video completo de 1692 cuadros, en segundos de placa de Modal:

| Versión | Segundos de placa | Costo aproximado (US$ 0,0002/s) |
|---|---|---|
| original | 1619 | US$ 0,32 |
| todo | 1970 | US$ 0,39 (+22 %) |

Medido en la corrida anterior al último ajuste de cámara; el ajuste no cambia el render.

Lo que más pesa es la luz: más luces de área con sombra.

## Lo que se ve (evaluación artística, no medición)

- **Casa:** el cambio más grande. Antes, una lámpara en primer plano; ahora, Martín de cuerpo entero con luz cálida y alfombra bordó.
- **Estudio:** más profundo. La pared del fondo es más oscura y la alfombra azul hace de base; se ven sombras.
- **Fábrica:** sigue clara y plana. El piso gris con franjas amarillas la distingue de la oficina del estudio.
- **Actuación:** el que escucha asiente y mira, y las poses llegan más rápido. Solo se ve en movimiento, en el video lado a lado.
- **Sigue mal:**
  - en la fábrica, la mano del jefe al entregar el papel llega a la cara de Martín;
  - la pose de «pensar» estira el brazo en lugar de llevar la mano al mentón;
  - la calle tiene a Martín chico en el plano general.

## Versión final en producción (05/12/2026, tarde)

Marco aprobó los cuatro módulos y quedaron prendidos en la fábrica (`escenario.conf`). Además:
- el abogado es rubio, como Marco;
- todos los personajes tienen zapatos;
- la pose «pensar» lleva la mano al mentón (codo doblado);
- «entregar» ya no llega a la cara.

Video de prueba (pieza 469bacef, 70 s, voz de Marco):
- el pedido completo tardó 14 min;
- la auditoría aprobó después de 1 corrección, repartida en dos llamadas encadenadas.

Sigue pendiente:
- dos tomas sin personaje: un primer plano de la pizarra y el cuarto vacío;
- el jefe de la fábrica también salió rubio: conviene que el elenco no repita el pelo del abogado;
- Martín de espaldas y chico en la calle.
