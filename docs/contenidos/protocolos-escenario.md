# Protocolos del Escenario 3D (fase 2 del sistema audiovisual)

Desarrollo de la constitución operativa (`constitucion-produccion-audiovisual.md`) para el universo Escenario
(mundo low-poly renderizado en Blender). No la reemplaza: cada protocolo baja un título a reglas y a código.
Versión 2.0 — 05/12/2026. Mandato de Marco: «Fase 2».

Dónde vive cada cosa:

| Pieza | Archivo |
|---|---|
| Guion de la historia (P04) | `supabase/functions/_shared/universos.ts` (`UNIVERSOS.escenario.guion`) |
| Dirección de cámara y mundo que escribe la IA (P01) | `_shared/escenas3d-core.ts` (`ESCENARIO_SYSTEM`, `camaraDePlano`, `companero`) |
| Manifiesto ampliado (IV) | `direccionDeToma` en `escenas3d-core.ts` → `planos[].direccion` en `_shared/manifiesto.ts` |
| Adaptador Blender: luz, lugar, cámara, actuación y controles (P01–P03, P06) | `vps/escenas-3d/construir.py` |
| Gráficos y subtítulos (P05) | `vps/fabrica-contenidos/server.mjs` (`eventosGrafico`, ASS) |
| Benchmark de Martín (VII) | `vps/escenas-3d/benchmark/` (`martin.ts` → `martin-N.json`, `correr.sh`) |

Cada mejora del adaptador es un **módulo con interruptor** (variable de entorno, `si`/`no`). Se prende en producción
solo después de pasar el benchmark; apagarlo vuelve exactamente a la versión anterior.

| Módulo | Variable | Protocolo |
|---|---|---|
| Luz por lugar | `LUZ_3D` | P03 |
| Lugar propio (piso, pared de fondo, detalles) | `LUGAR_3D` | P03 |
| Cámara de cine (lentes, composición, acercamiento, visibilidad) | `CAMARA_3D` | P01 |
| Actuación (quien escucha actúa, poses que llegan rápido) | `ACTUAR_3D` | P02 |
| Controles del render preliminar | siempre (imprime `CONTROL_3D`) | P06 |

## P01. Dirección cinematográfica

Todo plano tiene una intención (`direccion.intencion` del manifiesto) y el recurso sale de ella, no del gusto.

**Gramática de planos (vertical 9:16):**

| Plano | Lente | Uso |
|---|---|---|
| general | 24–35 mm | una vez por lugar, al llegar; nunca se vuelve a él salvo que cambie el lugar |
| medio / de dos | 28–40 mm | conversación, conflicto; en 9:16 las capas se apilan hacia el fondo, no a los costados |
| primer plano | 40–65 mm | reacción, duda, decisión; algo por debajo de los ojos |
| detalle (inserto) | 50 mm | manos y objetos (el papel, la firma): la mitad de la historia se cuenta sin caras |

Nada más angular que 24 mm: deforma a los personajes (el benchmark tenía 18 mm). En cada corte cambian el tamaño
del plano y el ángulo.

**Composición:**
- Sujeto descentrado, al 38 % o al 62 % del ancho, con aire hacia donde mira.
- Simetría solo para la autoridad (el tribunal, el abogado que explica).
- Margen superior del 5 al 10 %.

**Movimiento:** acercamiento lento del 3 al 8 % de la distancia a lo largo del plano, o corte seco; nada intermedio. El
movimiento termina 8 cuadros antes del corte. Una sola vez por video: un cambio de foco o un plano inclinado.

**Biblioteca de soluciones (intención → recurso):**

| Intención | Recurso |
|---|---|
| Conflicto | plano de dos, quien grita domina el cuadro, cámara un poco baja |
| Vulnerabilidad | más cerrado y descentrado, mucho aire alrededor, cámara un poco alta |
| Incertidumbre | descentrado, el personaje mira fuera del cuadro, plano sostenido |
| Autoridad | simétrico, a la altura del pecho, fondo ordenado |
| Tensión | plano de dos con el objeto (el papel) entre los dos |
| Sorpresa | corte seco a primer plano |
| Descubrimiento | inserto del objeto y después la cara |
| Resolución | plano sostenido, los dos a la misma altura, luz cálida |

