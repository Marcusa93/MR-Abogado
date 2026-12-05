// ════════════════════════════════════════════════════════════════════════════
// TEXTOS QUE EL SISTEMA MANDA O MUESTRA POR INSTAGRAM
// ════════════════════════════════════════════════════════════════════════════
//
// Acá están, juntos, los textos de la integración con Instagram, para que el
// estudio los revise. Para cambiar uno alcanza con editar este archivo y volver
// a publicar la función que lo usa:
//   1. AUTORESPUESTA_DM, RESPUESTA_PUBLICA_COMENTARIO, PALABRAS_CLAVE,
//      ALERTA_* de mensajes y comentarios → función instagram-webhook
//   2. AVISO_* de publicación             → funciones instagram-publish e instagram-programados
//   3. AVISO_RECONECTAR                   → función instagram-token-refresh
//
// Reglas de los textos al público: voseo, cálidos y cortos; sin asesoramiento
// jurídico ni promesas de resultado. Meta recomienda avisar que la respuesta es
// automática. Instagram corta los mensajes directos en 1000 bytes (lo controla
// un test).
//
// Las respuestas automáticas salen solo si INSTAGRAM_AUTORESPUESTA_ACTIVA es
// 'true'. Si no, la función avisa al equipo y no responde.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/instagram.test.ts.

export const LINK_AGENDAR_DM =
  'https://www.marcorossi.com.ar/agendar?utm_source=instagram&utm_medium=dm&utm_campaign=autorespuesta'
/** Con el texto ya escrito, así en el chat se sabe que la persona viene de Instagram (cuenta para consultas.origen). */
export const LINK_WHATSAPP_DM = 'https://wa.me/5493813007791?text=' + encodeURIComponent('Hola, los vi en Instagram.')

// ── 1. Respuesta automática ─────────────────────────────────────────────────
// Se manda por mensaje directo cuando un mensaje (o un comentario, como
// respuesta privada) tiene alguna de las PALABRAS_CLAVE. Una sola vez por
// persona cada 24 h, sumando mensajes y comentarios.
export const AUTORESPUESTA_DM = [
  '¡Hola! Gracias por escribirnos.',
  'La primera consulta con el estudio es virtual y sin cargo: te llevás un diagnóstico de tu caso. Podés reservarla acá:',
  LINK_AGENDAR_DM,
  'Si preferís, escribinos por WhatsApp: ' + LINK_WHATSAPP_DM,
  'Te respondemos en el día hábil.',
  'Estudio Marco Rossi (respuesta automática)',
].join('\n')

// Respuesta pública debajo del comentario, después de mandar la respuesta privada.
export const RESPUESTA_PUBLICA_COMENTARIO = '¡Te escribimos por privado! 📩'

// Se comparan sin mayúsculas ni tildes ("jubilacion" = "jubilación") y como
// comienzo de palabra ("despido" también encuentra "despidos"; "abogado",
// "abogados"). Las de tres letras o menos ("ART") tienen que ser la palabra
// entera, para que "art" no encuentre "arte".
export const PALABRAS_CLAVE = [
  'despido', 'despidieron', 'ART', 'accidente', 'jubilación', 'jubilacion', 'ANSES',
  'juicio', 'abogado', 'consulta', 'turno', 'honorarios', 'precio', 'cuánto cobran',
  'demanda', 'penal', 'denuncia', 'choque', 'herencia', 'sucesión', 'divorcio', 'alimentos',
]

// ── 2. Alertas al equipo (dirección y secretaría) ───────────────────────────
// {usuario} es "@nombre" si Instagram lo informa, o "alguien" si no.
export const ALERTA_DM_TITULO = 'Mensaje en Instagram de {usuario}'
export const ALERTA_COMENTARIO_TITULO = 'Comentario en Instagram de {usuario}'
export const ALERTA_NOTA_PALABRAS = 'Palabras clave: {palabras}.'
export const ALERTA_NOTA_RESPONDIDO = 'Se mandó la respuesta automática.'
export const ALERTA_NOTA_YA_RESPONDIDO = 'Ya tuvo respuesta automática en las últimas 24 h: respondé a mano.'
export const ALERTA_NOTA_APAGADA = 'La respuesta automática está apagada: respondé a mano.'
export const ALERTA_NOTA_FALLO = 'No se pudo mandar la respuesta automática: respondé a mano.'

// ── 3. Avisos de publicación ────────────────────────────────────────────────
export const AVISO_ERROR_PROGRAMADO_TITULO = 'No se pudo publicar en Instagram: {titulo}'
export const AVISO_ERROR_PROGRAMADO_MENSAJE =
  '{error} Corregilo y guardá el contenido: se vuelve a intentar en la próxima corrida.'
export const AVISO_RECONECTAR_TITULO = 'Reconectá Instagram en MR System'
export const AVISO_RECONECTAR_MENSAJE =
  'La conexión con la cuenta {cuenta} dejó de funcionar o está por vencer. Entrá a Contenidos y tocá «Conectar Instagram».'

// ── 4. Errores que ve el equipo ─────────────────────────────────────────────
export const ERROR_SIN_MEDIA = 'Instagram necesita una imagen o un video.'
export const ERROR_SIN_CONEXION = 'No hay una cuenta de Instagram conectada en MR System. Un director tiene que tocar «Conectar Instagram».'
export const ERROR_CONEXION_VENCIDA = 'La conexión con Instagram venció. Reconectá Instagram en MR System.'

export function completar(plantilla: string, valores: Record<string, string>): string {
  return plantilla.replace(/\{(\w+)\}/g, (m, k: string) => (k in valores ? valores[k] : m))
}
