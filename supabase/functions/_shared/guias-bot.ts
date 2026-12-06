// Guías para descargar en el bot de contenidos (telegram-contenido-webhook):
//   botones gu_pub (Publicar), gu_cor (Corregir), gu_des (Descartar) del mensaje que manda guias.ts;
//   '/guia <tema>' (con «para colegas» o «para clientes», «clave PALABRA» y «sin preguntas» opcionales) pide una
//   guía nueva: primero llegan las preguntas de la entrevista; la respuesta (texto o audio) a ese mensaje la escribe,
//   y los botones gu_ya (Escribila así) y gu_can (Cancelar) también;
//   una respuesta (texto o audio) a un mensaje de una guía son correcciones.
// Todo el trabajo lo hace web-notas (modos guia_*), llamada con x-cron-secret.

import { transcribeAudio } from './guion-reel-core.ts'
import { normalizarClave } from './guias-core.ts'
import { type Admin, avisarMarco, chatMarco, tg } from './guias.ts'
import { cabecera, textoHecho, textoNoSePudo } from './aviso-core.ts'

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')

async function llamar(fn: string, cuerpo: Record<string, unknown>): Promise<{ ok: boolean; datos: Record<string, unknown> }> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '' },
    body: JSON.stringify(cuerpo),
  }).catch(() => null)
  const datos = (await r?.json().catch(() => ({}))) as Record<string, unknown> ?? {}
  return { ok: !!r?.ok, datos }
}

function enSegundoPlano(p: Promise<unknown>) {
  // deno-lint-ignore no-explicit-any
  const er = (globalThis as any).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(p)
}

const mandar = (chat: number, text: string, extra: Record<string, unknown> = {}) =>
  tg('sendMessage', { chat_id: chat, text: text.slice(0, 4096), disable_web_page_preview: true, ...extra })

async function anotar(admin: Admin, chat: number, r: { result?: unknown }, guiaId: string) {
  const id = (r.result as { message_id?: number } | undefined)?.message_id
  if (id) await admin.from('guia_telegram').upsert({ chat_id: chat, message_id: id, guia_id: guiaId })
}

/** Qué pasó con la palabra de la guía al publicarla (Contenidos › Palabras clave). */
async function textoPalabra(admin: Admin, guiaId: string, clave: string): Promise<string> {
  const { data } = await admin.from('palabras_clave').select('activa').eq('guia_id', guiaId).order('created_at', { ascending: false }).limit(1).maybeSingle()
  return (data as { activa?: boolean } | null)?.activa
    ? `Quien comente ${clave} la recibe por privado. La palabra se prende y se apaga en Contenidos › Palabras clave.`
    : `La palabra ${clave} ya manda otra cosa, así que la dejé apagada para esta guía. Cambiala en Contenidos › Palabras clave.`
}

