# ManyChat: palabras clave de Instagram («comentá X y te lo mando»)

Qué manda cada palabra y cuáles están activas se maneja en MR System, Contenidos › Palabras clave. ManyChat solo
avisa qué palabra se comentó: le pide la respuesta a `instagram-webhook` y la manda por privado. Si la palabra no está
activa en el sistema, no se manda nada.

ManyChat no le pasa al sistema el texto del comentario (probado el 02/12/2026: «Última entrada de texto» trae el último
mensaje privado, no el comentario). Por eso hay **una automatización por palabra del banco**, armada una sola vez, que
manda la palabra fija en `clave`. Sumar una palabra nueva al banco = duplicar una automatización.

Banco (02/12/2026): GUIA, IA, DERECHO, PRUEBA, DIGITAL, PERICIA, DESPIDO, CONSULTA, TURNO, INFO.

## La clave compartida (Marco, una sola vez; ya hecho el 02/12/2026)

```bash
S=$(openssl rand -hex 24); supabase secrets set MANYCHAT_SECRETO=$S --project-ref ftxpilbvjfxfkjkrbrnl >/dev/null && printf %s "$S" | pbcopy && unset S && echo "Cargada y copiada"
```

## Prompt para armar el banco (Claude en Chrome)

```text
En ManyChat (app.manychat.com, cuenta @marcorossi.estudio) ya existe la automatización «Palabras clave (sistema)»:
comentario en todas las publicaciones → borrar guia_mensaje y guia_link → solicitud externa a instagram-webhook →
condición: si guia_mensaje tiene valor, mensaje {guia_mensaje} con el botón «Abrir la guía» ({guia_link}); si no, nada.

Objetivo: una automatización igual por cada palabra de esta lista: GUIA, IA, DERECHO, PRUEBA, DIGITAL, PERICIA,
DESPIDO, CONSULTA, TURNO, INFO.

1. En «Palabras clave (sistema)», antes de duplicarla:
   - En el cuerpo de la solicitud externa, sacá "texto" y poné "clave": "GUIA" (texto fijo). El cuerpo queda:
     {"clave": "GUIA", "contacto_id": «Id de contacto», "usuario": «Nombre de usuario», "nombre": «Nombre»}.
     Elegí «Nombre» y los otros con el selector de campos: la última prueba llegó con {{first_name}} sin completar.
   - Disparador: cambiá la palabra PRUEBAMR por GUIA. La respuesta pública sigue apagada.
   - Renombrala «Palabra GUIA» y actualizala en vivo.
2. Duplicala nueve veces, una por cada palabra restante. En cada copia cambiá SOLO dos cosas: la palabra del disparador
   y el valor de "clave" en el cuerpo (los dos iguales, en mayúsculas). Nombre: «Palabra <PALABRA>». Publicala en vivo.
   La clave secreta del encabezado se copia al duplicar: no la mires ni la vuelvas a escribir; si al duplicar se
   pierde, frená y pedile a Marco que la pegue.
3. Abrí «Auto-send links from comments» sin cambiar nada y decime qué disparador tiene, en qué publicaciones y con qué
   palabras se dispara. Si usa alguna palabra de la lista, avisame: no la toques.

Frená en inicios de sesión, pagos, verificaciones o si ManyChat pide reconectar Instagram. No toques otras
automatizaciones ni la configuración de la cuenta. No muestres ni copies claves.
Al terminar, pasame la lista de automatizaciones con su palabra y su estado (en vivo o no), qué dice «Auto-send links
from comments» y los errores textuales que haya mostrado ManyChat.
```

## Más adelante

Con el negocio verificado por Meta y la app en modo Live (permisos de comentarios y mensajes), `instagram-webhook` lee
los comentarios por su cuenta: cualquier palabra sin automatizaciones y se puede prescindir de ManyChat.
