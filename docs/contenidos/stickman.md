# Universo stickman «¿Es legal si…?»

Videos cortos de muñequitos de palito (25 a 45 s) que plantean una duda cotidiana y terminan con «Ante cualquier
duda, consultá a un abogado» y el cierre del estudio. Convive con el Escenario 3D. Conserva sus propios colores
(amarillo en títulos y precios): Marco pidió no cambiarlos (08/12/2026).

## Cómo se cuenta

1. La pregunta («¿Es legal que el súper te cobre más que el precio de la góndola?»).
2. El caso corto: una persona del elenco en una situación concreta.
3. Las dudas que se haría.
4. «Depende…» y de qué depende, sin respuesta cerrada.
5. «Ante cualquier duda, consultá a un abogado.»
6. «Estudio Jurídico Marco Rossi. Primera consulta virtual sin cargo.» y el logo animado.

Las reglas del guionista están en `supabase/functions/_shared/universos.ts` (universo `stickman`).

## Circuito

Contenidos › Crear › video con guion › «¿Es legal?» (o `reels-fabrica` action `video` con `universo: 'stickman'`):

1. Guion y auditoría, como cualquier video; espera el OK de Marco (`GUION_CON_OK`).
2. Aprobado, el director (`MODELO.equilibrado`, `STICKMAN_SYSTEM`) escribe una toma por escena con listas cerradas;
   `leerStickman` (`_shared/stickman-core.ts`, testeado en `frontend/src/test/stickman-core.test.ts`) deja pasar solo
   fondos, personas, caras, poses y objetos que el dibujante sabe hacer, y saca las cifras que la voz no dice.
3. La VPS (pieza `stickman`, `hacerStickman` en `vps/fabrica-contenidos/server.mjs`) lee cada escena con la voz de
   siempre, dibuja la toma con esa duración (`stickman/render.mjs`, canvas, sin IA de imagen ni placa) y la arma con
   música, cierre del logo y portada del estudio (de un cuadro limpio de la primera toma).

Costo: el texto del director (centavos) y la voz. Un video de 33 s tarda alrededor de un minuto en la VPS.

## El dibujante

`vps/fabrica-contenidos/stickman/` (en la VPS, `/opt/fabrica-contenidos/stickman`, con `npm install`):

- `dibujo.mjs`: personas paramétricas (género, edad, pelo, ropa, accesorios), 8 caras y 14 poses. Elenco fijo de 16;
  sin barbas (Marco, 08/12/2026). Martín no entra en el elenco de la IA hasta que Marco decida su universo.
- `escena.mjs`: 12 fondos, 24 objetos, carteles, títulos, globos, franja y subtítulos.
- `render.mjs`: `node render.mjs pieza.json salida.mp4`, `--hoja salida.jpg` (un cuadro por toma), `--cuadros`.
- `hoja-elenco.mjs`: la hoja con el elenco, las caras y las poses (`docs/redes/stickman-elenco.png`).
- `ejemplos/super-precio.json`: el ejemplo del súper.

Si se agrega un fondo, objeto, cara, pose o persona, se suma también en `stickman-core.ts`; el test compara las listas.

## Pendiente

- Storyboard antes de producir (hoy alcanza con aprobar el guion; `render.mjs --hoja` ya lo saca).
- Música con la etiqueta `stickman` en el Banco (sin pistas, sale sin música).
- Lugar en la semana tipo de propuestas.
