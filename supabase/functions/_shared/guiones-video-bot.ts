// Guion de un video antes de producirlo, en el bot de contenidos (telegram-contenido-webhook; 06/12/2026).
//   vg_ok:<id>  Aprobar y producir · vg_cor:<id> Corregir (pide el cambio con force_reply)
//   vg_yo:<id>  Editar yo (manda el guion como texto para copiar) · vg_no:<id> Descartar
//   Una respuesta (texto o audio) a cualquiera de esos mensajes es un pedido de cambio: «viejo → nuevo» o el texto
//   entero se aplican a mano; lo demás lo reescribe la IA y vuelve a pasar por el auditor.
// El trabajo lo hace reels-fabrica (actions guion_*), llamada con x-cron-secret. Ver _shared/guion-video.ts.

import { transcribeAudio } from './guion-reel-core.ts'
import { guionComoTexto, type GuionEditable } from './guion-video.ts'
import { type Admin, avisarMarco, chatMarco, tg } from './guias.ts'
import { cabecera, textoHecho, textoNoSePudo } from './aviso-core.ts'

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')

async function llamar(cuerpo: Record<string, unknown>): Promise<{ ok: boolean; datos: Record<string, unknown> }> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/reels-fabrica`, {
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

interface FilaBot { id: string; contenido_id: string; estado: string; guion: GuionEditable; telegram_msgs: number[] | null }

async function fila(admin: Admin, id: string): Promise<FilaBot | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await admin.from('video_guiones').select('id, contenido_id, estado, guion, telegram_msgs').eq('id', id).maybeSingle()
  return data as FilaBot | null
}

/** Anota el mensaje para reconocer la respuesta de Marco. */
async function anotar(admin: Admin, chat: number, r: { result?: unknown }, f: FilaBot) {
  const id = (r.result as { message_id?: number } | undefined)?.message_id
  if (!id) return
  await admin.from('video_guiones').update({ telegram_chat: chat, telegram_msgs: [...(f.telegram_msgs ?? []), id].slice(-20) }).eq('id', f.id)
}

export async function callbackGuionVideo(admin: Admin, callbackId: string, chatId: number, messageId: number, accion: string, id: string): Promise<boolean> {
  if (!['vg_ok', 'vg_cor', 'vg_yo', 'vg_no'].includes(accion)) return false
  const responder = (text?: string) => tg('answerCallbackQuery', { callback_query_id: callbackId, ...(text ? { text } : {}) })
  const sinBotones = () => tg('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } })
  const f = await fila(admin, id)
  if (!f || !['esperando', 'error'].includes(f.estado)) {
    await responder(f?.estado === 'aprobado' ? 'Ya está aprobado' : f?.estado === 'corrigiendo' ? 'Se está corrigiendo' : 'Ese guion ya no está')
    await sinBotones()
    return true
  }
  const titulo = f.guion.titulo

  if (accion === 'vg_cor') {
    await responder()
    const r = await mandar(chatId, `${cabecera({ tipo: 'guion', id: f.contenido_id })}\n«${titulo}»\nDecime qué cambiar (texto o audio), respondiendo a este mensaje. Por ejemplo: «al final, que diga que si Defensa del Consumidor no funciona, iniciamos un juicio por daños y perjuicios».`, {
      reply_markup: { force_reply: true, input_field_placeholder: 'Qué cambiar' },
    })
    await anotar(admin, chatId, r, f)
    return true
  }

  if (accion === 'vg_yo') {
    await responder()
    const r = await mandar(chatId, `${cabecera({ tipo: 'guion', id: f.contenido_id })}\nCopialo, corregilo y respondé a este mensaje con el texto entero (o solo con «viejo → nuevo», uno por línea):\n\n${guionComoTexto(f.guion)}`, {
      reply_markup: { force_reply: true, input_field_placeholder: 'Guion corregido' },
    })
    await anotar(admin, chatId, r, f)
    return true
  }

  if (accion === 'vg_no') {
    const r = await llamar({ action: 'guion_descartar', guion_id: f.id })
    await responder(r.ok ? 'Descartado' : 'No se pudo')
    if (r.ok) { await sinBotones(); await mandar(chatId, textoHecho(f.contenido_id, `Descartado: «${titulo}». No se gastó en voz ni video.`)) }
    else await mandar(chatId, textoNoSePudo(f.contenido_id, `Descartar «${titulo}»: ${String(r.datos.error ?? 'sin respuesta')}`))
    return true
  }

  // vg_ok: la producción tarda; responde enseguida y sigue en segundo plano.
  await responder('Produciendo…')
  await sinBotones()
  await mandar(chatId, textoHecho(f.contenido_id, `Aprobado: «${titulo}». Se produce y te llega acá cuando esté listo.`))
  enSegundoPlano((async () => {
    const r = await llamar({ action: 'guion_aprobar', guion_id: f.id })
    if (!r.ok) await avisarMarco(textoNoSePudo(f.contenido_id, `Producir «${titulo}»: ${String(r.datos.error ?? 'sin respuesta')}`))
  })())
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

/** Una respuesta (texto o audio) a un mensaje de un guion: el cambio que pide Marco. True si lo atendió. */
export async function mensajeGuionVideo(admin: Admin, msg: MsgTg): Promise<boolean> {
  if (!msg.reply_to_message) return false
  const chat = msg.chat.id
  const { data } = await admin.from('video_guiones').select('id, contenido_id, estado, guion, telegram_msgs')
    .eq('telegram_chat', chat).contains('telegram_msgs', [msg.reply_to_message.message_id]).maybeSingle()
  const f = data as FilaBot | null
  if (!f) return false
  const marco = chatMarco()
  if (marco && chat !== marco) { await mandar(chat, 'Los guiones son solo para Marco.'); return true }
  if (!['esperando', 'error'].includes(f.estado)) {
    await mandar(chat, f.estado === 'corrigiendo' ? 'Ya lo estoy corrigiendo; te llega la versión nueva en un momento.'
      : f.estado === 'aprobado' ? 'Ese guion ya se aprobó y se está produciendo.' : 'Ese guion se descartó.')
    return true
  }
  const texto = (msg.text ?? msg.caption ?? '').trim()
  const audio = msg.voice ?? msg.audio
  if (!texto && !audio) { await mandar(chat, 'Mandame el cambio por escrito o en un audio.'); return true }
  await mandar(chat, 'Recibido. Te mando la versión nueva del guion en un momento.')
  enSegundoPlano((async () => {
    try {
      let cambio = texto
      if (audio) {
        const { data: a, mime } = await bajarAudio(audio.file_id)
        const dicho = (await transcribeAudio(a, mime, Deno.env.get('GROQ_API_KEY'), Deno.env.get('OPENAI_API_KEY'))).trim()
        if (!dicho) throw new Error('No entendí el audio. Probá de nuevo o mandámelo por escrito.')
        cambio = [cambio, dicho].filter(Boolean).join('\n\n')
      }
      const r = await llamar({ action: 'guion_corregir', guion_id: f.id, cambio })
      // Si falla la IA, reels-fabrica ya avisa con el motivo; acá solo lo que no llegó a contestar.
      if (!r.ok && r.datos.error && /no encontré|ya no espera|decime/i.test(String(r.datos.error))) {
        await avisarMarco(textoNoSePudo(f.contenido_id, String(r.datos.error)))
      } else if (!r.ok && !r.datos.error) {
        await avisarMarco(textoNoSePudo(f.contenido_id, 'Corregir el guion: sin respuesta de la fábrica'))
      }
    } catch (e) {
      await avisarMarco(textoNoSePudo(f.contenido_id, `Corregir el guion: ${e instanceof Error ? e.message : e}`))
    }
  })())
  return true
}
