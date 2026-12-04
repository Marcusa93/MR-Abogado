# Métricas de Instagram: permiso `instagram_manage_insights`

Al 04/12/2026 la conexión de @marcorossi.estudio tiene `instagram_basic`, `instagram_content_publish`,
`instagram_manage_messages` e `instagram_manage_comments`, sin `instagram_manage_insights`: por eso vistas, alcance y
guardados llegan vacíos en Contenidos › Resultados y las propuestas solo comparan me gusta y comentarios.

El permiso ya estaba incluido en la configuración «Instagram y Facebook» de `prompt-facebook.md`, que espera la
verificación del negocio (enviada el 01/12/2026). Este camino no la espera: una configuración nueva **solo de
Instagram**, igual a la actual más las métricas. No pide permisos de páginas, así que no debería pedir acceso avanzado
a `public_profile` (eso es lo que frenó la de Facebook). Cuando el negocio quede verificado, la de «Instagram y
Facebook» reemplaza a esta.

Datos: app "MR Abogado Contenidos" (ID 1161645740175162, modo desarrollo); portfolio "Marco Rossi Abogado";
configuración actual 1192927206720907 (no se toca); cuenta @marcorossi.estudio.

## Pasos

1. **Agente:** crea la configuración «Instagram con métricas» con el prompt de abajo y devuelve su `config_id`.
2. **Claude:** carga el `config_id` en `INSTAGRAM_CONFIG_ID` (no es secreto) y comprueba que el enlace de conexión lo use.
3. **Marco:** en la app, Contenidos › Resultados › Instagram › **Conectar** (o reconectar), una sola vez. En Meta elige
   @marcorossi.estudio y acepta los permisos.
4. **Claude:** comprueba que `social_connections.scope` incluya `instagram_manage_insights`, corre el control de
   métricas (`instagram-token-refresh` con `{ "metricas": true }`) y mira que aparezcan vistas y alcance.

Si al crear la configuración Meta pide acceso avanzado, revisión de la app o verificación, el agente frena: entonces
queda esperar la verificación y usar el prompt 2 de `prompt-facebook.md`.

## Prompt para el agente

```text
Objetivo: crear en la app de Meta "MR Abogado Contenidos" (ID 1161645740175162) una configuración nueva de inicio de sesión, igual a la que usamos hoy para Instagram pero que además permita leer las métricas (instagram_manage_insights). La configuración actual 1192927206720907 sigue en uso: no la borres ni la cambies.

Datos fijos:
- App: "MR Abogado Contenidos", ID 1161645740175162. Portfolio: "Marco Rossi Abogado".
- Cuenta de Instagram: @marcorossi.estudio.
- Redirect URI: https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-oauth-callback

1. Entrá a developers.facebook.com/apps/1161645740175162. En el menú, buscá el producto de inicio de sesión que tiene las "Configuraciones" (puede llamarse "Inicio de sesión con Facebook para empresas" o estar en el caso de uso de Instagram, "API setup with Unified login"). Abrí la configuración 1192927206720907 solo para mirar y anotá: tipo de token, vencimiento, activos y permisos. No cambies nada y salí sin guardar.
2. Tocá "Crear configuración":
   - Nombre: "Instagram con métricas".
   - Tipo de token y vencimiento: los mismos que la 1192927206720907 (debería ser token de usuario del sistema, vencimiento "Nunca"). Si no está, el más largo, y decime cuál quedó.
   - Activos: solo cuentas de Instagram (no agregues páginas de Facebook).
   - Permisos: instagram_basic, instagram_content_publish, instagram_manage_comments, instagram_manage_messages e instagram_manage_insights. Si alguno no aparece, seguí y anotá cuál faltó.
   - Guardá.
3. Comprobá que la Redirect URI de arriba siga entre las "URI de redireccionamiento de OAuth válidas", tal cual y sin barra al final. Si no está, agregala y guardá.

FRENÁ y avisame (sin aceptar nada) si para crear la configuración o para agregar instagram_manage_insights Meta pide: acceso avanzado, enviar la app a revisión, grabar un video, verificar el negocio, aceptar condiciones nuevas o pasar la app a modo Live.
Si en algún momento pide contraseña, código o confirmar identidad, FRENÁ: lo hace Marco.
No muestres ni copies ningún token ni la clave secreta de la app (si aparece un botón "Mostrar", no lo toques).
No toques: la configuración 1192927206720907, usuarios del sistema, "Generar token", webhooks, el modo de la app (sigue en desarrollo), los evaluadores, la verificación del negocio, la página de Facebook ni nada de anuncios.

Al final pasame: el ID de la configuración nueva (config_id, no es secreto); el tipo de token y el vencimiento que quedaron; los activos; los permisos que quedaron y los que faltaron; si la Redirect URI estaba o la agregaste; lo que anotaste de la 1192927206720907; y cualquier aviso o error copiado textual.
```
