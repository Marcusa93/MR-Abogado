# Página de Facebook: verificación del negocio

Decisión (01/12/2026): Marco eligió verificar el negocio. Para crear una configuración de Facebook Login for Business
con permisos de páginas, Meta pide acceso avanzado a `public_profile`. En las apps de negocio, ese acceso exige el
portfolio verificado ([niveles de acceso](https://developers.facebook.com/docs/graph-api/overview/access-levels),
[verificación del negocio](https://developers.facebook.com/docs/development/release/business-verification)). La
verificación también hace falta más adelante para recibir mensajes y comentarios de terceros en Instagram (app en Live).

La configuración nueva suma además `instagram_manage_insights`, así que con la misma reconexión aparecen las vistas,
el alcance y los guardados de Instagram en Resultados.

Datos: portfolio "Marco Rossi Abogado"; página "Marco Rossi Abogado" (ID 968721642991796), ya vinculada a
@marcorossi.estudio; app "MR Abogado Contenidos" (ID 1161645740175162); configuración actual 1192927206720907 (no se toca).

## Pasos

1. **Marco: juntar los papeles** (en PDF o foto nítida, vigentes y sin modificar):
   - Para el nombre legal: la **constancia de inscripción de ARCA** (arca.gob.ar con clave fiscal). El nombre legal
     que se escriba en Meta tiene que coincidir letra por letra con el que figura ahí. Si factura como persona, es su
     nombre tal como está en ARCA, no «Marco Rossi Abogado».
   - Para el domicilio o el teléfono, si Meta lo pide aparte: una factura de un servicio (luz, internet, teléfono) o
     un resumen bancario a ese mismo nombre, con el domicilio o el teléfono que se carguen en el formulario.
   - Un correo o un teléfono a mano para recibir el código de confirmación.
2. **Agente, prompt 1:** revisa el estado y deja abierta la verificación sin cargar nada.
3. **Marco:** completa la verificación (nombre legal, CUIT, domicilio, teléfono, sitio web, documentos y código) y la
   envía. Meta puede tardar desde unas horas hasta varios días. El estado se ve en el Centro de seguridad.
4. **Agente, prompt 2** (con el portfolio ya **Verificado**): pide el acceso avanzado a `public_profile` y crea la
   configuración "Instagram y Facebook". Si para `public_profile` Meta pide mandar la app a revisión, frena.
5. **Claude:** carga el `config_id` nuevo en `INSTAGRAM_CONFIG_ID` (no es secreto).
6. **Marco:** en la app, Contenidos › Resultados › Facebook › **Conectar**, una sola vez. En Meta elige la cuenta de
   Instagram y la página. `instagram-oauth-callback` guarda las dos y vuelve con `facebook=conectado`.
7. **Claude:** comprueba la conexión y la página en `social_connections`. Después, una publicación de prueba con el
   OK de Marco, y `facebook` en `REDES_PUBLICAR_ACTIVO`.

## Prompt 1 para el agente (antes de verificar)

```text
Objetivo: dejar lista la verificación del negocio del portfolio comercial "Marco Rossi Abogado" para que Marco la complete. Vos no mandás nada: mirás, abrís el formulario y me contás qué pide.

Datos fijos:
- Portfolio: "Marco Rossi Abogado".
- App: "MR Abogado Contenidos", ID 1161645740175162.
- Sitio web del estudio: https://marcorossi.com.ar

1. En business.facebook.com › Configuración (del portfolio "Marco Rossi Abogado") › Centro de seguridad, fijate qué dice en "Verificación del negocio" ("Iniciar verificación", "En revisión", "Verificado", "No apto para la verificación" u otro) y copialo textual.
2. En developers.facebook.com/apps/1161645740175162 › Configuración de la app › Básica › Verificación, fijate si la app está conectada al portfolio "Marco Rossi Abogado" y qué estado muestra. Si ofrece conectarla a otro portfolio o crear uno, NO lo hagas.
3. En la configuración del portfolio › Información del negocio, anotá lo que figura hoy: nombre legal, dirección, teléfono y sitio web. No cambies nada.
4. Si aparece "Iniciar verificación", tocalo y avanzá solo para ver qué pide: país, campos del negocio, tipos de documento que acepta y formas de confirmar (correo, teléfono, WhatsApp o dominio). En cuanto pida escribir el nombre legal, el CUIT, la dirección o el teléfono, subir un documento o recibir un código, FRENÁ y dejá esa pantalla abierta: eso lo completa Marco.

Si en algún momento pide contraseña, código o confirmar identidad, FRENÁ: lo hace Marco.
No escribas ni subas datos del negocio, CUIT, documentos ni códigos, y no envíes la verificación.
No muestres ni copies ningún token ni la clave secreta de la app.
No toques: usuarios del sistema, la configuración 1192927206720907, el producto "Inicio de sesión con Facebook para empresas", App Review, el modo de la app (sigue en desarrollo), los evaluadores, webhooks ni nada de anuncios.

Al final pasame: el estado de "Verificación del negocio" copiado textual; si la app está conectada al portfolio y con qué estado; los datos del negocio que figuran hoy; lo que pide la verificación (campos, documentos aceptados y formas de confirmar), y en qué pantalla quedó abierta; y cualquier aviso o error copiado textual.
```

## Prompt 2 para el agente (con el portfolio verificado)

```text
Objetivo: con el portfolio "Marco Rossi Abogado" ya verificado, darle a la app "MR Abogado Contenidos" (ID 1161645740175162) acceso avanzado a public_profile y crear una configuración de inicio de sesión que publique en Instagram y en la página de Facebook del estudio y lea métricas. La configuración actual 1192927206720907 sigue en uso: no la borres ni la cambies.

Datos fijos:
- Página: "Marco Rossi Abogado", ID 968721642991796 (vinculada a @marcorossi.estudio).
- Redirect URI: https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-oauth-callback

1. En business.facebook.com › Configuración › Centro de seguridad, confirmá que "Verificación del negocio" diga "Verificado". Si no, FRENÁ y decime qué dice.
2. En developers.facebook.com/apps/1161645740175162 › Revisión de la app › Permisos y funciones (o en el caso de uso, Personalizar › Permisos), buscá public_profile y tocá "Obtener acceso avanzado". Si para eso pide enviar la app a revisión, grabar un video, aceptar condiciones nuevas o pasar a modo Live, FRENÁ y avisame.
3. En Inicio de sesión con Facebook para empresas › Configuraciones, tocá "Crear configuración":
   - Nombre: "Instagram y Facebook".
   - Token de usuario del sistema, vencimiento "Nunca". Si no está, el más largo, y decime cuál quedó.
   - Activos: Páginas y cuentas de Instagram.
   - Permisos: instagram_basic, instagram_content_publish, instagram_manage_comments, instagram_manage_messages, instagram_manage_insights, pages_show_list, pages_read_engagement, pages_manage_posts, read_insights y, si aparece, publish_video. Si alguno no aparece, seguí y anotá cuál faltó.
   - Guardá.
4. Comprobá que la Redirect URI de arriba siga entre las URI de redireccionamiento de OAuth válidas, tal cual y sin barra al final. Si no está, agregala.

Si en algún momento pide contraseña, código o confirmar identidad, FRENÁ: lo hace Marco.
No muestres ni copies ningún token ni la clave secreta de la app.
No toques: la configuración 1192927206720907, usuarios del sistema, "Generar token", webhooks, el modo de la app (sigue en desarrollo), los evaluadores ni nada de anuncios.

Al final pasame: el estado de la verificación; si quedó el acceso avanzado a public_profile (estado textual); el ID de la configuración nueva (config_id, no es secreto); el vencimiento del token; los permisos que quedaron y los que faltaron; la redirect URI; y cualquier aviso o error copiado textual.
```

## Camino alternativo: usuario del sistema (no usado)

No pasa por la verificación: un usuario del sistema del portfolio con la página asignada genera un token que no
vence. Marco lo carga en `FACEBOOK_SYSTEM_TOKEN` desde la terminal:

```bash
read -rs "T?Token de Facebook: " && supabase secrets set FACEBOOK_SYSTEM_TOKEN="$T" --project-ref ftxpilbvjfxfkjkrbrnl; unset T
```

`instagram-token-refresh` con `{ "conectar_facebook": true }` lee el token, controla los permisos y guarda la página
(publicado y probado sin token el 01/12/2026). Pasos: crear el usuario del sistema "Publicador MR Abogado" (rol
Empleado), asignarle la página (control total) y la app, y generar el token con la app "MR Abogado Contenidos",
vencimiento Nunca y los permisos `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` y `read_insights`.
