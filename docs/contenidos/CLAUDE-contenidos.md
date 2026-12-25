# Contenidos, redes y videos — contexto para Claude

Separado de `CLAUDE.md` el 11/12/2026 (ocupaba casi todo el archivo y se cargaba en cada sesión). Es la memoria de
decisiones de Marco y de cómo está armado el circuito de contenidos: leelo antes de tocar ese código y mantenelo al día.
Las reglas generales del repo (CORS, llm-guard, `fetchOpenRouter`, `MODELO.*`, `verify_jwt`, tope de functions, R2) siguen
en `CLAUDE.md`.

- **Notas para la web (marcorossi.com.ar/notas):** `web_notas` + function `web-notas` (redacta y corrige anclada en
  `normativa_chunks`, búsqueda semántica + por número de ley) + `web-notas-publicas` (GET público que lee la web).
  Llegan a Marco por Telegram con Publicar / Corregir / Descartar (callbacks `nota_*` en `telegram-escrito-webhook`,
  comando `/nota`). Publicar es solo de Marco (trigger `web_notas_control_publicacion`). Cron `web-notas-generar` sábados 12:00 y 12:30 AR
  (dos notas para revisar el fin de semana, `max_pendientes` 2; antes lunes
  y jueves). Las búsquedas automáticas del editorial (sentencias, radar, actualización) quedaron pausadas el 30/11/2026.
- **Piezas de Instagram desde un texto (30/11/2026):** "Crear pieza" en Contenidos → `reels-fabrica` action `pieza`
  con `formato` historia | reel | publicacion | carrusel (`_shared/historias-core.ts`; la IA escribe solo con lo que dice
  el material y también el texto de la publicación, salvo que el equipo lo escriba; Pixabay elige el fondo, caché de 24 h
  en `stock_busquedas`) → servicio `fabrica-contenidos` de la VPS (`vps/fabrica-contenidos`, HyperFrames; plantillas en
  `vps/plantillas-video`: `historia-dato` para los videos 9:16, `placa` para las imágenes 4:5, sacadas con
  `hyperframes snapshot`) → `contenidos-media/piezas/<id>/` → aviso `tipo: 'piezas'` → borrador en Contenidos y la pieza
  a Marco por Telegram. `instagram_formato = 'historia'` se publica como STORIES (sin texto); `'carrusel'`, como
  CAROUSEL con las placas de `contenidos.imagenes`. En las plantillas, nada de `filter: blur()` grandes (la VPS no tiene
  placa de video) y la línea de tiempo se registra en el momento (HyperFrames no espera una que llegue después).
  Voz argentina gratis en la VPS: Piper (`/opt/piper`, voz `es_AR-daniela-high`).
- **Propuestas de Instagram (30/11/2026; ritmo semanal desde 01/12/2026):** como Editorial, nada se fabrica sin
  confirmar. Para crecer, una pieza del feed y una historia por día: cron `contenido-propuestas` (sábados 10:00 AR:
  Marco revisa todo junto el fin de semana) → `reels-fabrica` action `proponer` (`_shared/propuestas-core.ts`): el lote
  de la semana que viene según la **plantilla semanal (`SEMANA_FEED`; desde el 24/12/2026)**: lunes y viernes reel corto con voz, martes y
  sábado capítulo 3D de «Los casos de Martín» (`serie: 'martin'`, formato `serie3d` para la IA; se fabrica con `video`
  `universo: 'escenario'` y `CONTEXTO_SERIE_MARTIN`; la cola manda uno por vuelta), miércoles carrusel para guardar,
  jueves el reel que graba Marco (guiones de los sábados); el domingo no hay feed (`esDiaSinFeed`,
  que `primerDiaLibre` y `avisoDiaVacio` respetan). `ORDEN_FEED` queda solo para los pedidos a medida (`inicioLote`;
  pedido a mano en la semana, desde mañana). Columna `contenido_propuestas.serie`. **Feed ordenado (24/12/2026,
  Marco: «quiero un feed ordenado»; muestra en `docs/redes/feed-ordenado-muestra.jpg`):** el perfil alterna portada con
  imagen y portada azul plena, como un tablero. `portada.mjs` (el mismo archivo en `vps/fabrica-contenidos` y
  `vps/fabrica-reels`: si cambia uno, copiarlo al otro) dibuja las dos caras: `imagen` (cuadro limpio arriba, panel navy
  abajo con «MARTÍN · CAP. N» o el área y el título) y `azul` (título grande arriba, `palabraDestacada` en celeste). Logo
  siempre abajo a la izquierda; arriba a la derecha nada, ahí va el ícono de reel de Instagram. La cara natural es imagen
  para Martín y Marco, azul para lo demás (publicaciones y carruseles van siempre en azul; `crema` quedó sin uso). Cada
  reel sube las dos (`portada` y `portada_b`): `contenidos.imagen_url` es la que sale, `portada_alt` la otra y
  `portada_cara` cuál es la primera. `ordenarPortadas` (`_shared/portadas.ts`; la cuenta, pura y testeada, en
  `portadas-core.ts`) corre en `instagram-programados` cada 15 minutos antes de publicar y cambia la cara de lo
  programado para que no queden dos iguales juntas; lo publicado no se toca. Los reels cortos con fondo de foto no tienen
  segunda portada. Rehacer las de un reel ya hecho: `reels-fabrica` `{ "action": "rehacer_portadas", "contenido_id", "seg",
  "area", "titulo" }` con el secreto de cron (`seg`: un momento sin cartel arriba). **Control de la grilla**
  (`_shared/grilla-feed.ts`, 05/12/2026): `instagram-programados` a las 18:00 AR avisa por Telegram lo que sale de la semana tipo hoy
  o mañana (una pieza de más, en domingo, un capítulo fuera de martes y sábado, algo subido desde el celular, que
  `redes_publicaciones` trae sin `contenido_id`), con «No publicar» (`pz_borr`); los domingos, la semana que viene
  entera (las propuestas sin aprobar ocupan su día). A mano: `{ "grilla": "semana" | "dia", "sin_enviar": true }`. **Temporadas de Martín (05/12/2026):** `proponer` con
  `{ temporada: N, temas? }` (hasta 12; Telegram `/temporada 8 …`; recuadro en Contenidos › Ideas) propone N capítulos
  para los próximos martes y sábados sin capítulo (`diasDeTemporada`, `capitulosOcupados`), sin repetir los hechos. Un
  capítulo se programa siempre martes o sábado y lo demás deja esos días libres (`primerDiaLibre`/`diaSinChoque`/
  `programarPieza` con `capitulo`; `esCapituloPieza` = tiene propuesta con `serie`). En Shorts los capítulos van
  primero: otro video solo usa el cupo que sobra después de los capítulos del mes (`capitulosPorSubir`). Invitaciones (`sumarInvitacion` en `reels-core.ts`): los capítulos invitan a seguir la
  cuenta y los carruseles a guardar y compartir; si la palabra `CASO` está activa (creada apagada, link a WhatsApp),
  suman «Comentá CASO». **Historias aparte (02/12/2026):** dos por día, a las 10:00 y
  18:00 (`TURNOS_HISTORIA`, `turnoHistoria`), con su propio lote (`proponer` con `tipo: 'historias'`, cron
  `contenido-historias` sábados 10:20 AR), un solo mensaje de Telegram con «Aprobar las N historias», y el ritmo por turno
  (`primerTurnoLibre`, `turnosConHistoria`); solo Instagram (y Facebook): a TikTok y YouTube van los videos del feed.
  **A pedido:** `/propuestas para el 5 y el 6 a las 10 y a las 18, que hablen de…` en el bot de contenidos (o un audio que
  empiece con «propuestas»), o «Pedir a medida» en Contenidos → `proponer` con `indicaciones`: un modelo liviano lee días,
  horas, formatos y temas (`pedidoSystem`, `leerPedido`, `planDePedido`) y la IA propone eso, aunque ya haya piezas esos días. Con material real
  (artículos aprobados, notas publicadas, áreas de las consultas sin datos de nadie, ideas del equipo) y 4 fondos para
  elegir. Tabla `contenido_propuestas`; se confirman en Contenidos («Propuestas para Instagram», «Aprobar todas») o por
  Telegram (bot de contenidos, callbacks `cp_*`, `cp_todas` al final del lote). «Aprobar todas» (`aprobar_lote`) las deja
  `en_cola` y el cron `contenido-cola` (cada 2 min, action `cola`) las manda a la fábrica de a dos. **Lo que la gente busca
  (24/12/2026, idea de un reel que pasó Marco):** `_shared/preguntas-gente.ts` trae del autocompletado de Google (Argentina, gratis, sin
  clave, no oficial) dudas por área, 2 comienzos por área que rotan cada semana (`SEMILLAS`), sin las de otros países; van al
  mensaje de los lotes (no a los pedidos a medida) para elegir tema y palabras, nunca como dato legal (`fuente`: «Búsquedas: …»). Si
  Google no responde, el lote sale igual. Del mismo reel se descartaron Apify, copiar a otros creadores, Remotion y Zernio.
  **Fallas (24/12/2026):**
  `escribirPieza` (`_shared/historias-core.ts`) le pide a la IA hasta 3 veces un texto que entre en la placa, y lo que se lee
  nunca se corta a la fuerza (el 21/12 salió una historia terminada en «rubros del conve»); si la fábrica falla, la idea
  vuelve una vez a la cola (`Reintento automático` en `error`) y, si falla de nuevo, llega un aviso. **Lo confirmado se
  programa solo**: al terminar, la pieza queda aprobada para su día (`_shared/ritmo-contenidos.ts`, `programarPieza`;
  si su hora pasó, el primer día libre) y llega por Telegram con «Publicar ahora mismo» (`pz_ya`), «Cambiar de día» (`pz_otro`: el primer día o turno libre después del que tenía), «Sacar del calendario» (`pz_borr`; nombres del 24/12/2026: los de antes confundían a Marco) y «Descartar» (`botonesPiezaProgramada`, 05/12/2026). Las piezas
  hechas a mano siguen con Programar / Descartar (`pz_prog`); cada una se descarga desde Contenidos (video o placas, «Copiar
  texto», `AccionesDescarga` en `reels.tsx`) para subirla a mano a TikTok. A las 18:00 AR, `instagram-programados` avisa si mañana no
  hay nada del feed, con las piezas listas para programar (`pz_vacio`) o «Pedir propuestas» (`cp_pedir`). Fondos:
  `_shared/stock-videos.ts` (fotos verticales para las placas, búsqueda en inglés y castellano, sin repetir 45 días:
  `contenidos.fondo_stock`). 
