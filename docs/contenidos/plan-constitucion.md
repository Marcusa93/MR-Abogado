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

- Lo que más rinde hoy no es un motor más complejo sino Marco en cámara (art. 27: «no asumas que un motor más complejo
  produce necesariamente una mejor solución»). Blender y Three.js no se suman hasta que una pieza concreta los pida.
- Remotion cumple lo mismo que HyperFrames, que ya está instalado y probado; sumar los dos duplica mantenimiento.
- La constitución entera no va en cada pedido a la IA: cuesta tokens y diluye. Se reparte en reglas por etapa.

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

**Fase 3: motores.** Registro de motores; Python para gráficos y datos; otros solo con una pieza que los justifique.