export async function callbackGuia(admin: Admin, callbackId: string, chatId: number, messageId: number, accion: string, id: string): Promise<boolean> {
  if (!['gu_pub', 'gu_cor', 'gu_des', 'gu_ya', 'gu_can'].includes(accion)) return false
  const responder = (text?: string) => tg('answerCallbackQuery', { callback_query_id: callbackId, ...(text ? { text } : {}) })
  const sinBotones = () => tg('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } })

  // La entrevista: escribirla sin respuestas o cancelarla.
  if (accion === 'gu_ya' || accion === 'gu_can') {
    const r = await llamar('web-notas', { modo: accion === 'gu_ya' ? 'guia_responder' : 'guia_cancelar', entrevista_id: id })
    await sinBotones()
    if (accion === 'gu_can') {
      await responder(r.ok ? 'Cancelada' : 'No se pudo')
      await mandar(chatId, r.ok ? textoHecho(null, 'Guía cancelada') : textoNoSePudo(null, `Cancelar la guía: ${String(r.datos.error ?? 'sin respuesta')}`))
      return true
    }
    await responder(r.ok ? 'La escribo' : 'No se pudo')
    await mandar(chatId, r.ok ? textoHecho(null, 'La escribo así; te llega acá para revisar en unos minutos') : textoNoSePudo(null, `Escribir la guía: ${String(r.datos.error ?? 'sin respuesta')}`))
    return true
  }
  const { data } = await admin.from('web_guias').select('id, titulo, slug, palabra_clave, estado').eq('id', id).maybeSingle()
  const g = data as { id: string; titulo: string; slug: string; palabra_clave: string; estado: string } | null
  if (!g || g.estado === 'descartada') { await responder('Esa guía ya no está'); await sinBotones(); return true }

  if (accion === 'gu_cor') {
    await responder()
    const r = await mandar(chatId, `${cabecera({ tipo: 'guia', id: g.id })}\n«${g.titulo}»\nDecime qué cambiar (texto o audio), respondiendo a este mensaje.`, {
      reply_markup: { force_reply: true, input_field_placeholder: 'Qué cambiar' },
    })
    await anotar(admin, chatId, r, g.id)
    return true
  }

  if (accion === 'gu_des') {
    const r = await llamar('web-notas', { modo: 'guia_descartar', guia_id: g.id })
    await responder(r.ok ? 'Descartada' : 'No se pudo')
    if (r.ok) { await sinBotones(); await mandar(chatId, textoHecho(g.id, `Descartada: «${g.titulo}»`)) }
    else await mandar(chatId, textoNoSePudo(g.id, `Descartar «${g.titulo}»: ${String(r.datos.error ?? 'sin respuesta')}`))
    return true
  }

  // gu_pub
  await responder('Publicando…')
  const r = await llamar('web-notas', { modo: 'guia_publicar', guia_id: g.id })
  if (!r.ok) {
    await mandar(chatId, textoNoSePudo(g.id, `Publicar «${g.titulo}»: ${String(r.datos.error ?? 'sin respuesta')}`))
    return true
  }
  await sinBotones()
  await mandar(chatId, [
    textoHecho(g.id, `Publicada: marcorossi.com.ar/guias/${g.slug}`),
    'Ahora te mando el carrusel que la anuncia para programarlo.',
    await textoPalabra(admin, g.id, g.palabra_clave),
  ].join('\n\n'))
  const contenidoId = r.datos.contenido_id
  if (typeof contenidoId === 'string') await llamar('reels-fabrica', { action: 'avisar_pieza', contenido_id: contenidoId })
  return true
}

async function bajarAudio(fileId: string): Promise<{ data: ArrayBuffer; mime: string }> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
  const f = await tg('getFile', { file_id: fileId })
  const ruta = (f.result as { file_path?: string } | undefined)?.file_path
  if (!ruta) throw new Error('No pude bajar el audio')
  const r = await fetch(`https://api.telegram.org/file/bot${token}/${ruta}`)
  if (!r.ok) throw new Error('No pude bajar el audio')
  return { data: await r.arrayBuffer(), mime: r.headers.get('content-type') ?? 'audio/ogg' }
}

interface MsgTg {
  chat: { id: number }
  text?: string
  caption?: string
  voice?: { file_id: string }
  audio?: { file_id: string }
  reply_to_message?: { message_id: number }
}

