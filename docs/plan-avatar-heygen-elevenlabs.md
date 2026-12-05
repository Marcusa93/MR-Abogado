# Plan: reels con el avatar de Marco (HeyGen + ElevenLabs)

Decidido por Marco el 30/11/2026: **se va a hacer**. Solo se clona a Marco (por ahora, nadie más del estudio).
Nada de esto está construido todavía.

**Estado (04/12/2026):** voz clonada lista en ElevenLabs (plan Creator, 131.000 créditos/mes), clonación
profesional «MR System», `voice_id` `31bUNhoYde00h3b5NWzB`, entrenada para `eleven_v4` (multilingual v2 y flash
en cola). Secreto `ELEVENLABS_API_KEY` cargado en Supabase (clave restringida: texto a voz, voces, modelos, usuario). Investigación hecha el 30/11/2026; los precios cambian seguido.

## Por qué HeyGen + ElevenLabs

- **HeyGen** pone la cara: tiene API documentada (v3) para el doble digital, el consentimiento, generar video
  a partir de un audio propio y avisar por webhook cuando termina. Ranking de realismo (AvatarTester, jul. 2026):
  HeyGen 92, Synthesia 90, Captions 86, Colossyan 85, Argil 84, D-ID 83.
- **ElevenLabs** pone la voz: Marco la clona ahí (clonación profesional).
- Descartados para esto: Higgsfield (sin API pública de avatares, sirve para planos de apoyo),
  Claude (no genera video de personas; Claude Motion hace animaciones de texto y gráficos),
  Tavus (pensado para conversación en vivo). Synthesia es la alternativa seria si HeyGen falla.

## ¿Hace falta Enterprise en HeyGen? No.

Fuente: ayuda oficial "HeyGen API Pricing & Credits Explained" (actualizada el 9/11/2026,
https://help.heygen.com/en/articles/10060327-heygen-api-pricing-explained):

- Cualquier cuenta, incluso la gratuita, compra créditos de API por el monto que quiera, sin suscripción.
- Video con doble digital, precio de autoservicio por minuto (se cobra por segundo):
  Avatar III US$ 0,60 · Avatar IV US$ 4,83 · Avatar V US$ 7,20 (el mejor).
- Crear un doble digital: US$ 2,13 por llamada. Los créditos vencen a los 12 meses.
- Enterprise solo agrega: subir un video de consentimiento ya grabado o saltearlo, 20 videos en paralelo
  (en vez de 10) y burst, límites a medida, marcas de agua propias.
- Una versión vieja de esa ayuda decía que crear el doble por API era solo Enterprise; la actual no.
  Si volviera a aparecer la restricción, el avatar se crea desde la web de HeyGen y se usa igual por API.
- Sin confirmar: que un avatar creado en la web de HeyGen aparezca en la API (la doc dice que la API lista
  los avatares propios de la cuenta). Se confirma con la primera prueba (alcanza con US$ 10 de créditos).

## El circuito de cada reel

1. **Guion**: `guion-reel-generar` / `_shared/guion-reel-core.ts` (ya existe). Hoy arma escenas para que alguien
   grabe y menciona a "Samira" como editora (ya no trabaja): hay que agregarle el **texto exacto para decir**
   (40 a 60 s, unas 120 palabras) y sacar la mención.
2. **Primera aprobación**: el guion llega a Marco por Telegram (Aprobar / Corregir / Descartar), antes de gastar en video.
3. **Voz (ElevenLabs)**: TTS con el `voice_id` de Marco (modelos `eleven_multilingual_v2` o `eleven_v3`, a probar).
   El mp3 va al bucket `contenidos-media`. Registrar el costo con `registrarCosto` (`_shared/openrouter.ts`).
4. **Cara (HeyGen)**: `POST /v3/videos` con el avatar de Marco y `audio_url` (es excluyente con `script`; HeyGen usa
   el audio tal cual y mueve los labios). `callback_url` o webhook (`POST /v3/webhooks/endpoints`,
   eventos `avatar_video.success` / `avatar_video.fail`). Pedirlo **sin subtítulos**.
5. **Terminación**: el mp4 de HeyGen (sus links vencen: bajarlo a Storage) pasa por la fábrica de reels de la VPS
   (`vps/fabrica-reels`): vertical 1080×1920, subtítulos Montserrat blanco con borde navy, título los primeros
   4 s y cierre "Consulta gratis · 20 min / marcorossi.com.ar". Mismo estilo que los demás reels.
6. **Segunda aprobación y publicación**: el video llega a Telegram; se publica o programa con lo que ya existe
   (`instagram-publish`, `instagram-programados`).

Piezas nuevas: function de voz y video, function del webhook de HeyGen (`verify_jwt = false` en
`supabase/config.toml`, verificar la firma), texto para decir en el guionista, botones de Telegram, botón
"Video con mi avatar" en Contenidos.

## Lo que hace Marco una sola vez

- **ElevenLabs**: plan Creator (US$ 22/mes, 121.000 créditos ≈ más de 100 reels). La clonación profesional pide
  al menos 30 minutos de su voz sola (ideal 2 a 3 horas): clases, charlas o vivos. **No** entrevistas con
  clientes (se cuela la voz del cliente). La instantánea (1 a 2 min, plan Starter US$ 6) sale menos fiel.
- **HeyGen**: video de 15 a 600 s (ideal unos 2 minutos) hablando natural, mirando a cámara, 1080p, mp4,
  ambiente silencioso, sin música, una sola persona. Grabarlo **vertical**, con el fondo y la ropa que quiere en
  los reels. Después HeyGen manda un link (vale 24 h) para grabar el consentimiento por webcam. Entrena en minutos.
- **Claves**: `ELEVENLABS_API_KEY` y `HEYGEN_API_KEY` las carga Marco (`supabase secrets set`); Claude no ingresa
  claves. El `voice_id` y el id del avatar sí se los puede pasar a Claude.

## Costo estimado (8 reels por mes)

ElevenLabs US$ 22 fijos + HeyGen US$ 4 a 43 (US$ 0,45 a 5,40 por reel de 45 s según el motor) + US$ 2,13 una vez
por el avatar. **Total: US$ 26 a 65 por mes.**

## Dudas abiertas

- Formato 9:16: la doc de HeyGen no lo menciona; `aspect_ratio: "auto"` respeta la grabación (por eso grabar vertical).
  Si sale horizontal, la fábrica recorta.
- Acento rioplatense: ningún proveedor lo garantiza; la clonación profesional aprende del audio de Marco. Probar.
- Etiqueta "Hecho con IA" de Instagram: no verificado si la API la permite; si no, se marca a mano.

## Fuentes

- HeyGen precios oficiales: https://help.heygen.com/en/articles/10060327-heygen-api-pricing-explained
- HeyGen video con avatar: https://developers.heygen.com/generate-avatar-video
- HeyGen audio propio: https://developers.heygen.com/audio-to-video
- HeyGen avatar desde video: https://developers.heygen.com/docs/avatar-from-video
- HeyGen consentimiento: https://developers.heygen.com/docs/avatar-consent
- HeyGen límites: https://developers.heygen.com/docs/usage-limits
- ElevenLabs clonación profesional: https://elevenlabs.io/docs/es/eleven-creative/voices/voice-cloning/professional-voice-cloning
- Ranking de avatares: https://www.avatartester.xyz/
