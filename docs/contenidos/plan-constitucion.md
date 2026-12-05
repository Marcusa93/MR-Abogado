# La constitución audiovisual frente a lo que ya existe

Contraste de `constitucion-produccion-audiovisual.md` con el sistema de contenidos al 04/12/2026, y plan por fases.
Datos de producción de las tres semanas anteriores: lo hecho a mano (reels de octubre) tuvo de 17 a 198
interacciones; lo automático, 1 y 7. Vistas, alcance y guardados llegan vacíos (falta `instagram_manage_insights`).
13 de unas 30 piezas de Instagram terminaron archivadas, sin motivo registrado.

## Qué área existe y qué falta

| Área (artículo) | Hoy | Falta |
|---|---|---|
| Mesa de entrada (6) | Propuestas del sábado, «Pedir a medida», `/propuestas`, `/guia`, `/nota`, videos por Telegram | Una ficha única por producción |
| Dirección general (7) | Repartida en `propuestas-core.ts` y `reels-fabrica` | Un plan explícito por pieza (objetivo, público, frase central) |
| Conocimiento (8, 18, 28, 29) | Notas y guías anclan en `normativa_chunks`; las piezas de Instagram, solo en el material de la propuesta | Anclar las piezas en fuentes y guardar qué afirmación sale de qué fuente |
| Audiovisual (9, 26) | Guiones en `historias-core.ts`, `escenas-core.ts`, `guion-reel-core.ts` | Frase central, modo narrativo, ganchos variados (hoy casi todo abre con una pregunta) |
| Universos (10, 21–23) | `estilos-visuales.ts` (9 estilos), plantillas HyperFrames, logo y cierre | Biblia persistente: paleta, tipografía, personajes, voz y música por universo |
| Sonido (11) | Voz Daniela (Piper); voz de Marco en lo grabado | Música y ambientes con licencia; identidad sonora por universo |
| Manifestador (12) | `Escena[]` en `escenas-core.ts` y la pieza que va a la VPS | Un manifiesto común a todos los formatos, con fuentes por escena |
| Dirección técnica (13, 27, 34) | HyperFrames, ffmpeg, Workers AI, Recraft, Veo 3.1 Lite | Registro de motores; Python para gráficos de datos (los demás, solo si una pieza lo pide) |
| Montaje (14) | ffmpeg en `vps/fabrica-contenidos`, subtítulos ASS, cierre con logo | Mezcla de música bajo la voz |
| Auditoría (15, 31) | Validaciones de forma (`vicios`, `limpiarPost`, largos) y la aprobación de Marco | **Un auditor independiente** que revise afirmaciones contra fuentes, privacidad y cuadros del render, con gravedad, y que bloquee |
| Memoria (16, 35) | Tablas de contenidos, propuestas y resultados; `rankingResultados` | Expediente por pieza; motivo de cada descarte; aprendizaje de lo que rinde |

## Evaluación crítica (art. 4)

Corrección de Marco (04/12/2026): la constitución rige los videos que hace el sistema, no los que Marco graba. Ejemplo
que dio: un creador que deja de usar modelos generativos «de guía» (gastan muchos créditos) y hace que Claude levante
cada escenario y cada escena en Blender para generar cada video. La escena 3D fija el espacio, los objetos, la cámara y
el movimiento; el modelo generativo solo pone el aspecto final. Así se dirige la toma en vez de sortearla.

- Blender entra como **motor de guía** del video por escenas: Claude arma la escena (script de Python de Blender), la
  VPS la renderiza en gris o en profundidad, a baja resolución y por CPU (no tiene placa de video), y eso guía la
  generación. Primero el cuadro inicial y el final de cada toma, que el modelo de video anima entre los dos; si aparece
  un modelo de video a video con control de profundidad accesible, el clip entero.
- Three.js queda para gráficos y datos animados dentro de HyperFrames; Remotion sigue afuera (HyperFrames hace lo mismo).
- La constitución entera no va en cada pedido a la IA: se reparte en reglas por etapa.

## Fases

**Fase 1: integridad y aprendizaje.**
1. Expediente por pieza (`contenido_expedientes`): material, frase central, fuentes, guion, decisiones, versiones,
   auditoría y resultado.
2. Auditor independiente antes de que la pieza llegue a Marco: otro modelo revisa cada afirmación contra el material y
   `normativa_chunks`, clasifica (hecho, inferencia, consejo) y la gravedad; mira los cuadros del render. Crítico:
   no llega; grave: se corrige solo una vez y vuelve a auditarse.
3. Motivo de descarte en un toque y ganchos variados sin repetir tema en 30 días.
4. Métricas completas de Instagram (permiso `instagram_manage_insights`; lo hace Marco con el agente).

**Fase 2: identidad.** Biblias de 2 o 3 universos (institucional, explicativo ilustrado, Marco en cámara); música con
licencia y mezcla bajo la voz; manifiesto común para historia, reel, carrusel y video por escenas.
*Hecho (04/12/2026):* `_shared/universos.ts` (institucional, explicativo con Martín, Norma y Laura, y escenario 3D;
el universo de Marco en cámara queda fuera: lo graba él), `_shared/musica-banco.ts` + mezcla con ducking en la VPS
(`mezclarMusica`, -14 LUFS; sin pistas en el banco la pieza sale solo con voz), `_shared/manifiesto.ts` guardado en
`contenido_expedientes.manifiesto`. La música se sube en Contenidos › Crear › Banco (sección «Música»).

**Fase 3: motores.** Blender como guía de escenas (piloto: un video de 20 a 30 s, comparado con el estilo ilustrado
actual en costo, coherencia entre tomas y resultado); registro de motores; Python para gráficos y datos.
*Avance (04/12/2026):* Blender 5.3 en la VPS (`/opt/blender`, Cycles en CPU) y `vps/escenas-3d/construir.py`: arma la
escena desde un JSON (lugar, objetos conocidos, luz, recorrido de cámara) y saca el cuadro inicial y el final. La IA
solo escribe el JSON, nunca Python. Una sala de tribunal a 8 muestras tarda unos 64 s (2 cuadros).
**Cambio de rumbo (04/12/2026, segundo ejemplo de Marco):** el reel de referencia es un solo mundo 3D low-poly
renderizado tal cual, sin IA de imagen ni de video: la cámara lo recorre, los objetos hacen lo que se dice (el edificio se
parte, la grúa levanta, la balanza se inclina), etiquetas blancas en el espacio, notas con la fuente de cada cifra y
cierre con «Comentá PALABRA». Marco eligió ese camino: el Escenario se hace **entero en Blender** con Workbench (unos
0,75 s por cuadro a 1080x1920 en la VPS, 1 GB; un video de 60 s, unos 20 minutos; costo cero salvo el texto de la IA).
Flujo: `video` con `universo: 'escenario'` (en Crear, «Escena 3D») → guion y auditoría de siempre → en segundo plano la
IA escribe el mundo y una toma por escena (`_shared/escenas3d-core.ts`, `ESCENARIO_SYSTEM`; validación con listas
cerradas y etiquetas que solo muestran cifras dichas en la escena) → la VPS (pieza `escenario`) hace la voz de cada
escena, renderiza las tomas con la duración de la voz y arma con subtítulos, música y cierre → aviso de siempre.
Ajustes tras la primera prueba: luz plana con contraste medio-alto, cuarto cerrado sin cielo y un protagonista fijo en
cada mundo.
El intento anterior (cuadros grises vestidos con IA y animados con Veo) quedó descartado; queda en `ia-video.ts` el
soporte de `last_frame`.