- **Fondos del banco, no de Pixabay en vivo (01/12/2026):** la búsqueda en el momento traía paisajes, ríos y hasta autos
  en llamas (el filtro sacaba a las personas y quedaba eso). Ahora el banco se llena con fotos libres por tema:
  `reels-fabrica` action `banco_importar` `{ consulta (inglés), categoria (de Pixabay: business, people, computer…),
  tema, cantidad }` (solo el sistema) busca en Pixabay, una IA mira cada foto (`BANCO_STOCK_SYSTEM`: sirve o no para un
  estudio jurídico) y guarda las que sirven, listas y aptas, con `nombre` `pixabay:<id>`. A pedido de Marco van con
  gente (personas mayores, de traje, reunidas, trabajando); lo que sube el equipo sigue sin caras ni textos legibles.
  `candidatosFondo`: primero el banco que coincide con la búsqueda; con `BANCO_LLENO` (40) o más medios, se completa con
  lo menos usado del banco y Pixabay no se usa. Los videos aceptan fotos del banco (`conFotos`; la VPS las mueve con
  `fondo_tipo: 'imagen'`). `refrescar_fondos` vuelve a elegir los fondos de las propuestas que siguen esperando.
- **Video largo, banco del estudio y estilo ilustrado (01/12/2026):** `reels-fabrica` action `video` (reel de 45 a 90 s
  por escenas, `_shared/escenas-core.ts`) → pieza `tipo: 'escenas'` en `vps/fabrica-contenidos` (solo ffmpeg: voz de
  Daniela por escena, subtítulos ASS grandes de 1 a 3 palabras). Fondos de las escenas: estilo `ilustrado` (dibujos con
  Cloudflare Workers AI, `_shared/ia-imagenes.ts`, secretos `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_AI_TOKEN`; sin ellos o
  si fallan, Recraft por OpenRouter `POST /api/v1/images`, unos US$ 0,007 por dibujo; `IA_DIBUJOS=recraft` lo pone
  primero) o `real`
  (banco del estudio y, si no hay, IA): **Pixabay no se usa en escenas ni en tomas de apoyo**, no acompañaba lo que se
  dice. Banco del estudio: tabla `banco_medios`, archivos en `contenidos-media/banco/`, actions `banco_subida` y
  `banco_etiquetar` (la VPS saca la miniatura con `POST /miniatura`, Haiku etiqueta y marca no apto si ve una cara o un
  texto legible). «Hacer reels» suma tomas de apoyo (`inserciones`) del banco encima del video grabado.
  Cierre con el logo animado: plantilla `vps/plantillas-video/cierre-logo` (adaptada del bloque `logo-outro` del catálogo
  de HyperFrames, `hyperframes catalog`: 448 bloques), renderizada una vez en la VPS (`cierre.mp4`, comando en el HTML);
  las dos fábricas la pegan al final del video largo y de cada reel (`CIERRE_LOGO`). HyperFrames en la VPS pide Node 22:
  `PATH=/opt/node22/bin:$PATH`. Las skills oficiales de HyperFrames están instaladas en Claude (`hyperframes`,
  `hyperframes-registry`, `media-use`, `style-sampling`…): leelas antes de tocar `vps/plantillas-video`.
  Escenas animadas (01/12/2026): en el estilo ilustrado cada dibujo se anima con Veo 3.1 Lite por OpenRouter
  (`_shared/ia-video.ts`, `POST /api/v1/videos`, 720p sin audio, US$ 0,03/s: unos US$ 1,80 por video de 8 escenas).
  `video` guarda el pedido en `video_animaciones` y el cron `video-animaciones` (cada minuto, action `animaciones`)
  junta los clips y manda el video a la VPS (espera máxima 15 min; lo que falta va con el dibujo quieto).
  `IA_ANIMAR=no` lo apaga. El cierre dice «Primera consulta virtual sin cargo · Llevate un diagnóstico de tu caso» (05/12/2026, Marco: no le
  gustaba lo de los 20 minutos; antes «Primera consulta gratis · 20 min» y «Consulta presencial y virtual»). Captions,
  placas, guías, palabras clave, LinkedIn, la respuesta automática de Instagram, el auditor y los prompts dicen lo mismo
  (`CTA_CONSULTA` en `reels-core.ts`, `CIERRES` en `historias-core.ts`, `cierre-logo` re-renderizado); nada más se ofrece
  sin costo. La web y los mails a clientes (`mails-clientes.ts`) siguen con los 20 minutos.
  Estilos de dibujo: `_shared/estilos-visuales.ts` (plano, acuarela, 3D, plastilina, cómic, retro, collage, pizarra,
  isométrico; `estilo_visual` o `variar`), con muestras en `frontend/public/estilos/` (action `muestra_estilos`).
  Sin nombrar estudios ni artistas en los prompts. El estilo también sirve en historia, reel, publicación y carrusel:
  `pieza` con `estilo_visual` (salvo `'foto'`) dibuja un fondo con `prompt_imagen` (lo escribe la IA en
  `historias-core.ts`), lo guarda en `piezas/<id>/fondo.*` y lo manda a la VPS (`fondo_tipo: 'imagen'` en los videos,
  que `fondoEscena` mueve; `'foto'` en las placas). Sin estilo, el fondo de siempre (banco del estudio o stock).
- **Pantalla de Contenidos (06/12/2026, pedido de Marco: «que esté todo más claro»):** seis pestañas en
  `pages/contenidos.tsx` (`?tab=`; los links viejos `revisar`, `todo`, `palabras`, `banco` y `guias` siguen andando por
  `ALIAS`, y `?pieza=<id>` de los avisos abre la pieza o lleva la propuesta a su pestaña). Pendientes: solo lo que espera
  el OK (resumen con «Revisar de a una» o «Estás al día», guiones, ideas `PropuestasPanel`, piezas para programar y
  LinkedIn `ParaProgramar`, guías; «Cómo funciona» plegado con el `Circuito`). En marcha (`EnMarcha`: con problemas,
  fabricándose y `PropuestasEnMarcha`). Calendario: Próximos días (`ProximosDias`: semana de un vistazo y programado con
  «No publicar»; lo publicado plegado), Cómo queda el perfil (grilla) y Mes. Crear: tres tarjetas (propuestas
  `PedirPropuestas`, video con guion = `HacerPiezaDialog` con `formatoInicial: 'video'`, pieza desde un texto) y «Más
  opciones». Biblioteca: Todo lo hecho (filtros, lista o tablero, «Elegir varias»), Guías, Palabras clave, Ideas y Banco.
  Resultados: `GastoDelMes` arriba. Piezas en `components/contenidos/para-revisar.tsx`.
  **Informe de flujos (10/12/2026, `docs/contenidos/informe-flujos-contenidos.html`):** Pendientes abre con «Hoy y
  mañana en las redes» (`HoyYManana`, `piezasDeHoy`); cada pieza muestra cuadritos por red IG/FB/TT/YT o IN
  (`components/contenidos/redes-pieza.tsx`, `cuadritosDe` puro y testeado en `redes-pieza.test.ts`; `useRedesDePiezas`)
  en Biblioteca, lo programado y Hoy. Las piezas listas con el mismo título y formato se agrupan (`agruparVersiones`:
  la más nueva adelante, «Archivarlas» para las anteriores). Los storyboards se aprueban también en la app
  (`components/contenidos/storyboards.tsx`, `StoryboardsParaAprobar`). `reel_estado` acepta `storyboard` desde la
  migración `20261210060000` (antes el update fallaba sin aviso y la pieza figuraba «fabricándose»).
  **Un solo OK por semana (10/12/2026, Marco: «validar menos, publicar más», «BIEN visual»):** Pendientes abre con
  `LoteSemana` (`components/contenidos/lote-semana.tsx`): tira de días con la pieza del feed coloreada por servicio
  (`servicioDe`, testeado en `lote-semana.test.ts`), sus historias y su LinkedIn; «Aprobar la semana» deja las ideas
  `en_cola`, aprueba LinkedIn y pone lo terminado en su hueco (`planDeHuecos`/`programarPlan` de `para-revisar.tsx`).
  Las ideas con `aviso_juridico` quedan afuera. Lo de a una quedó plegado («Ver y cambiar una por una»). **Storyboard
  por excepción:** un capítulo de una idea aprobada sin observaciones moderadas o graves del auditor se produce sin
  storyboard (`pideStoryboard` en `auditoria-core.ts`; `STORYBOARD_SIEMPRE=si` lo vuelve a pedir siempre). Crear suma
  «Desde un fallo o una noticia» (carrusel con plantilla) y «Un video por servicio»; se sacaron el plan del mes, el
  guion manual para grabar y los textos por red desde un video de Drive (sin uso).
- **Contenido desde un caso del estudio (10/12/2026, Marco: «si mando una actuación, que se genere un contenido del caso
  anonimizado o con el prompt que yo le agregue»):** Crear › «Desde un caso del estudio» o el megáfono de cada actuación
  (`HacerContenidoBoton` → `/contenidos?tab=crear&actuacion=<id>`) abre `components/contenidos/desde-un-caso.tsx`:
  1 elegir expediente y actuación, documento o texto pegado; 2 `reels-fabrica` action `caso_anonimo` la lee con los
  permisos del usuario (RLS) y la cuenta sin datos (`_shared/caso-anonimo.ts`: `ANONIMIZAR_SYSTEM`, y `restos`/`tapar`
  sacan con reglas fijas los nombres de la carátula y del cliente, DNI, CUIT, expedientes y mails; testeado en
  `caso-anonimo.test.ts`); Marco lo revisa y corrige; 3 el texto va al diálogo de la pieza de siempre. No se fabrica nada
  sin ese paso. El mapa de servicios (Calendario) cruza cada área con las consultas de 90 días (y las que vinieron por
  redes, `consultas.origen`) y las causas en trámite (`cruceDeServicios`). Las guías se corrigen por página desde la app
  y el motivo de descarte queda en `web_guias.correcciones` (`descarte`), que las guías nuevas leen.
