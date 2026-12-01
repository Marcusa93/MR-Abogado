# Prompt para Claude agent: página de Facebook y métricas

Abrir developers.facebook.com en Chrome y pegarle esto al agente. Cuando termine, pasarle el informe a Claude Code.

```text
Objetivo: que la app de Meta "MR Abogado Contenidos" (ID 1161645740175162, portfolio comercial "Marco Rossi Abogado") pueda publicar también en la página de Facebook del estudio y leer métricas de Instagram y de la página. Hoy publica en Instagram (@marcorossi.estudio) con la configuración 1192927206720907: esa no la borres ni la cambies.

1. Página de Facebook. En business.facebook.com, con el portfolio "Marco Rossi Abogado", mirá en Configuración › Cuentas › Páginas si hay una página del estudio.
   - Si hay, anotá nombre e ID.
   - Si no hay o no está en el portfolio, FRENÁ y avisame: la creo o la agrego yo.
   - Fijate si esa página está vinculada a la cuenta de Instagram @marcorossi.estudio y decímelo. No la vincules vos.

2. En developers.facebook.com/apps/1161645740175162 › Casos de uso: si no está "Administrar todo en tu página" (Manage everything on your Page), agregalo. Si pide revisión de la app, verificación del negocio o pasar a modo Live, FRENÁ y avisame.

3. En la configuración del inicio de sesión (Facebook Login for Business › Configuraciones, o Instagram › "API setup with Unified login" › Configure your app), tocá "Create new configuration":
   - Nombre: "Instagram y Facebook".
   - Token de usuario del sistema, vencimiento "Nunca" (Never). Si no está, el más largo, y decime cuál quedó.
   - Activos: Páginas y cuentas de Instagram.
   - Permisos: instagram_basic, instagram_content_publish, instagram_manage_comments, instagram_manage_messages, instagram_manage_insights, pages_show_list, pages_read_engagement, pages_manage_posts, read_insights y, si aparece, publish_video. Si alguno no aparece, seguí y anotá cuál faltó.
   - Guardá.

4. Comprobá que entre las URI de redireccionamiento siga estando exactamente esta, sin barra al final:
   https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-oauth-callback
   Si no está, agregala tal cual.

Si en algún momento pide contraseña, código o confirmar identidad, FRENÁ: lo hago yo.
No muestres ni copies la clave secreta de la app; si hace falta, solo decime dónde está "Mostrar".
No toques: la configuración 1192927206720907, "Generate token", webhooks, App Review, el modo de la app (sigue en desarrollo), los evaluadores ni nada de anuncios.

Al final pasame: la página (nombre e ID) y si está vinculada a @marcorossi.estudio; si agregaste el caso de uso; el ID de la configuración nueva (config_id, no es secreto); el vencimiento del token; los permisos que quedaron y los que faltaron; la redirect URI; y cualquier error copiado textual.
```
