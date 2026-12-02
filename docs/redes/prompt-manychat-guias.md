# ManyChat: «comentá DIGITAL y te mando la guía»

Las guías las arma MR System (Contenidos › Guías o `/guia …` en el bot de contenidos). ManyChat solo contesta: cuando
alguien comenta la palabra clave, le pide a MR System el link y lo manda por privado. MR System anota quién la pidió
(`guia_pedidos`) y el link lleva la marca de Instagram, así la consulta que llegue queda atribuida.

La API de ManyChat no deja crear automatizaciones ni leer el texto del comentario: hace falta **una automatización por
guía**, con la palabra en el disparador. Se arma una plantilla una sola vez y, para cada guía nueva, se duplica y se
cambia la palabra en dos lugares.

## 1. La clave compartida (Marco, una sola vez)

En la terminal, desde la carpeta del proyecto. Genera la clave, la carga en Supabase y la deja copiada para pegarla en
ManyChat; no se muestra en pantalla:

```bash
S=$(openssl rand -hex 24); supabase secrets set MANYCHAT_SECRETO=$S --project-ref ftxpilbvjfxfkjkrbrnl >/dev/null && printf %s "$S" | pbcopy && unset S && echo "Cargada y copiada"
```

## 2. La plantilla en ManyChat (agente, con Marco para la clave)

Prompt para Claude en Chrome:

```text
Objetivo: dejar armada en ManyChat (app.manychat.com, cuenta de Instagram @marcorossi.estudio, plan Pro) una
automatización plantilla llamada «Guía (plantilla)» que, cuando alguien comenta una palabra clave en cualquier
publicación o reel, le pide a nuestro sistema el link de una guía y se lo manda por mensaje privado.

Datos fijos:
- URL del pedido externo: https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-webhook
- Método: POST. Encabezados: Content-Type = application/json, y x-manychat-secreto = (lo pega Marco: frená ahí).
- Cuerpo (JSON), con los campos del contacto de ManyChat:
  {"clave": "DIGITAL", "contacto_id": "{{user_id}}", "usuario": "{{ig_username}}", "nombre": "{{first_name}}"}
  (si los nombres de las variables son otros en esta cuenta, usá los equivalentes de «Contact Id», «Instagram
  Username» y «First Name» con el selector de campos, no los escribas a mano).
- Respuesta: guardar $.mensaje en el campo de usuario «guia_mensaje» (texto) y $.link en «guia_link» (texto).

Pasos:
1. Configuración › Campos (Settings › Fields): creá los campos de usuario de tipo texto «guia_mensaje» y
   «guia_link» si no existen.
2. Automatizaciones (Automation) › Nueva automatización › desde cero. Nombre: «Guía (plantilla)».
3. Disparador: Instagram › «El usuario comenta tu publicación o reel» (User comments on your Post or Reel), en
   cualquier publicación o reel (Any Post or Reel), cuando el comentario contiene la palabra DIGITAL.
   Activá la respuesta pública al comentario con el texto: «¡Listo! Te la mandé por privado.»
4. Primer paso: Acción › Herramientas de desarrollo › Pedido externo (Dev Tools › External Request) con los datos
   fijos de arriba. En el encabezado x-manychat-secreto, frená y pedile a Marco que pegue el valor (lo tiene copiado);
   no lo escribas ni lo leas. Configurá el mapeo de la respuesta a los dos campos.
5. Después del pedido: un mensaje con el texto {{guia_mensaje}} (el campo) y un botón «Abrir la guía» que abre la
   URL {{guia_link}}.
6. Si el pedido falla (rama de error, si ManyChat la ofrece): un mensaje «¡Hola! Las guías del estudio están en
   https://www.marcorossi.com.ar/guias».
7. Guardá la automatización y dejala DESACTIVADA (es la plantilla; se activan las copias de cada guía).

Frená y avisale a Marco en: inicio de sesión, contraseñas, verificaciones, el valor del encabezado secreto, cualquier
pago o cambio de plan, y si ManyChat pide conectar o reconectar Instagram.
No toques: otras automatizaciones existentes, la conexión de Instagram, la configuración de la cuenta, plantillas de
mensajes, ni nada de facturación. No muestres ni copies claves.

Al terminar, pasame un resumen con: los nombres exactos de los menús que usaste, los nombres de las variables del
contacto que quedaron en el cuerpo, cómo quedó el mapeo de la respuesta, si quedó la respuesta pública, y los errores
textuales que haya mostrado ManyChat.
```

## 3. Para cada guía publicada (un minuto)

Cuando Marco publica una guía, el bot le recuerda la palabra. En ManyChat:

1. Automatizaciones › «Guía (plantilla)» › Duplicar. Nombre: «Guía PALABRA».
2. En el disparador, cambiar DIGITAL por la palabra de la guía.
3. En el pedido externo, cambiar `"clave": "DIGITAL"` por la palabra.
4. Activarla.

Para probarla: comentar la palabra desde otra cuenta en cualquier publicación. En MR System, la guía suma el pedido
(Contenidos › Guías) y en la base queda en `guia_pedidos`.

## Más adelante

Con el negocio verificado por Meta y la app en modo Live (revisión de los permisos de comentarios y mensajes),
`instagram-webhook` ya responde comentarios con palabras clave por su cuenta: ahí las guías dejan de necesitar una
automatización por palabra y se puede prescindir de ManyChat.