- **Reparto por área y origen obligatorio (10/12/2026, Marco: «hacé las dos»):** las propuestas automáticas (no los
  pedidos a medida) reciben `bloqueReparto` (`_shared/servicios-core.ts`, testeado en `servicios-core.test.ts`):
  `repartoDelLote` en `reels-fabrica` cuenta lo publicado, programado y propuesto de 30 días (feed o historias) y
  `cuposDelLote` reparte el lote hacia laboral 30, civil 30, previsional 20, familia 15 y el estudio 5 % (penal 0).
  Mismas palabras y pesos que el mapa de Calendario (`lote-semana.tsx`; el test compara las dos). «Cómo nos conoció»
  es obligatorio al cargar una consulta (alta y agendar reunión, `components/consultas/origen-consulta.tsx`) y la ficha
  de las que no lo tienen lo pregunta en un toque (`PreguntaOrigen`).
- **Mundos, medición y video de Marco (10/12/2026, Marco: «variedad sin perder la estética del feed», «que el sistema
  me diga: Marco, mandame un video tuyo», «terminar con la intuición»):** `_shared/mundos-core.ts` (puro, testeado en
  `mundos-core.test.ts`) decide el mundo de cada día sobre `SEMANA_FEED`: un solo acento de color por semana
  («¿Es legal si…?» stickman o «Archivo», el viernes, alternados; el que rinde 30 % más va dos de cada tres
  semanas, el que rinde menos de la mitad se pausa), Martín martes y sábado, carrusel miércoles, Marco jueves (y el
  lunes si su cara rinde 30 % más). `planLote(…, mundos)` le pone `mundo` al acento y no propone los
  días de Marco; columna `contenido_propuestas.mundo` (`eslegal` | `archivo`), formatos `eslegal`/`archivo` para la
  IA; la cola los fabrica con `video` universo `stickman` (seis pasos: sin otro OK) o `archivo` (guion con OK).
  Medición: `_shared/medicion-core.ts` (puntaje guardar/compartir 3, comentar 2, me gusta 1; a los 2 días; índice
  contra la mediana de la cuenta por mundo y por tema, semanas con consultas por redes y seguidores; testeado) y
  `_shared/medicion.ts` (`datosMedicion`; lo subido desde el celular cuenta como Marco). `reels-fabrica` actions
  `medicion` (Contenidos › Resultados › «Qué funciona», `que-funciona.tsx`), `informe_semana` (cron
  `contenido-informe`, sábados 9:30 AR, aviso INFORME) y `pedir_video` (cron `contenido-pedir-video`, martes a
  sábado 19:00 AR (el sábado cubre el lunes): si el día de Marco viene en 1 o 2 días sin video, le manda el guion sin grabar con «Marco,
  mandame un video tuyo diciendo más o menos esto»; respondiendo, sigue por `contenido_telegram`). Con
  `sin_enviar: true` muestran lo que mandarían. Las propuestas automáticas reciben `bloqueMundos` y
  `bloqueAprendizaje`.
- **Circuito y costo por pieza (05/12/2026, pedido de Marco: no entendía dónde aprobar y dónde programar):** «Para
  revisar» abre con `Circuito` (`para-revisar.tsx`, `pasosDe`): 1 Aprobar ideas (propuestas; «Aprobar y fabricar» no
  publica), 2 Se fabrica, 3 Para programar (lo terminado sin día: lo hecho a mano), 4 Programado (lista con «No
  publicar» y la semana). Lo aprobado como idea pasa solo del 1 al 4. Costo de cada pieza: `llm_costos.contenido_id`;
  `reels-fabrica` corre cada pedido dentro de `conCostoDe` y ata lo gastado con `asignarCostos(id)` al crear el
  borrador (`_shared/openrouter.ts`, AsyncLocalStorage); la voz (`voz-elevenlabs`) y la placa de Modal (`gpu-modal`,
  estimada: segundos de Blender que informa la VPS en `gpu` más 90 s de arranque por toma, × US$ 0,00034) llegan en el
  aviso. RPC `costos_contenidos(ids)`; `CostoBadge` en las tarjetas. Lo que falla antes de crear el borrador no se ata.
- **Anuncios de Instagram (05/12/2026, Meta Ads):** el sistema propone y Marco aprueba; nada gasta sin su OK ni pasa del
  tope del mes. `_shared/meta-ads.ts` (Marketing API: una campaña por anuncio, en pausa hasta el final y borrada si
  algo falla; `source_instagram_media_id`) y `_shared/anuncios.ts` (proponer, aprobar con control de tope, pausar,
  control diario, verificar). Tablas `anuncios` y `anuncios_config` (tope, presupuesto, días, edades; la edita solo
  `can_admin_caja`). Crons `anuncios-proponer` (sábados 10:40 AR) y `anuncios-control` (9:30 y 21:30) →
  `instagram-token-refresh` `{ anuncios }`; la app usa `instagram-publish` `{ anuncio: { accion, id } }` (aprobar,
  pausar y reanudar solo Marco); Telegram `an_ok`, `an_mit`, `an_no`. Panel en Contenidos › Resultados.
  Credenciales aparte del token de Instagram (ese no tiene permisos de anuncios): `META_ADS_TOKEN` (usuario del
  sistema, lo carga Marco) y `META_AD_ACCOUNT_ID`. Pasos y prompt en `docs/redes/prompt-meta-ads.md`.
  Objetivos: `alcance`, `interaccion` y `consultas` (22/12/2026: OUTCOME_TRAFFIC con botón a
  www.marcorossi.com.ar/contanos-tu-caso y `utm_campaign=anuncio-<id>`; el control guarda `clics` de Meta y
  `consultas` contadas por `consultas.origen_web`, y pausa por falta de clics, no de interacciones). Mientras
  falten, el cron de los sábados le recuerda a Marco por Telegram que conecte la cuenta.
- **Control de Contenidos (02/12/2026):** «Revisar de a una» arriba de Para revisar (`components/contenidos/revision-sabado.tsx`):
  propuestas, piezas listas, LinkedIn y guías en una sola fila, con teclado (A, D, flechas, Esc); aprobar una propuesta
  la deja `en_cola` (`useEncolarPropuesta`; la política UPDATE de `contenido_propuestas` acepta `en_cola`). Calendario
  suma la vista «Grilla» (cómo queda el perfil, `grilla-perfil.tsx`) y «Elegir varias» en Agenda y Todo (mover, quitar
  fecha, a borrador, archivar). Resultados abre con «Cómo está todo» (`estado-sistema.tsx` → RPC `contenidos_estado()`:
  fallas de 14 días, vencimientos, cupo de Shorts, cola de la fábrica y gasto de IA del mes por grupo de `llm_costos`).
- **Otras redes y métricas (01/12/2026):** Facebook sale del mismo login de Meta: si la configuración trae permisos de
  páginas, `instagram-oauth-callback` guarda la página (`social_connections` provider `facebook`, token de página).
  Crear esa configuración pide acceso avanzado a `public_profile`, que exige el portfolio verificado: Marco eligió
  verificar el negocio, y con la configuración nueva cambia `INSTAGRAM_CONFIG_ID` y se reconecta una vez (pasos y
  prompts en `docs/redes/prompt-facebook.md`). Queda armado también el camino sin verificación (usuario del sistema,
  `FACEBOOK_SYSTEM_TOKEN` + `instagram-token-refresh` con `{ "conectar_facebook": true }`).
  Lo publicado en Instagram se publica también en las redes conectadas (`_shared/redes-contenidos.ts` + `redes-facebook.ts`,
  fase 3 de `instagram-programados`, interruptor `REDES_PUBLICAR_ACTIVO`); estado por contenido y red en `contenido_redes`,
  `contenidos.redes_omitidas` para excluir; el botón es `instagram-publish` con `{ contenido_id, red }`. En Facebook
  salen también los posts de LinkedIn ya publicados (07/12/2026, Marco: «que se suban todas las cosas»): texto en el muro
  con sus imágenes (`publicarTextoEnFacebook`). Métricas:
  `_shared/redes-metricas.ts` (control diario `instagram-token-refresh` con `{ "metricas": true }`, cron `redes-metricas`
  7:00 y 20:00 AR) → `redes_publicaciones` (toda la cuenta, también lo subido desde el celular), `redes_metricas` (una foto
  por día), `redes_seguidores`; vista `redes_resultados`; pestaña «Resultados» de Contenidos. Vistas, alcance y guardados
  piden `instagram_manage_insights`/`read_insights`. TikTok no aprueba apps que solo publican en cuentas propias, y
  YouTube deja privados los videos de proyectos sin auditar (docs/redes): Marco eligió lo gratis. **TikTok (22/12/2026, plan
  Basic de Upload-Post)**: sale solo si la cuenta está conectada en el perfil `default` de Upload-Post (`cuentaTiktok` lo mira
  en cada envío), con `is_aigc` en lo que arma la fábrica (`reel_trabajo_id` nulo) y sin él en lo que graba Marco. Sin cuenta
  conectada, el video le llega por el bot de contenidos con el texto y el botón «Ya está en TikTok» (callback `tt_ok`).
  Métricas y seguidores de TikTok entran con las de YouTube. **YouTube**:
  Shorts por Upload-Post (`_shared/redes-uploadpost.ts`, secretos `UPLOAD_POST_API_KEY` y `UPLOAD_POST_USER`, tope
  mensual opcional `UPLOAD_POST_MAX_MES`, 0 = sin tope desde el Basic; `instagram-token-refresh` con `{ "verificar_upload_post": true }` comprueba
  la clave, lista los perfiles y marca YouTube y TikTok conectados; el canal está en el perfil `default`). TikTok y YouTube reciben
  solo videos. `REDES_PUBLICAR_ACTIVO` es `true` o la lista de redes que salen solas (01/12/2026: `tiktok,youtube`). Al
  sumar una red, la fase 3 toma lo publicado en Instagram en las últimas 48 h: lo que no deba salir va a
  `contenidos.redes_omitidas` antes de prenderla.
  **Cupo diario de YouTube (22/12/2026):** es de Upload-Post y compartido por todos sus clientes; se renueva 05:00 AR y a la
  tarde se agota. Por eso los Shorts automáticos se cargan de 05:15 a 09:00 AR del día siguiente a Instagram y YouTube los
  publica a las 19:00 (`turnoYoutube`). Un fallo con `retry_at` **no es error**: Upload-Post lo sube solo, y reenviarlo lo
  duplica. Para mirar antes de reintentar: `instagram-token-refresh` `{ "subidas_upload_post": true }`. Una pieza suelta:
  `instagram-programados` `{ "publicar_en_red": { "contenido_id", "red" } }`.
  **Shorts para el buscador (07/12/2026, Marco: «más views en Shorts»):** cada video que sale a YouTube lleva título y
  descripción escritos para la búsqueda (`_shared/youtube-core.ts` puro y testeado en `youtube-core.test.ts`;
  `youtube-textos.ts` con `MODELO.liviano`, uso `youtube-textos`): título de hasta 100 caracteres con « #Shorts», la
  descripción con la consulta, «Si buscabas:» y los hashtags con #Shorts primero. Y sale sin el cierre del logo: la
  fábrica de contenidos lo corta (`POST /sin-cierre`, compara el final con `cierre.mp4` por SSIM y corta solo si
  coincide) y lo deja en `contenidos-media/youtube/<id>.mp4`. Si algo falla, sale como antes. `YOUTUBE_TEXTO_IA=no` y
  `YOUTUBE_SIN_CIERRE=no` los apagan.
  **Cola de Shorts (25/12/2026, Marco: «los shorts también, cómo hago para crecer»):** `contenido_redes.programado_para` en
  filas `pendiente` de YouTube: `siguienteDeLaCola` sube una por día en el turno de la madrugada y sale a las 19:00, además
  de lo del feed; sin cupo vuelve a la cola. Un reel subido a mano a Instagram se trae como pieza con `instagram-programados`
  `{ "recuperar_reel": { "media_id", "titulo" } }` (`_shared/recuperar-reel.ts`; omite Facebook y TikTok, no publica). Así
  quedaron en fila los ocho de octubre, del 26/12/2026 al 02/01/2027.
