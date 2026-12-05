# Anuncios de Instagram (Meta Ads): lo que falta de tu lado

El sistema ya está listo (05/12/2026): propone los sábados qué publicación promocionar, la aprobás una por una
(Telegram o Contenidos › Resultados › Anuncios) y nunca pasa del tope del mes. Para que funcione hacen falta una
cuenta publicitaria y un token de anuncios. El token de Instagram que ya existe no sirve para esto: no tiene permisos
de anuncios.

## Pasos (los hacés vos o el agente, con tu sesión)

1. **Cuenta publicitaria.** business.facebook.com › Configuración › Cuentas › Cuentas publicitarias › Agregar ›
   Crear una cuenta publicitaria. Nombre «Marco Rossi Abogado · Anuncios», zona horaria «(GMT-03:00) America/
   Argentina/Buenos_Aires», moneda **ARS** (no se puede cambiar después). Agregate como administrador.
2. **Medio de pago.** En la cuenta nueva: Facturación y pagos › Agregar método de pago. Lo hacés vos (tarjeta).
   Conviene ponerle además un límite de gasto de la cuenta, como segunda red.
3. **Instagram en la cuenta publicitaria.** Configuración › Cuentas › Cuentas de Instagram › @marcorossi.estudio ›
   Activos conectados › Agregar activos › la cuenta publicitaria nueva.
4. **Marketing API en la app.** developers.facebook.com › app «MR Abogado Contenidos» › Casos de uso › Agregar caso
   de uso › «Crear y administrar anuncios con la API de marketing».
5. **Usuario del sistema.** business.facebook.com › Configuración › Usuarios › Usuarios del sistema › Agregar ›
   nombre «MR Sistema Anuncios», rol Administrador. Asignale activos: la cuenta publicitaria (control total), la
   cuenta de Instagram y la app «MR Abogado Contenidos» (control total).
6. **Token.** En ese usuario › Generar token › app «MR Abogado Contenidos» › vencimiento **Nunca** › permisos
   `ads_management`, `ads_read` y `business_management`. Copialo (no lo pegues en ningún chat).
7. **Cargarlo en el sistema (vos):**
   `supabase secrets set META_ADS_TOKEN=<el token> --project-ref ftxpilbvjfxfkjkrbrnl`
8. **El id de la cuenta publicitaria** (el número «act_…», no es secreto) pasáselo a Claude: lo carga como
   `META_AD_ACCOUNT_ID` y corre la revisión (`instagram-token-refresh` con `{ "anuncios": "verificar" }`, o el botón
   «Revisar la cuenta» en Contenidos › Resultados).
9. **Tope del mes.** Contenidos › Resultados › Anuncios: tope, presupuesto por día, días y edades. Con el tope en
   cero no se gasta nada.

## Prompt para el agente (Claude en Chrome)

```text
Objetivo: dejar lista la cuenta de anuncios de Meta del estudio para que el sistema MR Abogado promocione en
Instagram publicaciones que ya salieron. Trabajás en business.facebook.com y developers.facebook.com con la sesión
de Marco.

Datos fijos:
- Portfolio comercial: «Marco Rossi Abogado».
- Cuenta de Instagram: @marcorossi.estudio (id 17841479998316490).
- App de Meta: «MR Abogado Contenidos».

Pasos:
1. En Configuración del negocio › Cuentas › Cuentas publicitarias, fijate si ya hay una cuenta del estudio. Si no
   hay, creá una: nombre «Marco Rossi Abogado · Anuncios», zona horaria America/Argentina/Buenos_Aires, moneda ARS,
   para «mi negocio». Agregá a Marco como administrador.
2. En Cuentas › Cuentas de Instagram › @marcorossi.estudio, agregá como activo conectado esa cuenta publicitaria.
3. En developers.facebook.com, en la app «MR Abogado Contenidos», agregá el caso de uso «Crear y administrar anuncios
   con la API de marketing» (si ya está, no toques nada).
4. En Configuración del negocio › Usuarios › Usuarios del sistema, creá «MR Sistema Anuncios» con rol Administrador
   (si ya existe, usalo). Asignale: la cuenta publicitaria con control total, la cuenta de Instagram y la app
   «MR Abogado Contenidos» con control total.
5. Abrí «Generar token» para ese usuario, elegí la app «MR Abogado Contenidos», vencimiento «Nunca» y los permisos
   ads_management, ads_read y business_management. Llegá hasta la pantalla donde aparece el token y frená ahí.

Reglas:
- Frená y avisá si te pide contraseña, iniciar sesión, verificar identidad, un código o crear cuentas o portfolios
  nuevos: eso lo hace Marco.
- No cargues ni toques medios de pago ni límites de gasto: lo hace Marco.
- No muestres, copies ni escribas el token ni ninguna clave. Solo decí que el token está generado y dónde está.
- No crees campañas ni anuncios, no cambies la configuración de Unified Login, no toques la página de Facebook, los
  roles de otras personas ni otras apps.

Al terminar, pasame un resumen con: el id de la cuenta publicitaria (act_…), su nombre, moneda y zona horaria, si
tiene medio de pago, si el Instagram quedó conectado a la cuenta publicitaria, el nombre del usuario del sistema y qué
activos tiene, si se agregó el caso de uso de Marketing API, y cualquier error con el texto exacto que mostró Meta.
```

## Cómo funciona después

- **Sábados 10:40 AR** (cron `anuncios-proponer`): hasta 2 propuestas (Contenidos › Resultados › Anuncios › «Propuestas
  por semana») con lo que mejor anduvo en 3 semanas, por el bot de contenidos con «Promocionar», «Con la mitad» y «No».
- **Al aprobar:** se controla el tope (lo gastado en el mes más lo que falta gastar de lo que corre) y se crea la
  campaña en la cuenta (Instagram, Tucumán, edades configuradas). Si Meta rechaza algo, no queda nada a medias.
- **9:30 y 21:30 AR** (cron `anuncios-control`): gasto, alcance e interacciones; termina lo vencido; pausa todo si se
  llegó al tope y pausa un anuncio que gastó un cuarto sin ninguna interacción. Avisa por Telegram.
