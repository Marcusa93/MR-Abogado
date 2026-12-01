# Prompt para Claude agent: YouTube Shorts por Upload-Post (plan gratis)

Antes: crear la cuenta en upload-post.com con el plan gratis (la crea Marco). Después, pegarle esto al agente.

```text
Objetivo: dejar lista la cuenta de Upload-Post (app.upload-post.com) para que MR System suba los videos del estudio a YouTube Shorts. Plan gratis; no contrates nada.

1. Entrá a app.upload-post.com. Si pide iniciar sesión, FRENÁ: entro yo.
2. Buscá la sección de perfiles (puede llamarse "Profiles", "Users" o "Manage users") y creá un perfil con el nombre de usuario "marcorossi" (si ya existe uno, usá ese y decime su nombre exacto).
3. En ese perfil, conectá YouTube ("Connect" en YouTube). Se abre el inicio de sesión de Google: FRENÁ y avisame; elijo yo la cuenta y el canal del estudio y acepto los permisos. Si la cuenta de Google no tiene canal, FRENÁ: lo creo yo.
4. Cuando YouTube figure conectado, andá a la sección de claves de la API ("API Keys") y creá una clave llamada "MR System". NO la muestres, no la copies ni la escribas en ningún lado: solo decime dónde está el botón para verla o copiarla.

No toques: planes ni pagos, otras redes (Instagram, TikTok, Facebook, etc.), webhooks ni la configuración de la cuenta. No publiques nada.

Al final pasame: el nombre exacto del perfil, el nombre del canal de YouTube conectado, dónde está la clave (sin mostrarla) y cualquier error copiado textual.
```

Después: cargar la clave en Supabase (https://supabase.com/dashboard/project/ftxpilbvjfxfkjkrbrnl/functions/secrets → Add new secret,
nombre `UPLOAD_POST_API_KEY`). El nombre del perfil (`UPLOAD_POST_USER`) lo carga Claude.