- **Facebook por Upload-Post (22/12/2026):** la página «Marco Rossi Abogado» sale por Upload-Post, sin los permisos de páginas
  de Meta: fila `facebook` de `social_connections` con `access_token = 'upload-post'` y `account_id` = la página. La cuenta de
  Marco administra ocho páginas (gastronomía y clientes incluidos): `facebook_page_id` va siempre explícito (`pedidoFacebook` falla
  si falta) y la página se elige con `instagram-token-refresh` `{ "verificar_upload_post": true, "pagina_facebook": "<id>" }`.
  Reels, fotos, carruseles e historias (los posts de LinkedIn, solo con el botón). Activo desde el 22/12/2026 con el OK de Marco (`REDES_PUBLICAR_ACTIVO=tiktok,youtube,facebook`).
- **Guiones para grabar y origen de las consultas (02/12/2026):** los sábados 10:30 AR (cron `contenido-guiones`)
  `reels-fabrica` action `guiones_semana` manda por el bot de contenidos dos guiones para que Marco grabe con el
  celular (`_shared/grabaciones.ts`; fuentes sin guion en 60 días y el enfoque de lo que mejor anduvo). Respondiendo
  con el video (hasta 20 MB, el tope de Telegram), `telegram-contenido-webhook` lo sube a `contenidos-media/<autor>/` y
  llama a `iniciar` a su nombre (x-cron-secret + `autor_id`); el mensaje → guion queda en `contenido_telegram`. Cada
  reel cortado llega con Programar / Descartar (`pz_prog` sin fecha: primer día libre del feed a la hora del formato).
  Una pieza del feed y una historia por día también al programar a mano: `diaSinChoque` (functions) y la tarjeta de
  «Para revisar»; las propuestas sin responder vencen en cada vuelta de la cola. `avisar_pieza` reenvía a Marco una
  pieza terminada en borrador. Las propuestas miran cómo les fue a las publicaciones (`redes_resultados`,
  `rankingResultados`). «Cómo nos conoció»: `consultas.origen` (no `canal`, que en la agenda es el tipo de reunión);
  `ingesta-web` lo completa desde `origen_web.fuente`; cuadro en Contenidos › Resultados. El WhatsApp de la respuesta
  automática de Instagram ya trae «Hola, los vi en Instagram.».
- **Guiones en selfie (22/12/2026, Marco: «algo para grabar fácil, sin trípode, sin tantas tomas, reflexivo»):** de los 8
  guiones por tomas enviados desde el 01/12 no se grabó ninguno. `guiones_semana` manda ahora 5 tarjetas (`_shared/selfie-core.ts`,
  testeado en `selfie-core.test.ts`): una sola toma, la primera frase para decir tal cual, dos o tres ideas y el cierre. Una
  por eje (`EJES_SELFIE`: tribunales, injusticias, IA y derecho, IA en gobiernos locales, oficio). La IA no inventa
  anécdotas: las pide entre corchetes. El guion guarda `modo: 'selfie'`; `hojaDeRodaje` devuelve una toma y al llegar el
  video se arma el reel solo. Los guiones viejos siguen por tomas. Muestra sin mandar ni guardar: `{ "sin_enviar": true }`.
  Tarjetas ya escritas (sin IA, mismo control): `reels-fabrica` `{ "action": "guiones_semana", "tarjetas": [...], "sin_enviar": true }`
  para verlas y sin `sin_enviar` para mandarlas (22/12/2026: tres de IA; en su TikTok los de IA llegaron a 63.900-83.800 vistas, pero entre 12/2024 y 08/2025).
- **Colaboración con la cuenta personal (22/12/2026):** @marquitorossi (personal, 22,9 mil seguidores) y @marcorossi.estudio
  (1.031) van en colaboración en los reels que graba Marco (`reel_trabajo_id`); Martín, carruseles e historias, solo del
  estudio. Secreto `IG_COAUTORES=marquitorossi` (sin él no cambia nada). El sistema publica desde el estudio e invita;
  Marco acepta en Instagram (le llega el link por Telegram). Si Instagram rechaza la invitación, el reel sale igual sin
  coautor. Conectar la personal como segunda fila `instagram` de `social_connections` rompería la publicación y las
  métricas, que toman la más nueva: antes hay que separar las cuentas. Los reels guardan además `datos.retencion`
  (`ig_reels_avg_watch_time`, `reels_skip_rate`); Meta no documenta la unidad: mirarla con datos reales antes de mostrarla.
  `problemasGancho` (selfie-core) frena primeras frases con pregunta, saludo, fórmula o largas; cada tarjeta trae hasta 3.
- **Guías para descargar (02/12/2026):** «comentá DIGITAL y te la mando». Se piden en Contenidos › Guías o con
  `/guia …` en el bot de contenidos (público clientes o colegas, palabra clave opcional). **Entrevista antes de escribir
  (03/12/2026):** la IA le hace a Marco de 3 a 5 preguntas (tabla `guia_entrevistas`, `PREGUNTAS_SYSTEM`), por el bot
  (se responde al mensaje con texto o audio; botones `gu_ya` «Escribila así» y `gu_can`) y en Contenidos › Guías;
  `guia_responder` la escribe con sus respuestas como «criterio del estudio» (`web_guias.criterio`, que las correcciones
  reusan) y con `MODELO.preciso`; «sin preguntas» la escribe directo. Hay guías jurídicas y de legaltech (prompting,
  skills, herramientas combinadas, vibecoding), con tono disruptivo. `web-notas` modos `guia_*`
  (`_shared/guias-core.ts`: formato de páginas, `GUIA_SYSTEM`, validación; `guias.ts`: fábrica, PDF con pdf-lib y
  Telegram; `guias-bot.ts`: botones `gu_*` y correcciones respondiendo con texto o audio). La IA escribe anclada en
  `normativa_chunks` como las notas; la fábrica dibuja las páginas 4:5 con la plantilla `vps/plantillas-video/guia`
  (portada con dibujo, pasos, línea de tiempo, ejemplo, checklist, comparativa, modelo, normas, cierre y la página del
  anuncio) en el bucket público `web-guias/<id>/<versión>/`; al avisar, se arma el PDF y llega a Marco con Publicar /
  Corregir / Descartar. Publicada: `web-notas-publicas` `?guias=1` / `?guia=slug` la sirve a la web
  (marcorossi.com.ar/guias, SSR como las notas) y queda el carrusel que la anuncia para programar.
- **Palabras clave de Instagram (02/12/2026):** «comentá X y te lo mando», manejado desde Contenidos › Palabras clave
  (tabla `palabras_clave`: cada palabra manda una guía, una nota, un link o un texto; activa o apagada, con `hasta`
  opcional; una activa por palabra). Una guía publicada activa su palabra sola (`activarPalabraGuia`). ManyChat (Pro)
  tiene UNA sola automatización que manda el comentario a `instagram-webhook` (header `x-manychat-secreto` =
  `MANYCHAT_SECRETO`, cuerpo `{ texto, contacto_id, usuario, nombre }`); `_shared/palabras-core.ts` elige la palabra y
  arma el mensaje; sin palabra activa devuelve mensaje y link vacíos y ManyChat no manda nada. Cada pedido queda en
  `guia_pedidos` (con `texto` y `palabra_id`). Prompts en `docs/redes/prompt-manychat-guias.md`.
- **LinkedIn diario (01/12/2026):** perfil personal de Marco, en primera persona, de lunes a viernes; nada sale sin su
  OK. **Revisión de fin de semana** (desde 01/12/2026; Marco en la semana trabaja a full): cron `linkedin-semana` (sábados
  11:00 a 11:50 AR, cada 10 min) → `linkedin-publish` action `semana` (`prepararSemana` en `_shared/linkedin-diario.ts`;
  reglas, voz y turnos en `_shared/linkedin-core.ts`): arma de a uno los posts de lunes a viernes de la semana que viene
  (`diasLoteLinkedin`; el borrador guarda su día en `publicar_el` mientras espera) y al final manda «Aprobar los N»
  (`li_semana`). El cron diario de las 7:30 se apagó; action `preparar` (el post de hoy) queda para usar a mano. Cada
  post lleva material real (lunes actualidad: notas y Editorial;
  martes y viernes derecho: una reflexión de Marco sobre lo publicado en Instagram, sin describir la pieza; miércoles
  IA: hechos del sistema, `HISTORIAS_SISTEMA`; jueves consultas: solo áreas y cantidades) y lo manda por el bot de
  contenidos con Publicar / Editar yo / Corregir / Otro tema / Descartar (callbacks `li_*`). **Corrección a mano, sin
  IA** (`correccionManual`): responder con «viejo → nuevo» (uno por línea; también «cambiá X por Y», «sacá X») o con el
  texto entero corregido («Editar yo» manda el texto solo para copiarlo) lo aplica tal cual; si ya estaba aprobado,
  sigue programado. Cualquier otro texto o audio en respuesta va a la IA como pedido de corrección;
  `/linkedin …` arma uno con lo que cuenta Marco; desde Claude, herramienta `estudio_post_linkedin` del conector.
  Aprobado, sale a las 9:00 del próximo día hábil libre (cron `linkedin-programados`). Voz: prosa fluida, sin «¿» ni «¡»,
  sin exclamaciones ni fórmulas («no es X, es Y»): `limpiarPost` y `vicios` (si aparecen, pide otra versión). Tablas
  `linkedin_posts` y `linkedin_telegram`. El token de LinkedIn dura 60 días y no se renueva: aviso por Telegram 7 días
  antes. La API exige una `LinkedIn-Version` vigente (`_shared/linkedin-api.ts`, 202611; `{ action: 'probar' }` lo
  prueba sin publicar; la 202412 ya no anda) y el texto va en little text (`aLittleText`: reservados escapados).