**Continuidad:** regla de los 180° en cada conversación; el protagonista conserva la ropa entre lugares (`validarEscenario3d`).

**Ya implementado:**
- Lentes por plano y cortes dentro de la toma (`camaraDePlano`).
- Plano de dos (`companero`).
- Con `CAMARA_3D`: lente mínima de 24 mm, sujeto descentrado, acercamiento si el plano estaba quieto, fin del movimiento antes del corte, y **cámara libre** (`mirar_libre`).

**Cámara libre:** si la cámara queda tapada o dentro de un objeto, gira alrededor del sujeto en pasos de 25, 45, 70 y
100°, hasta ver cabeza y pecho. Así se arregla la lámpara que tapaba la toma de la casa en el benchmark.

## P02. Actuación y animación

Los personajes actúan; no ocupan lugares.

**Reglas:**
- Nadie quieto: el Idle de base respira, y cada personaje arranca en otra fase (`tramo_nla`, `fase`).
- **El que escucha actúa:** mientras otro habla, grita, señala o entrega, mira hacia él y asiente de a ratos (`escuchan`, con `ACTUAR_3D`), salvo que tenga su propia acción.
- Las poses llegan rápido y se sostienen: el primer paso de un gesto llega en 3 a 6 cuadros, no en 6 a 12. Así la actuación se ve decidida, y no flotante.
- Mirada: quien se dirige a otro gira hacia él (`gesto`, giro más corto). La mirada de la cabeza sola, sin girar el cuerpo, queda pendiente: los ejes del hueso Neck de Quaternius hay que medirlos antes.
- Locomoción con Walk o Run según la velocidad. Para que no patine, la velocidad de reproducción va de 0,85 a 1,2 veces la natural del clip. Pendiente: ajustar `speed` del tramo NLA por distancia.
- Contacto con objetos: lo que se lleva va delante del pecho y se deja en el piso al terminar (`dejar_lo_que_lleva`). Lo que se entrega no queda flotando.

**Detección de errores:**
- Objetos flotantes: control `flotantes`, siempre activo.
- Deslizamiento de pies, pendiente: el contacto se reconoce cuando la altura del pie es menor que piso + 0,06 × largo de pierna y su velocidad es menor que 0,35 × pierna por segundo. El deslizamiento es la mediana de la velocidad horizontal durante el contacto (studioigor/3d-animator-skill, MIT).
- Codos rotos, pendiente: más de 70° fuera de la bisagra.

## P03. Dirección de arte e iluminación

Low poly es una decisión, no una pobreza: geometría simple, luz y color trabajados.

**Receta de luz por lugar (`LUZ_3D`, `LUZ_LUGAR`):**
- Principal de costado y adelante, con su temperatura por lugar:
  - fábrica 4800 K, fría;
  - casa de noche 2600 K, cálida;
  - estudio 3300 K;
  - tribunal 4200 K.
- Contraluz frío desde atrás: despega a las personas del fondo.
- Rebote cálido desde el piso, en lugar de luz de relleno.
- Acento de color sobre la pared del fondo.
- Cielo y luz de techo bajos (del 12 al 35 % de antes): queda sombra y profundidad.
- Afuera: sol de tarde bajo y dorado, con contraluz.
- Sombras con trazado de rayos en pantalla e iluminación global rápida de Eevee, para el contacto de pies y muebles con el piso.

Base: aaksa/cinematicanimation (MIT), con niveles más claros porque acá se explica, no es cine negro.

**Lugar propio (`LUGAR_3D`):**
- Piso por lugar: fábrica de cemento con franjas de seguridad; casa de madera clara con alfombra bordó; estudio de madera oscura con alfombra azul.
- La pared del fondo, un 28 % más oscura: se retira.

**Límites:**
- Sin fotorrealismo, sin texturas complejas y sin cambiar la paleta cerrada de `COLORES`.
- El personaje del abogado no se toca (canon).

**Validación:** con renders comparativos del benchmark y con las medidas de exposición de P06.

## P04. Narrativa del explicativo corto

Rige en el modo explicativo del Escenario (`UNIVERSOS.escenario.guion`), no en documentales, reflexiones u otros modos.

