# Universo «Archivo» (collage de época)

Pedido de Marco del 08/12/2026, con su zip `estilo-collage-archivo`. Sirve para contar el origen de los institutos del derecho, las etimologías («trabajo» y «salario»), los días en que se celebran derechos y los códigos. Termina con una pregunta a quien mira («¿Tuviste problemas en tu trabajo? ¿Alguna vez no te pagaron el sueldo?») y la presentación del estudio.

## Cómo se ve

- Un tablero grande de papel kraft. La cámara va de un grupo de recortes al siguiente, y al final se abre a todo el tablero.
- Los recortes son de época: grabados, fotos viejas, objetos y edificios. Caen y quedan moviéndose apenas.
- Cada grupo suma, cuando la voz lo dice:
  - una fecha grande (IM Fell);
  - la palabra de origen en rojo (IM Fell SC);
  - un sello rojo;
  - una nota manuscrita.
- La frase va abajo, en tiras de papel rasgado (Petit Formal Script), palabra por palabra y con la palabra clave en rojo. Esas tiras son los subtítulos.
- Conserva sus colores: papel, sepia y rojo de imprenta. La portada lleva el formato del estudio, sobre el primer grupo sin las tiras.

## Circuito

1. Crear › «Archivo» (o `reels-fabrica` `video` con `universo: 'archivo'`).
2. El guion se escribe con las reglas del universo (`_shared/universos.ts`):
   - gancho, origen, puente al presente, pregunta y estudio;
   - rigor: lo discutido se cuenta como «se suele decir».
3. El guion llega a Marco para que lo apruebe, como el de los otros universos.
4. El director (`_shared/archivo-core.ts`, `ARCHIVO_SYSTEM`) arma el tablero: una toma por escena, con grupo, recortes descriptos en inglés, fecha, palabra, sello, nota y palabras destacadas. `leerArchivo` deja pasar solo lo que dice la voz: fechas y palabras dichas, como mucho un sello cada tres escenas, entre 4 y 10 recortes, y las dos últimas escenas sin recortes.
5. `recortesArchivo` dibuja cada recorte con IA, cuatro a la vez. Usa el estilo `recorte` de `ia-imagenes.ts`, con la medida según la forma: gratis en Cloudflare o unos centavos en OpenRouter. Los guarda en `piezas/<id>/archivo/`.
6. La pieza `archivo` va a la VPS (`hacerArchivo` en `vps/fabrica-contenidos/server.mjs`):
   1. se lee la voz de cada escena;
   2. `archivo/motor.mjs` arma el HTML con GSAP;
   3. `archivo/render.mjs` lo graba cuadro por cuadro con Chrome (el headless shell de `/opt/marcorossi-captura`, dos pestañas en paralelo);
   4. se corta un clip por escena;
   5. el armado de siempre agrega voz, música (etiquetas `archivo`, `documental`, `piano`) y el cierre del logo.

Un video de 40 segundos tarda unos 6 minutos en la VPS.

## Para probar

- `reels-fabrica` action `archivo_tablero` (solo el sistema): arma el tablero de unas frases y dibuja los recortes, pero no produce el video.
- Para revisar un tablero en la Mac sin grabar todo el video:
  ```bash
  node vps/fabrica-contenidos/archivo/render.mjs index.html --cuadros dir t1 t2
  ```
- Para sacar un cuadro limpio:
  ```bash
  node vps/fabrica-contenidos/archivo/render.mjs index.html --portada t p.jpg
  ```
- Tests: `frontend/src/test/archivo-core.test.ts`.

## Origen

El motor (`motor-ayuda.js`, `motor-control.js`) es el núcleo del zip de Marco, que a su vez sale de la skill Bang Motion (licencia MIT). Las fuentes son OFL y GSAP 3 es de licencia libre.

## Pendiente

- Primera pieza real con recortes de IA y la voz de Marco.
- Música del universo en el Banco.
- Que las propuestas semanales sugieran las fechas de derechos: 1 de mayo, 8 de marzo, 29 de agosto (Día del Abogado) y 10 de diciembre.