- **Cada red con su público (22/12/2026, Marco):** LinkedIn (perfil personal) habla de tecnología, IA, productividad, gobiernos
  locales, MR System y lo humano; el derecho para el público general queda en el Instagram del estudio. Semana de LinkedIn
  (`PILAR_DEL_DIA`, `linkedin-core.ts`): lun IA y trabajo, mar gobiernos locales, mié lo que construyo, jue productividad, vie
  humanidad (corto). Material: `HISTORIAS_SISTEMA` (hechos reales) e `IDEAS_LINKEDIN` (opiniones, sin vivencias; vuelven a los
  150 días). Las anécdotas las cuenta Marco: con el post del viernes le llega una pregunta por Telegram y su respuesta lo
  reescribe. Muestra sin guardar: `linkedin-publish` `{ "action": "muestra", "pilar": "gobiernos" }`. Los posts de LinkedIn ya no
  se copian solos a la página de Facebook.
- **Conexión con Instagram (30/11/2026):** inicio de sesión unificado (Unified Login, Facebook Login for Business), no
  "Instagram Login": Meta ya no lo habilita en apps nuevas. App de Meta "MR Abogado Contenidos" del portfolio comercial
  "Marco Rossi Abogado", en modo desarrollo (alcanza para la cuenta propia). Secretos `META_APP_ID`, `META_APP_SECRET`,
  `INSTAGRAM_CONFIG_ID`; todo va a `graph.facebook.com` con el id de la cuenta en la ruta. El token es de usuario del
  sistema y no vence: `instagram-token-refresh` solo controla que siga sirviendo. Publicación programada: interruptor
  `INSTAGRAM_PROGRAMADOS_ACTIVO`.
- **Auditoría y expediente de cada pieza (04/12/2026, constitución audiovisual en `docs/contenidos/`):** antes de
  fabricar, `reels-fabrica` (`pieza` y `video`) pasa los textos por un auditor independiente (`_shared/auditoria-core.ts`
  reglas y lectura, testeado con vitest; `auditoria-contenidos.ts` busca normas en `normativa_chunks` y llama a
  `MODELO.preciso`, distinto del redactor). Crítico: no se fabrica (422, la propuesta queda en error con el motivo);
  grave: pide otra versión, hasta 3 auditorías; moderado y leve van a las notas. Si la IA del auditor falla, la pieza
  sigue con la nota. `AUDITORIA_CONTENIDOS=no` lo apaga. Todo queda en `contenido_expedientes` (material, frase
  central, normas, textos, rondas). **Motivo de descarte** en un toque: Telegram (`dmp_<motivo>`, `dmz_<motivo>` en
  `telegram-contenido-webhook`) y aviso con opciones en Contenidos (`lib/contenidos/motivo-descarte.ts`); columnas
  `motivo_descarte` en `contenido_propuestas` y `contenidos`. Las propuestas leen los descartes de 30 días, reparten
  formas de arrancar (`GANCHOS`, campo `gancho` y línea «Arranque:» en el material; la pregunta, una por lote) y sacan
  lo que repite un tema reciente (`mismoTema`), salvo en los pedidos a medida.
- **Universos, música y manifiesto (04/12/2026):** `_shared/universos.ts` es la biblia de cada universo (institucional,
  explicativo con personajes fijos Martín, Norma y Laura, escenario 3D): `reglasGuion` va al guionista,
  `continuidadImagen` a cada dibujo, `musicaDe` a la fábrica. `video` acepta `universo`. Música con licencia en
  `banco_medios` tipo `musica` (etiquetas = universos; se sube en el Banco); `_shared/musica-banco.ts` elige la pista
  y la VPS la mezcla bajo la voz (`mezclarMusica`: ducking, -14 LUFS; si falla, sale sin música; `MUSICA_PIEZAS=no` la
  apaga). Cada pieza deja su manifiesto plano por plano (`_shared/manifiesto.ts`) en `contenido_expedientes.manifiesto`.
  **Escenario (fase 3):** mundo 3D low-poly renderizado entero en Blender (`/opt/blender` en la VPS, Workbench, sin IA
  de imagen ni de video). `video` con `universo: 'escenario'` → en segundo plano la IA escribe el mundo y una toma por
  escena (`_shared/escenas3d-core.ts`: listas cerradas, nunca Python; etiquetas solo con cifras que dice la voz) → VPS
  pieza `escenario` (voz por escena → `vps/escenas-3d/construir.py` → armado de `hacerEscenas`). Unos 0,75 s por cuadro.
  Luz plana con contraste medio-alto (exposición 0.15; la de estudio quedaba gris), cuarto cerrado de cuatro paredes
  altas (sin cielo adentro) y siempre un protagonista: si la IA no pone personas, `validarMundo3d` suma una.
  **Render con placa de video en Modal (04/12/2026):** la VPS no tiene GPU (Eevee ahí tarda ~50 s por cuadro), así que
  las tomas se renderizan en paralelo con Eevee en una L4 de Modal (app `escenario-3d`, `vps/escenas-3d/modal_render.py`,
  function `toma`; la VPS la llama con `/opt/modal/bin/python /opt/escenas-3d/render_modal.py`). ~0,73 s por cuadro,
  unos US$ 0,0002 por segundo de placa (plan Starter: US$ 30 gratis por mes). Credenciales en
  `/etc/fabrica-contenidos/modal.env` (drop-in `modal.conf`); `MODAL_ESCENARIO=no` lo apaga. Si Modal falla, sigue con
  Workbench en la VPS. La IA dirige con planos (`camaraDePlano`: general, medio, primer_plano, detalle; `encuadrar` deja
  la cámara adentro y busca otro lado si choca) y pone **gráficos** en 3 a 5 tomas (`validarGrafico`: titular con palabra
  destacada en mostaza, cifra grande con aclaración y fuente; cifras solo las que dice la voz, fuente solo de las normas
  del auditor), que la fábrica dibuja en ASS (`eventosGrafico`).
  **Personajes con esqueleto (05/12/2026):** con Eevee, cada persona del Escenario es un modelo CC0 de Quaternius
  (Ultimate Animated Character Pack, `/opt/escenas-3d/quaternius/uacp`, montado en la imagen de Modal): el abogado es
  `Suit_Male` con traje navy y pelo rubio como Marco (`rubio_marco`, desde 05/12/2026; fijo); el resto, traje, clásico o informal según ropa y pelo.
  `construir.py` arma por personaje una pista NLA de base (Idle, Walk/Walk_Carry al caminar girando hacia donde va,
  Victory al celebrar, Defeat cabizbajo, RecieveHit a quien le gritan) y una de gestos (tabla `G`, girando torso,
  cuello y brazos con influencia animada). Si el modelo falla, o con Workbench, sale el personaje de bloques;
  `MODELOS_3D=no` lo apaga.
  **Historia que se entiende sin sonido (05/12/2026):** el guionista del Escenario cuenta la historia de una persona
  (`UNIVERSOS.escenario.guion`: protagonista con nombre, en presente, el problema, la consulta y el final; reglas tomadas
  de la biblia de estilo de cartoon-3d-short). El director arma de 2 a 3 lugares (`{ partes: [...] }`,
  `validarEscenario3d`: reparte las escenas en orden y el protagonista conserva la ropa); la fábrica renderiza cada lugar
  como un mundo aparte (`mundo.partes`). Cuando dos personas hablan, gritan o se entregan algo, plano de dos
  (`companero`, o `camara.con`). Muebles low-poly de Polyfork (`/opt/escenas-3d/polyfork`, licencia de uso comercial
  sin atribución; tabla `MUEBLES` de construir.py, en Modal) reemplazan a los de bloques con Eevee; tipos nuevos:
  computadora, impresora, archivero, sofa, pizarra, mostrador.
  **Martín fijo y fondos 3D del feed (05/12/2026):** en la serie «Los casos de Martín» el protagonista tiene id `martin` y
  siempre se ve igual (`MARTIN_3D`: camisa celeste, pelo castaño, modelo informal; `esCapituloMartin` avisa al director).
  Banco de 21 fotos fijas 4:5 del Escenario (estudio, espera, oficina, tribunal, biblioteca, calle) con la etiqueta
  `escenario-3d`, hechas con `vps/escenas-3d/fondos/fondos.ts` (cámaras a mano desde la entrada del cuarto: las del
  director quedaban detrás de los muebles con gente sentada) y renderizadas en Modal con `CUADRO_3D=medio`. Las placas y
  carruseles las usan primero (`candidatosFondo` con `preferirEtiqueta`, `FONDOS_FEED` en `reels-fabrica`).