- Protagonista con nombre, en presente.
- Gancho en la primera frase.
- Problema → estudio → final.
- Cada frase se ve literalmente.
- De 6 a 9 escenas, de 10 a 24 palabras.
- De 2 a 3 lugares.
- Pocos cortes y planos sostenidos, con variación interna: alguien actúa, se mueve o reacciona, o la cámara se acerca.
- Un objeto clave legible que recorre la historia (el papel sin firmar). Se planta temprano y se paga al final.
- Las metáforas se permiten si ayudan a entender y no deforman el dato (art. 26 y 28).

## P05. Gráficos y comunicación visual

**Subtítulos:**
- ASS de 1 a 3 palabras, en la zona segura: entre el 12 y el 80 % del alto.
- No tapan al sujeto: el foco va del 25 al 75 % del alto por la composición de P01.

**Gráficos:**
- Titular con una palabra destacada en mostaza, cifra grande con aclaración y fuente abajo.
- Cifras solo de lo que dice la voz y fuentes solo de las normas del auditor (`validarGrafico`).
- De 3 a 5 por video.

**Etiquetas en el mundo:** como mucho 6 palabras.

**Prueba:** la acción principal tiene que entenderse con el video sin subtítulos. Es el primer criterio de aceptación de cada toma.

## P06. Auditoría y Quality Gates

| Gate | Qué controla | Cómo | Bloquea |
|---|---|---|---|
| QG1 Preproducción | afirmaciones y fuentes, guion, mundo válido, manifiesto | auditor independiente (`auditoria-core.ts`, `MODELO.preciso`); `validarEscenario3d` (listas cerradas, tomas = escenas, ropa constante); `direccionDeToma` | crítico: no se fabrica (422); grave: hasta 3 rondas |
| QG2 Render preliminar | cámara libre, sujeto visible, flotantes, exposición | `CONTROL_3D` de `construir.py` (rayos desde la cámara, caras de atrás, rayo hacia abajo desde la base de cada objeto); `correr.sh` (signalstats: brillo, percentiles 10 y 90, contraste, saturación); hoja de contacto | hoy informa; bloquear queda pendiente (ver plan) |
| QG3 Producto final | voz completa, subtítulos, música, cierre, duración | fábrica: si ElevenLabs falla dos veces, error (nunca mezcla voces); `velo gris` vuelve a sacar el cuadro; aprobación de Marco antes de publicar (art. 33) | sí |

**Reglas:**
- Las medidas objetivas (rayos, brillo, contraste) se informan como medidas. La evaluación artística (si se entiende, si actúa bien) se informa como opinión, y nunca como resultado comprobado.
- La calidad del movimiento no se juzga por cuadros sueltos: se mira el clip.
- Ante una falla se corrige la parte: la toma o el lugar, no el video entero. La fábrica renderiza cada lugar por separado.
- Límites: 3 rondas de auditoría de texto; 4 intentos por cuadro con velo gris; 15 minutos de espera de Modal y después Workbench.

**Umbrales de exposición de partida para el benchmark** (más claros que el cine negro de la referencia):

| Medida | Valor |
|---|---|
| brillo medio | 0,35–0,60 |
| contraste (p90 − p10) | ≥ 0,25 |
| saturación | ≥ 0,06 |

## IV. Manifiesto ampliado

`planos[].direccion` guarda por toma:
- intención;
- foco;
- emoción de cada personaje;
- acción principal y secundarias;
- miradas;
- interacciones;
- recurso de cámara con su justificación;
- criterios de aceptación;
- validadores.

No depende de Blender: `construir.py` es el adaptador. Pendiente:
- Afirmaciones con su fuente por toma: hoy están en `contenido_expedientes.auditorias`.
- Resultados del `CONTROL_3D` por toma.
- Referencias visuales aprobadas.

## V. Matriz de repositorios

Los cuatro existen y tienen licencia MIT. Se revisaron clonados, sin ejecutar su código.