/** '/guia …' o una respuesta a un mensaje de una guía. Devuelve true si lo atendió. */
export async function mensajeGuia(admin: Admin, msg: MsgTg): Promise<boolean> {
  const texto = (msg.text ?? msg.caption ?? '').trim()
  const chat = msg.chat.id
  let guiaId: string | null = null
  let entrevista: { id: string; estado: string } | null = null
  if (msg.reply_to_message) {
    const { data } = await admin.from('guia_telegram').select('guia_id')
      .eq('chat_id', chat).eq('message_id', msg.reply_to_message.message_id).maybeSingle()
    guiaId = (data as { guia_id?: string } | null)?.guia_id ?? null
    if (!guiaId) {
      const { data: e } = await admin.from('guia_entrevistas').select('id, estado')
        .eq('telegram_chat', chat).contains('telegram_msgs', [msg.reply_to_message.message_id]).maybeSingle()
      entrevista = e as { id: string; estado: string } | null
    }
  }
  const pedido = /^\/guia(@\w+)?\b/i.test(texto) ? texto.replace(/^\/guia(@\w+)?/i, '').trim() : null
  if (!guiaId && !entrevista && pedido === null) return false

  const marco = chatMarco()
  if (marco && chat !== marco) { await mandar(chat, 'Las guías son solo para Marco.'); return true }

  if (pedido !== null) {
    if (pedido.length < 10) {
      await mandar(chat, 'Contame de qué es la guía. Por ejemplo:\n/guia para colegas cómo incorporar documentos digitales a un juicio, clave DIGITAL')
      return true
    }
    const publico = /\bcolegas?\b|abogad/i.test(pedido) ? 'colegas' : /\bclientes?\b/i.test(pedido) ? 'clientes' : undefined
    const clave = normalizarClave(pedido.match(/\bclave\s+([A-Za-zÁÉÍÓÚÑáéíóúñ0-9]{3,15})\b/i)?.[1])
    const sinPreguntas = /\bsin preguntas\b/i.test(pedido)
    const tema = pedido.replace(/,?\s*\bclave\s+\S+/i, '').replace(/,?\s*\bsin preguntas\b/i, '').trim()
    await mandar(chat, sinPreguntas
      ? 'Armo la guía. Te llega acá para revisar en unos minutos (la IA la escribe y después se dibujan las páginas).'
      : 'Antes de escribirla te hago unas preguntas. Llegan en un momento.')
    enSegundoPlano((async () => {
      const r = await llamar('web-notas', { modo: 'guia_generar', tema, publico, palabra_clave: clave || undefined, sin_preguntas: sinPreguntas })
      if (!r.ok) await avisarMarco(`No pude armar la guía: ${String(r.datos.error ?? 'sin respuesta')}.`)
    })())
    return true
  }

  // Las respuestas a la entrevista (texto o audio): con eso se escribe la guía.
  if (entrevista) {
    if (entrevista.estado !== 'preguntando' && entrevista.estado !== 'error') {
      await mandar(chat, entrevista.estado === 'cancelada' ? 'Esa guía se canceló.' : 'Esa guía ya se está escribiendo. Cuando llegue, corregila respondiendo a su mensaje.')
      return true
    }
    const audioE = msg.voice ?? msg.audio
    if (!texto && !audioE) { await mandar(chat, 'Mandame las respuestas por escrito o en un audio.'); return true }
    await mandar(chat, 'Gracias. La escribo con eso y te llega acá para revisar en unos minutos.')
    enSegundoPlano((async () => {
      try {
        let respuestas = texto
        if (audioE) {
          const { data, mime } = await bajarAudio(audioE.file_id)
          const dicho = (await transcribeAudio(data, mime, Deno.env.get('GROQ_API_KEY'), Deno.env.get('OPENAI_API_KEY'))).trim()
          if (!dicho) throw new Error('No entendí el audio. Probá de nuevo o mandámelo por escrito.')
          respuestas = [respuestas, dicho].filter(Boolean).join('\n\n')
        }
        const r = await llamar('web-notas', { modo: 'guia_responder', entrevista_id: entrevista!.id, respuestas })
        if (!r.ok) throw new Error(String(r.datos.error ?? 'sin respuesta'))
      } catch (e) {
        await avisarMarco(`No pude escribir la guía: ${e instanceof Error ? e.message : e}`)
      }
    })())
    return true
  }

  // Correcciones (texto o audio) a una guía.
  const audio = msg.voice ?? msg.audio
  if (!texto && !audio) { await mandar(chat, 'Mandame las correcciones por escrito o en un audio.'); return true }
  await mandar(chat, 'Recibido. La corrijo y te la mando de nuevo.')
  enSegundoPlano((async () => {
    try {
      let instrucciones = texto
      if (audio) {
        const { data, mime } = await bajarAudio(audio.file_id)
        const dicho = (await transcribeAudio(data, mime, Deno.env.get('GROQ_API_KEY'), Deno.env.get('OPENAI_API_KEY'))).trim()
        if (!dicho) throw new Error('No entendí el audio. Probá de nuevo o mandámelo por escrito.')
        instrucciones = [instrucciones, dicho].filter(Boolean).join('\n\n')
      }
      const r = await llamar('web-notas', { modo: 'guia_corregir', guia_id: guiaId, instrucciones })
      if (!r.ok) throw new Error(String(r.datos.error ?? 'sin respuesta'))
    } catch (e) {
      await avisarMarco(`No pude corregir la guía: ${e instanceof Error ? e.message : e}`, { id: guiaId })
    }
  })())
  return true
}