- **Fase 2 del Escenario (05/12/2026):** protocolos P01–P06, matriz de repositorios y plan en
  `docs/contenidos/protocolos-escenario.md`. Las mejoras de `construir.py` son módulos con interruptor (art. 33: cambian
  la estética): `LUZ_3D`, `LUGAR_3D`, `CAMARA_3D`, `ACTUAR_3D`. Marco los aprobó el 05/12/2026 y están prendidos en
  producción con el drop-in `/etc/systemd/system/fabrica-contenidos.service.d/escenario.conf` (`VARIABLES_3D=...`);
  sin esa línea, `construir.py` sale como antes. Todos los personajes llevan zapatos (`calzar`: los pies de piel
  del modelo pasan a un material de calzado) y el abogado es rubio.
  **Video largo en etapas (05/12/2026):** una function tiene 150 s; con correcciones, tres rondas de auditoría con Opus
  no entraban y el pedido moría con 546 sin crear nada. `video` hace una ronda por llamada (`auditarPaso`) y, si hace
  falta otra, deja el borrador creado y sigue con `encadenar` (llamada a sí misma con x-cron-secret, `_auditoria` y
  `_contenido`, que responde 202 y trabaja en segundo plano); el director 3D también va en su propia llamada (`_escenario`).
  **Plata, logo y tomas con gente (05/12/2026, pedido de Marco):** cuando hay montos, el guionista hace la cuenta con un
  ejemplo redondo en palabras («si cobraba un millón por mes, seis años son seis millones…») y el director pone gráficos
  `visual: 'plata'` con `cuenta` (una o dos líneas); la fábrica muestra el total enorme que sube, billetes que caen y la
  caja registradora (`eventosPlata`, sonido `caja` sintetizado). `numerosDichos` lee los números en palabras para
  validar cifras. El auditor acepta ejemplos con montos si la cuenta sigue la norma. Ninguna toma queda solo sobre un
  objeto (`maxObjetos = 0`), la cámara sigue al sujeto si sale de cuadro (`seguir_sujeto`), un plano con un mueble
  pegado a la lente se gira (`cuadro_pegado`) y nadie camina a través de una pared. El estudio jurídico lleva el logo
  (`placa_logo`, `/opt/escenas-3d/marca/mr-logo-azul.png`, también en la imagen de Modal) en la pared del fondo y en
  la fachada del edificio cuyo texto dice «estudio» o «abogado». Rubio es solo el abogado. Siempre activos: `CONTROL_3D` (cámara
  tapada o adentro, objetos flotantes; la fábrica lo devuelve en `control_3d`/`fallas_3d`), lámpara de pie si no hay
  mesa y documento apoyado sobre la mesa. Manifiesto con `planos[].direccion` (`direccionDeToma`). Toda mejora se
  compara antes en el benchmark de Martín (`vps/escenas-3d/benchmark/`, `correr.sh`, resultados en `RESULTADOS.md`).
  **Cuerpos sólidos (05/12/2026, pedido de Marco: Martín atravesaba la heladera):** `_shared/cuerpos3d.ts` (sin Deno,
  testeado en `frontend/src/test/cuerpos3d.test.ts`) da la huella de cada mueble (`HUELLA`), caminos A* que rodean
  muebles y personas (`camino`), proxémica (`DISTANCIA_GESTO`: hablar a 0,75–2 m, dar la mano o entregar al alcance del
  brazo) y lo que nombra la voz (`objetosDeLaVoz`: heladera, cocina, lavarropas, televisor, cama, sillón, notebook; no
  «autos» ni «caja», que en derecho son otra cosa). `validarMundo3d` agrega ese objeto cerca del protagonista
  (`lugarParaObjeto`), saca a la gente de adentro de los muebles (`acomodarPersonas`), le pone `ruta` y `dura` a paso de
  persona a cada `mover`, e inserta una caminata antes de un gesto si están lejos (`acercarParaGestos`, con `mira`). En
  `construir.py`, `mover` sigue la `ruta` girando en cada tramo y al llegar mira a quien vino a ver; quien escucha se gira
  hacia quien le habla. «sala» es la casa del protagonista. Prueba: `benchmark/heladera.mts`.
  **Lo que dice la historia se ve (05/12/2026, pedido de Marco: «compró una heladera, entra con la caja, la saca y ve
  que está rota… lo que fuere debe estar representado»):** antes del director, `desglosarHistoria` (`reels-fabrica`,
  `MODELO.liviano`) lista por escena los objetos y las acciones físicas que tienen que verse (`_shared/desglose3d.ts`:
  entrar, llevar, abrir, desembalar, romper, caer, chocar…; testeado en `desglose3d.test.ts`). El director lo recibe como
  obligatorio y `validarMundo3d` agrega lo que falte (`completarConDesglose`, `faltantes`). Lo que no tiene modelo se
  fabrica con piezas (`tipo: 'libre'`, hasta 16 cajas, cilindros y esferas en números, nunca código). Lo embalado va en
  una caja a su medida (`caja` con `contiene` y `medidas`; en Blender `caja_grande`, de cartón, que se desarma al
  desembalar y no usa el modelo de Polyfork): quien la empuja camina sin esquivarla y la caja va delante por su camino
  (`EMPUJA`). Quien actúa sobre un objeto sale en plano de dos con él (`companero`). Un corte que queda tapado de punta a
  punta se descarta (`descartado` en `control_3d`). Prueba: `benchmark/historia.mts` (fixture
  `frontend/src/test/fixtures/historia-heladera.ts`).
  **Cada cosa en su lugar (06/12/2026, capítulo de la heladera, tests en `desglose3d.test.ts`):** toda caja con
  `contiene` va a la medida de lo que tiene (`medirCajas`); lugares y público no son personas (`NO_SON_PERSONAS`); el
  desglose no agrega carteles; el abogado no está en la casa (`sala`) y heladera, cocina, lavarropas, televisor y cama
  solo van en `sala` u `oficina` (`DOMESTICOS`). La cámara va a quien actúa en la toma, no a alguien quieto; cada
  corte encuadra a las personas donde están en ese momento (`posicionEn`), y una caminata termina dentro de su toma.
  Monitor, escritorio, pizarra y televisor cuentan como lo que tapa la cámara. Etiquetas: solo con una palabra que dice
  la voz en esa escena (`etiquetaDicha`), ninguna con gráfico, una por toma, nunca seguidas y hasta tres por video
  (`racionarEtiquetas`). Martín lleva su camisa también en los modelos informales y los papeles en la mano, al costado.
  Quien camina se ve de frente: la cámara va adelante y al costado del destino (`camaraDeCaminata`; si empuja una
  caja, de costado y lejos de la caja). Con un mostrador o escritorio entre dos, la cámara mira por encima del mueble
  desde el lado del protagonista (`porEncimaDelMueble`); en un plano con un objeto, del lado de la persona (`delLadoDe`).
  Si el director llama `protagonista` a Martín, `protagonistaEsMartin` le pone el id `martin` (y su camisa celeste).
  En Blender, `sin_parpadeo` reemplaza los cuadros oscuros sueltos de Eevee por el bueno que sigue, y la heladera o el
  lavarropas rotos no echan humo (temblor, rajadura y charco).
  **Control de caras (06/12/2026, v8–v11):** al final de cada toma, `controlDeCara` revisa cada plano: si la persona
  enfocada da la espalda a la cámara (más de 110° de su mirada, `rotaciones`) o algo alto o alguien queda en el medio
  (`tapadoEntre`), la cámara gira alrededor de ella hasta verle la cara. Hacia dónde mira cada uno lo sigue el sistema:
  al terminar de caminar, hacia donde iba o a quien vino a ver; al mirar o señalar un objeto, hacia el objeto (donde
  quedó si se movió: `movidos`, que también corre su obstáculo). Se saca el `girar` de quien en la toma mira o le hablan.
  Cada caminata siguiente de una toma tiene su corte (`camaraDeCaminata`, de costado y en paralelo si pasa de 6 m) y el
  gesto al llegar, otro. Lo embalado no se abre ni se rompe antes de desembalar; quien se acerca a hablar queda a la
  distancia del gesto aunque haya un mueble; las acciones se procesan en orden de tiempo; la gente sin id (los que
  esperan en el banco) cuenta para no pegarles la cámara.
  **Momentos y velo (06/12/2026, capítulo del alquiler; Marco: «se oscurece a veces, no hace referencia al WhatsApp, el
  papel siempre aparece parado gigante, marcar momentos»):** el velo oscuro de Eevee en cuartos grandes era la memoria
  de sombras llena; `construir.py` usa `shadow_resolution_scale` 0,5 (`SOMBRA_3D`) y, si el velo sigue, `bajar_sombras`.
  Lo que nombra la voz se ve cuando se dice (`_shared/momentos3d.ts`, testeado en `momentos3d.test.ts`): un WhatsApp,
  mensaje o celular pone el gesto `celular` (el teléfono va pegado al puño, `Fist.L`, `celulares_a_la_mano`), la cámara
  se acerca y la fábrica muestra la notificación «WhatsApp · Inmobiliaria» con lo que dice la voz (`grafico.mensaje`,
  `eventosMensaje`); un papel, contrato o documentación sobre una mesa tiene un plano detalle, del lado sin gente
  (`ladoLibre`) y nunca mientras alguien entrega o firma. Los papeles van apoyados en la mesa a tamaño A4
  (`papelesALaMesa`; el que se lleva, también a tamaño real). Una caminata antes de un gesto con otro termina a la
  distancia del gesto, y el gesto al llegar se filma en plano de dos (los dos en el cuadro vertical). Prueba:
  `benchmark/alquiler.mts` con `alquiler-mundo.json`.