| Repositorio | Último commit | Qué aporta | Clasificación | Veredicto |
|---|---|---|---|---|
| aaksa/cinematicanimation | 22/11/2026 | receta de luz, ajuste de Eevee, gramática de planos para 9:16, `hit`/`drift`, `distance_for`, `look_gate` (medidas con ffmpeg) | cine, luz, animación, auditoría, narrativa | **adoptado en parte**: luz (P03), gramática (P01), poses rápidas (P02), medidas (P06). Su look es cine negro: niveles subidos |
| studioigor/3d-animator-skill | 14/10/2026 | detección de pies que patinan, velocidad en trapecio, reparto de la mirada, «el que escucha actúa» | animación, auditoría | **ideas**: «el que escucha» implementado; pies y mirada, pendientes. Lo de Unity, cara ARKit y labios no aplica (Quaternius no tiene esas formas) |
| DisturbedMediaGroup/claude-animation-skill | 31/08/2026 | composición asimétrica (35–42 % / 58–65 %), movimiento que termina antes del corte, escalonado de 3 a 8 cuadros | cine | **ideas**: composición y fin del movimiento implementados. Sus funciones de keyframes usan la API anterior a Blender 5: no se copian |
| AleBrito124356/blender-quality-lab | 02/11/2026 | inspector de escena: cámara adentro, sujeto tapado, objetos flotantes, alcance de cada luz, avisos de exposición | auditoría, escenografía | **adoptado en parte** (reescrito corto): cámara adentro/tapada y flotantes. Relación principal/relleno, pendiente |
| VUXXE/cartoon-3d-short (fase anterior) | — | biblia de estilo del corto: protagonista con nombre, gancho, cada frase literal, pocos cortes | narrativa | **adoptado** en P04 |

Herramientas web (theatre.js, gltfjsx) quedan afuera: no resuelven nada del render en Blender.

## VI. Plan de implementación

Prioridad según impacto audiovisual, esfuerzo, costo de render, riesgo y reutilización.

| # | Mejora | Impacto | Esfuerzo | Riesgo | Estado |
|---|---|---|---|---|---|
| 1 | Cámara libre (girar si tapa o queda adentro) | alto | bajo | bajo | hecho (`CAMARA_3D`) |
| 2 | Luz por lugar + sombras de contacto | alto | bajo | medio (exposición) | hecho (`LUZ_3D`), en ajuste |
| 3 | Composición descentrada, lentes y acercamiento | medio | bajo | bajo | hecho (`CAMARA_3D`) |
| 4 | El que escucha actúa; poses rápidas | medio | bajo | bajo | hecho (`ACTUAR_3D`) |
| 5 | Lugar propio (piso, fondo, detalles) | medio | bajo | bajo | hecho (`LUGAR_3D`) |
| 6 | Controles QG2 (`CONTROL_3D`) y medidas | alto (evita errores repetidos) | bajo | nulo | hecho; falta guardarlos en el expediente y bloquear |
| 7 | Manifiesto ampliado | medio | bajo | nulo | hecho (`direccionDeToma`) |
| 8 | Pies que no patinan (velocidad del clip por distancia) | medio | medio | medio | pendiente |
| 9 | Mirada con la cabeza (hueso Neck) | medio | medio | medio | pendiente: medir ejes |
| 10 | Objetos en la mano (papel, lapicera) con contacto | alto para «firmar» | alto | medio | pendiente |
| 11 | Revisión por imagen del render preliminar (modelo multimodal) | alto | medio | costo por video | pendiente |
| 12 | Bruma volumétrica, posproducción (`finish.py`) | bajo-medio | bajo | costo de render | evaluar en benchmark |

## VII. Benchmark

El video de Martín (despido sin causa, pieza b6f8d649) quedó fijo en `vps/escenas-3d/benchmark/`:
- el guion y la locución de esa pieza;
- 4 lugares y 8 tomas;
- el mundo escrito a mano y validado con el núcleo.

Se corre así:

`/opt/escenas-3d/benchmark/correr.sh <nombre> "VAR=si,…" [construir.py] [cada24]`

Esto renderiza un cuadro por segundo de cada toma en Modal, arma la hoja de contacto y mide la exposición de cada
toma. Los resultados y el original quedan en `/var/lib/escenas-3d/benchmark/<nombre>/` de la VPS. El resultado de
cada corrida está en `benchmark/RESULTADOS.md`.
