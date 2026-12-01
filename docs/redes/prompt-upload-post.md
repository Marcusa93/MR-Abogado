# YouTube Shorts por Upload-Post (plan gratis), desde cero

Por qué Upload-Post: su app de YouTube ya está auditada, así que los videos salen públicos. Una app propia sin auditar
los deja bloqueados como privados. Plan gratis (01/12/2026): 10 subidas por mes, 2 perfiles, YouTube incluido, acceso a
la API y sin tarjeta. El sistema respeta el tope con `UPLOAD_POST_MAX_MES` (10, ya cargado). Código:
`_shared/redes-uploadpost.ts`.

**Estado (01/12/2026):** conectado. YouTube quedó en el perfil `default` que Upload-Post trae de fábrica (el agente
creó «marcorossi», que quedó vacío), así que `UPLOAD_POST_USER=default`. Canal «Marco Rossi», el nuevo del estudio.
Para ver perfiles y redes sin abrir el panel: `instagram-token-refresh` con `{ "verificar_upload_post": true }` devuelve
`perfiles` y pistas de la clave (largo, forma de JWT, si quedó pegada más de una vez), nunca la clave.

## Pasos

1. **Marco: crear el canal de YouTube** (primero, porque Upload-Post se conecta a un canal que ya exista). Desde la
   computadora, unos 10 minutos. Pasos de Google: https://support.google.com/youtube/answer/1646861?hl=es-419
   - Bajar el logo: https://app.marcorossi.com.ar/logo/icon-512.png (cuadrado, fondo blanco; YouTube lo recorta en
     círculo y el monograma entra entero).
   - Entrar a www.youtube.com con la cuenta de Google del estudio («Acceder», arriba a la derecha).
   - Abrir la lista de canales: www.youtube.com/channel_switcher (o foto de perfil › Configuración › Cuenta ›
     «Agregar o administrar tus canales»).
   - «Crear un canal nuevo» (o «Crear un canal»). Así queda como canal de marca: después se le pueden sumar
     administradores sin compartir la contraseña.
   - Foto: el logo. Nombre: «Marco Rossi Abogado». Identificador: `marcorossi.estudio` (si no está libre,
     `marcorossiabogado`). Aceptar las condiciones si las muestra › «Crear canal». Si pide un código, llega al teléfono o
     al correo de la cuenta.
   - Completar (puede esperar), en studio.youtube.com con el canal nuevo elegido:
     - Personalización › Información básica: descripción y vínculos («Agregar vínculo»): «Sitio web»
       https://marcorossi.com.ar e «Instagram» https://www.instagram.com/marcorossi.estudio › «Publicar».
     - Configuración › Canal › Información básica: país Argentina. Configuración avanzada: «No, el canal no está
       dirigido a niños» › Guardar.
   - Descripción sugerida: «Estudio jurídico del Dr. Marco Rossi en Tucumán. Derecho laboral, civil, de familia y
     previsional explicado en videos cortos, para entender qué dice la ley y qué hacer en cada caso. Consulta presencial
     y virtual en marcorossi.com.ar.»
   - No hace falta verificar el teléfono del canal: eso pide YouTube solo para videos de más de 15 minutos, miniaturas
     propias o transmisiones en vivo, y los Shorts no lo necesitan.
2. **Marco: crear la cuenta en Upload-Post.** app.upload-post.com › registrarse (con la cuenta de Google del estudio o
   con un correo) › plan **Free**. No pide tarjeta. Si ofrece una prueba de un plan pago, no aceptarla.
3. **Agente:** pegarle el prompt de abajo. Crea el perfil, conecta YouTube y crea la clave sin mostrarla. Frena en el
   inicio de sesión de Google: ahí Marco elige el canal «Marco Rossi Abogado» y acepta los permisos.
4. **Marco: cargar la clave desde la terminal** (no desde el chat). Copiarla en Upload-Post y pegarla cuando el comando
   la pida; no se ve al pegarla:

   ```bash
   read -rs "K?Clave de Upload-Post: " && supabase secrets set UPLOAD_POST_API_KEY="$K" --project-ref ftxpilbvjfxfkjkrbrnl; unset K
   ```

5. **Claude:** carga `UPLOAD_POST_USER` con el nombre del perfil (no es secreto) y corre `instagram-token-refresh` con
   `{ "verificar_upload_post": true }`: comprueba la clave sin mostrarla, ve el canal conectado y marca YouTube como
   conectado en Contenidos › Resultados.
6. **Prueba y encendido, con el OK de Marco:** un Short de prueba con un reel ya publicado en Instagram. Después,
   `youtube` en `REDES_PUBLICAR_ACTIVO` (hoy `tiktok`), para que lo publicado en Instagram salga también en YouTube.

## Prompt para el agente (paso 3)

```text
Objetivo: dejar lista la cuenta de Upload-Post (app.upload-post.com) para que MR System suba los videos del estudio a YouTube Shorts. Plan gratis: no contrates nada.

Datos fijos:
- Perfil de Upload-Post: "marcorossi".
- Canal de YouTube: "Marco Rossi Abogado" (ya lo creó Marco).

1. Entrá a app.upload-post.com. Si pide iniciar sesión o registrarse, FRENÁ: lo hace Marco.
2. En la sección de perfiles ("Manage Users", "Profiles" o "Users"), creá un perfil con el nombre de usuario "marcorossi". Si ya hay uno, usá ese y decime su nombre exacto. Si no acepta ese nombre, probá "marcorossi-estudio" y decime cuál quedó.
3. En ese perfil, tocá conectar YouTube. Cuando se abra el inicio de sesión de Google, FRENÁ y avisame: Marco elige la cuenta, el canal "Marco Rossi Abogado" y acepta los permisos. Cuando vuelva, fijate que YouTube figure conectado y con qué nombre de canal.
4. Andá a la sección de claves de la API ("API Keys") y creá una clave llamada "MR System". NO la muestres, no la copies ni la escribas en ningún lado: solo decime dónde está el botón para verla o copiarla.

Si en algún momento pide contraseña, código o confirmar identidad, FRENÁ: lo hace Marco.
No toques: planes, pruebas ni pagos (si ofrece una prueba o un plan pago, no lo aceptes), otras redes (Instagram, TikTok, Facebook, LinkedIn, etc.), webhooks ni la configuración de la cuenta. No publiques ni subas nada.

Al final pasame: el nombre exacto del perfil, el nombre del canal de YouTube que quedó conectado, el plan que figura, dónde está la clave (sin mostrarla) y cualquier aviso o error copiado textual.
```