- **Guion aprobado antes de producir (06/12/2026, pedido de Marco: aprobar el guion, o al menos su objetivo, antes de
  gastar en la producción):** `reels-fabrica` `video` escribe y audita el guion y para ahí (`esperarOk`): borrador con
  `reel_estado = 'guion'` y fila en `video_guiones` (versión, guion, auditoría, pedido y material, correcciones). Llega por
  el bot de contenidos (aviso GUION: objetivo, frase central, escenas numeradas y segundos) con Aprobar y producir
  (`vg_ok`), Corregir (`vg_cor`: texto o audio, la IA lo reescribe con el guion actual y vuelve a auditar), Editar yo
  (`vg_yo`: el texto para copiar; «viejo → nuevo» o el texto entero se aplican sin IA, `_shared/guion-video.ts`, testeado
  en `guion-video.test.ts`) y Descartar (`vg_no`); bot en `_shared/guiones-video-bot.ts`. En Contenidos › Para revisar,
  «Guiones para aprobar» (`components/contenidos/guiones-video.tsx`). Actions `guion_aprobar` (produce con `_guion`, sin
  reescribir ni auditar), `guion_corregir` (si falla, sigue esperando la versión anterior: `fallaCorreccion`) y
  `guion_descartar` (archiva el borrador y la propuesta). Los capítulos que vienen de propuestas también paran acá.
  Hasta el OK se gasta solo el texto (unos US$ 0,10). `GUION_CON_OK=no` lo apaga. Es temporal, «hasta que el sistema
  vaya aprendiendo más derecho»: el guionista recibe las correcciones de Marco de 90 días como criterio del estudio
  (`criterioGuiones` → `criterioDeCorrecciones`).
  **Storyboard antes de producir (06/12/2026, pedido de Marco con su hoja «Storyboard_Martin.pdf»):** en el Escenario,
  después del director y antes de la voz y el render, `videoEscenario` para en `pedirStoryboard` (fila en
  `video_storyboards`, `reel_estado = 'storyboard'`): `_shared/storyboard-core.ts` (testeado en `storyboard-core.test.ts`)
  arma por plano Escena, Plano, Duración (estimada a 2,5 palabras por segundo, sin gastar voz), Acción (tipo de plano,
  movimiento, historia y acciones), Diálogo y Audio, y la VPS hace la pieza `storyboard` (`hacerStoryboard`:
  `construir.py` con `CUADRO_3D=planos` saca un cuadro por plano con Eevee a media resolución, `PORCENTAJE_3D`, e
  imprime `PLANOS_3D` con los planos reales; plantilla `vps/plantillas-video/storyboard`, 6 cuadros por página A4).
  Unos 4 a 6 minutos y sin costo. `avisoStoryboard` arma el PDF y lo manda por el bot de contenidos con las páginas y
  Aprobar y producir (`sb_ok`), Corregir (`sb_cor`, texto o audio: el director rehace el mundo con el pedido y el mundo
  anterior) y Descartar (`sb_no`); bot en `_shared/storyboard-bot.ts`. Aprobado, se produce ese mismo mundo sin volver a
  escribirlo (`storyboard_aprobar`). `STORYBOARD_CON_OK=no` lo saltea.
  **Volver a producir (08/12/2026):** cada capítulo 3D guarda guion, material, serie, autor y mundo en
  `contenido_expedientes.produccion` al mandarlo a la fábrica; `reels-fabrica` action `reproducir` `{ contenido_id }`
  (sistema o `caja_admin`) lo vuelve a fabricar tal cual, sin IA de texto ni storyboard, y conserva estado y fecha
  (pisa `video.mp4` y `portada.jpg`). Sirve cuando cambia la fábrica y un capítulo hecho tiene que salir con lo nuevo.
  Lo hecho antes de esa fecha no tiene el mundo: el capítulo de la heladera (#DE6F) se pasó a celeste recoloreando
  el video (`video-celeste.mp4`, `portada-celeste.jpg`).
  **Voz y tomas reutilizadas (08/12/2026):** la fábrica de contenidos guarda en el disco de la VPS
  (`/var/lib/fabrica-contenidos/reuso`, `vps/fabrica-contenidos/reuso.mjs`, testeado en `reuso-fabrica.test.ts`) la voz de
  cada escena (huella de voz, modelo, ajustes y texto) y las tomas de Modal de cada lugar (huella del mundo sin gráficos
  ni historia, de `construir.py` y de `VARIABLES_3D`). Lo mismo pedido otra vez se copia sin pagar ElevenLabs ni placa:
  `reproducir`, cambiar un gráfico o corregir una frase (se vuelve a leer solo esa escena; el lugar se renderiza de
  nuevo si cambió su duración). Vence a los 60 días sin uso (`DIAS_REUSO`); `REUSO=no` lo apaga y `REUSO_VERSION`
  fuerza renders nuevos (por ejemplo, si cambian los modelos de la imagen de Modal).
- **Universo stickman «¿Es legal si…?» (08/12/2026, pedido de Marco con su ejemplo del súper):** muñequitos de palito
  dibujados con canvas en la VPS (`vps/fabrica-contenidos/stickman`, `@napi-rs/canvas`; sin IA de imagen ni placa), que
  conviven con el Escenario 3D y conservan sus colores amarillos (Marco: «no cambies los colores»). `video` con
  `universo: 'stickman'` (Crear › «¿Es legal?»): guion con OK de seis pasos (pregunta, caso, dudas, «Depende…»,
  «consultá a un abogado», estudio) → director `STICKMAN_SYSTEM` + `leerStickman` (`_shared/stickman-core.ts`, listas
  cerradas, cifras solo si la voz las dice; test compara con las listas del dibujante) → pieza `stickman` en la VPS
  (`hacerStickman`: voz por escena, una toma por escena con su duración, armado de `hacerEscenas` con
  `subtitulos: 'no'` y portada de un cuadro limpio). Elenco de 16 sin barbas; Martín fuera hasta que Marco decida su
  universo. Detalle y pendientes en `docs/contenidos/stickman.md`.
- **Universo «Archivo», collage de época (08/12/2026, pedido de Marco con su zip):** orígenes de institutos,
  etimologías, días de derechos y códigos, con una pregunta a quien mira al final. `video` con `universo: 'archivo'`
  (Crear › «Archivo»): guion con OK (rigor: lo discutido va como «se suele decir») → director `ARCHIVO_SYSTEM` +
  `leerArchivo` (`_shared/archivo-core.ts`) → recortes con IA (estilo `recorte` de `ia-imagenes.ts`, con medida por
  forma) → pieza `archivo` en la VPS (`hacerArchivo`: `archivo/motor.mjs` arma el HTML con GSAP sobre el núcleo del zip,
  `archivo/render.mjs` lo graba con Chrome, un clip por escena, armado de `hacerEscenas` con `subtitulos: 'no'`).
  Conserva sus colores (kraft, sepia, rojo). Diagnóstico: action `archivo_tablero`. Detalle en `docs/contenidos/archivo.md`.
- **Aprobaciones más firmes (06/12/2026, Marco: «venimos produciendo mal o guionando mal»):** cada capítulo de Martín
  se propone en seis pasos numerados (`PASOS_CAPITULO`, `pasosDeCapitulo` en `propuestas-core.ts`: qué pasa, qué lo
  complica, la duda, va al estudio, la regla con su matiz, cierre «Si te pasa algo parecido a Martín…») y el guionista
  los sigue en orden (`universos.ts`). Si la propuesta trae los pasos, aprobarla ya aprueba el guion: `video` con
  `_ok_propuesta` no para en `esperarOk` (un solo OK por capítulo; las de prosa siguen con dos). Antes de avisar el
  lote, `revisar_propuestas` (encadenado, `revisarCitas` en `auditoria-contenidos.ts`, `MODELO.equilibrado`) mira las
  citas de normas contra `normativa_chunks` y deja `contenido_propuestas.aviso_juridico` («Cita a revisar» en Telegram y
  en la tarjeta). Un tema por lote (campo `tema`, `mismoTemaCorto`), sin relleno (`esRelleno`) y nada de temas
  abstractos (van a LinkedIn). El aprendizaje no cuenta lo archivado sin motivo (pruebas del desarrollo).
  **Fondos (06/12/2026):** se sacó el banco de Pixabay (`banco_medios` `pixabay:%` con `deleted_at`; Marco va a subir
  fotos propias) y la búsqueda en vivo quedó apagada (`STOCK_PIXABAY=si` la vuelve a prender). Historias, placas y
  carruseles usan las fotos del Escenario (`preferirEtiqueta` `escenario-3d`). Lo creado vuelve al banco: cada capítulo
  manda `cuadros_banco` (3 subidas firmadas) y la VPS sube cuadros limpios de las tomas (paso 3b de `hacerEscenario`);
  `avisoPiezas` los guarda en `banco_medios` con las etiquetas `escenario-3d`, `capitulo`.
- **Efectos en los reels que graba Marco (06/12/2026, pedido de Marco: «ediciones así de impacto»):** al elegir los
  momentos, la IA marca `efectos` por clip (`REELS_SYSTEM`, validados en `leerEfectos` de `reels-core.ts`: la palabra
  tiene que estar dicha en ese momento): de 2 a 4 palabras grandes con una chica arriba (estilos `liquido` gris que se
  llena del azul del logo, `azul` (lo normal), `cielo` celeste, `papel`, `navy` con halo claro; la primera, en el gancho, detrás de Marco), hasta
  5 etiquetas con ícono (píldora navy con borde celeste; íconos en `ICONOS_ETIQUETA`) y hasta 4 **recursos** (07/12/2026,
  Marco: «si nombro WhatsApp, que salgan cosas de WhatsApp»; `leerRecursos`, solo si Marco nombra eso en ese momento:
  `whatsapp` chat con «escribiendo…» y mensajes, `documento` hoja con sello, `lista` que se arma cuando enumera, `camara`
  visor con REC; `vps/fabrica-reels/recursos.mjs`, SVG con Montserrat registrada en fontconfig). **Colores: los azules
  del logo (#01101E, degradé `#3F7FCB`→`#0A1F3D`), navy y celeste `#66ACCC`; nada dorado, mostaza ni naranja** (Marco,
  07/12/2026: el dorado se veía naranja; `mostaza` y `dorado` viejos salen `azul`). **Sonidos** (`sonidos.mjs`,
  `DIR_SONIDOS` = `/opt/fabrica-reels/sonidos`): cada efecto suena (golpe, soplido, pop, WhatsApp, cámara, papel, sello,
  caja registradora con la etiqueta de plata), mezclados bajo la voz; si falta un .wav se sintetiza, y uno con licencia
  con el mismo nombre lo reemplaza. `SONIDOS_REELS=no` los apaga. **Ritmo** (`ritmo.mjs`, 07/12/2026, Marco: «mucho más impacto, la
  mejor calidad»): saca los silencios entre frases (`apretar`, corre todos los tiempos), cambia de plano en cada corte
  con zoompan (1,00 a 1,20, tope 1,30, la cara a 0,3 de la altura; nada de zoom con la palabra de atrás), golpe de zoom
  con sacudida y destello en las palabras grandes, subtítulos palabra por palabra en mayúsculas con la palabra activa en
  caja azul (`palabras_tiempo`: Whisper con `timestamp_granularities` word; medidas reales de Montserrat en `AVANCE`),
  barra de progreso celeste. **Color (07/12/2026, Marco: «no me saques el color, si de última aclarame los ojos»):**
  el video del iPhone viene en HDR (HLG) y se pasa a SDR con hable a 160 nits, calibrado contra cómo lo muestra el iPhone (`A_SDR` en `server.mjs`; `probar` devuelve `hdr` y
  endereza la rotación); no se toca contraste, saturación ni balance, solo una luz suave en la cara (`luzCara`,
  `LUZ_CARA=no` la apaga). Las palabras grandes entran de cinco maneras (`ENTRADAS` en `efectos.mjs`: golpe,
  desenfoque, letras, caida, barrido; la IA puede pedir una con `entrada`, si no se alternan). `RITMO_REELS=no` lo apaga, `SIN_SILENCIOS=no` deja los silencios. Un reel de 55 s
  tarda ~3,5 min en la VPS. La fábrica los arma con ffmpeg
  (`vps/fabrica-reels/efectos.mjs`: máscaras ASS, `gradients`, `alphamerge`), saca los subtítulos mientras está la
  palabra y el título si hay una palabra en los primeros 4 s, y con efectos sube un poco el color y limpia la voz
  (-14 LUFS). Palabra detrás: recorte de la figura con RobustVideoMatting por CPU (`recorte.py`, en
  `/opt/recorte/venv` con `rvm_mobilenetv3_fp32.onnx`, instalado el 06/12/2026 con el OK de Marco; unos 13 s más por
  clip); si falta o falla, la palabra va adelante. `EFECTOS_REELS=no` apaga todo, `RECORTE=no` el recorte.
  Prueba a mano en la VPS: `FABRICA_SIN_HTTP=1 node prueba-efectos.mjs <video> <carpeta>`. Cómo grabar para cada
  efecto: `docs/contenidos/guia-grabacion.md`.
  **Armado por tomas (06/12/2026, pedido de Marco: «que diga aprox el tiempo y me indique así al que me grabe le
  doy exactamente todo»):** cada guion para grabar llega como hoja de rodaje (`hojaDeRodaje` en `_shared/grabaciones.ts`:
  gancho, hasta 4 de explicación, cierre y hasta 3 de apoyo sin hablar, con segundos a 2,5 palabras por segundo, «Para
  quien graba» y «Cómo mandarlo»). Marco responde al guion con cada toma: `telegram-contenido-webhook` (`recibirToma`)
  reserva el número (tabla `grabacion_tomas`, unique guion + número; el número escrito en el texto reemplaza esa toma),
  la guarda en `contenidos-media/<autor>/` y contesta «Recibí la toma N · x/y». Con todas arma solo; si faltan solo las
  de apoyo, botón «Armar el reel» (`gt_armar`). `reels-fabrica` action `armar_tomas` (sistema; reserva con
  `armado_at`) → fábrica de reels `POST /unir` (recorta silencios con silencedetect, `dondeSeHabla`, normaliza a
  1080x1920 y concatena) → aviso `tipo: 'unido'` (`avisoUnido`) → `iniciar` con `tomas` (un solo reel del video
  entero, mínimo 15 s, y las tomas de apoyo de Marco donde la IA marcó inserciones o repartidas: `ubicarApoyos` en
  `reels-core.ts`). Un video de más de 40 s sin número y sin tomas previas sigue siendo el crudo de siempre.
- **Voz de Marco en los videos (04/12/2026):** historias y reels con voz, videos por escenas y escenario los lee Marco con
  su voz clonada en ElevenLabs (clonación profesional, `voice_id` `31bUNhoYde00h3b5NWzB`, modelo `eleven_v4`, plan
  Creator). `reels-fabrica` manda `voz_de` (`vozVideos()`, secreto `VOZ_VIDEOS=daniela` vuelve a Piper) y la VPS llama a
  ElevenLabs (`locucionMarco`; clave en `/etc/fabrica-contenidos/elevenlabs.env`, drop-in de systemd). Si ElevenLabs
  falla dos veces, la pieza da error: nunca mezcla voces. El costo va a `llm_costos` con uso `voz-elevenlabs`.
  **Tonada (06/12/2026):** Marco es bien tucumano y la voz salía neutra. Ajustes elegidos por él (prueba 17; `EL_AJUSTES` en
  la fábrica: estabilidad 0,35, parecido 1, estilo 0,2; variables `ELEVENLABS_ESTABILIDAD|PARECIDO|ESTILO`) más la
  indicación «[acento tucumano, del norte argentino, relajado]» al inicio del texto (`ELEVENLABS_INDICACION`, solo
  modelos v3/v4; no se lee en voz alta). «Cantadito» la llevaba a lo cordobés. La voz se reentrenó el 06/12/2026 con
  ~20 min de sus audios de WhatsApp (sin los bloques leídos, respaldados en la VPS en `/root/voz-marco-respaldo`);
  cambiar las muestras deja la voz inutilizable hasta que Marco la verifica en la web y termina el entrenamiento.
  Todavía falta la erre y la te erre arrastradas. Los guiones se escriben como habla él (`TONADA_LOCUCION` en `historias-core.ts`).
  Pruebas en `docs/redes/pruebas-acento/`. Lo que más sumaría: entrenar la voz con audios informales suyos.
- **Formato único de avisos (05/12/2026, pedido de Marco: «quiero que sea uniforme»):** todo aviso de Contenidos
  (Telegram y push) sale de `_shared/aviso-core.ts` (puro, testeado en `aviso-core.test.ts`) y `_shared/avisos.ts`
  (`avisar`, `teclado`, `costoPieza`, `pushMarco`). Primera línea `TIPO · Formato · #A1B2` (PROPUESTA, PIEZA LISTA,
  PUBLICADA, LINKEDIN, GUÍA, NOTA WEB, GUION, ANUNCIO, AVISO, ERROR), después «título», el estado en una línea, el
  detalle y `Costo: US$ x,xx` si la pieza tiene costo. Botones: acción principal, mover, sacar y al final «Ver en
  Contenidos» (`/contenidos?tab=revisar&pieza=<id>`, que abre o resalta la pieza). Respuesta a un botón: una línea,
  `Hecho · #A1B2 · …` (`textoHecho`/`textoNoSePudo`). Sin emojis (`sinEmojis` en `tgSend`). Push solo para lo que espera
  el OK de Marco y para los errores (`llevaPush`); las `alertas` de piezas van con `payload.push: false` y
  `payload.url` (`dispatch-alert-notification` los respeta). El código `#A1B2` (primeras 4 letras del id) se ve en las
  tarjetas (`CodigoPieza`); el gasto de IA del mes está arriba de Para revisar (`GastoDelMes`). Guía para Marco:
  `docs/contenidos/como-funciona.md`. Un aviso nuevo de Contenidos usa `avisar()`, nunca `sendMessage` suelto; los módulos
  que testea vitest reciben `avisar` por parámetro (ej. `avisoGrilla(…, { avisar })`).
- **Control estético antes de publicar (07/12/2026, Marco: «encargate de que sí o sí quede estético lo que viene»):**
  `publicarContenido` (botón y cron) pasa cada pieza por `_shared/estetica.ts` (`estetica-core.ts`, testeado en
  `estetica-core.test.ts`): un reel del feed sin portada JPG del estudio, un texto con «20 min» o «consulta gratis», o
  algo grave que ve la IA en la imagen de la grilla (`MODELO.liviano`: dorado, amarillo, mostaza o naranja en textos o
  gráficos, sin logo, texto cortado, un cuadro sin diseño, imagen rota) no se publica: el motivo queda en
  `instagram_error` y le llega a Marco. A las 18:00 AR `instagram-programados` revisa lo de mañana y avisa antes
  (`avisoEsteticaManana`). `ESTETICA_CONTROL=no` lo apaga, `ESTETICA_IA=no` deja solo las reglas. Las fábricas ya no
  dejan un cuadro suelto como portada (reintentan con la tipográfica) y todo lo dorado o mostaza de portadas, gráficos
  del Escenario, placa crema y cierre del logo pasó al celeste `#66ACCC` (el cierre hay que re-renderizarlo en la VPS).
  Afinado de cara en los reels de Marco: `vps/fabrica-reels/cara.mjs` + `afinar.py` (YuNet de OpenCV, 12 %,
  `AFINAR_CARA`), necesita `opencv-python-headless` en `/opt/recorte/venv` y `modelos/yunet.onnx`.
- **Días vacíos en la tanda del sábado (22/12/2026):** la IA proponía las piezas justas y el filtro de temas repetidos
  sacaba alguna sin pedir otra: el 19/12 no se guardó ninguna del feed y nadie se enteró. `proponerConPlan` pide una segunda
  vuelta solo por lo que falta (`faltanteDelPlan`, `bloqueReemplazos`) y, si igual queda un hueco, avisa por Telegram. El número
  de capítulo de Martín sale del orden de los días (`numeroDeCapitulo`): antes una temporada entera decía «CAP. 8».
- **Respaldo para los días de Marco (22/12/2026):** su cara rinde 3,35 veces la mediana, así que `mundosDeLaSemana` le
  reserva dos días por semana, que quedaban vacíos si no mandaba el video. Ahora esos días se proponen como reel de respaldo
  (`planLote` con `respaldoMarco`) y, al programar un video suyo, `reservarLugarDeMarco` le da el primer día sin capítulo ni
  carrusel y corre el respaldo al primer día libre. El pedido del video sale igual (no cuenta el respaldo).

- **Facebook diario (24/12/2026, Marco: «quiero todos los días»):** además de lo que se copia de Instagram, la página
  «Marco Rossi Abogado» tiene una publicación propia por día a las 13:30 (categoría `facebook`, tabla `facebook_posts`).
  Plan, reglas y controles en `_shared/facebook-core.ts` (puro, con tests); IA, auditor legal, placa azul, Telegram y
  publicación en `_shared/facebook-diario.ts`. El cron `facebook-semana` (sábado 12:00 a 13:50 AR, una por corrida)
  llama a `reels-fabrica` `{ "action": "facebook_semana" }`; `{ "muestra": "AAAA-MM-DD" }` escribe y audita sin guardar.
  Sin el OK de Marco no sale (botones `fb_ok`, `fb_otra`, `fb_no`, `fb_sem`, o la revisión del sábado en la app). Lo que el
  auditor no aprueba queda archivado y no se le manda. Publica `instagram-programados` por `contenido_redes`. Nada de
  pedir «me gusta» o etiquetas: los textos invitan a pasárselo a quien le sirva. En Navidad y Año Nuevo, tema amable.
