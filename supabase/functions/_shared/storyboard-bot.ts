// Storyboard de un video antes de producirlo, en el bot de contenidos (telegram-contenido-webhook; 06/12/2026).
//   sb_ok:<id>  Aprobar y producir · sb_cor:<id> Corregir (pide el cambio con force_reply) · sb_no:<id> Descartar
//   Una respuesta (texto o audio) a cualquiera de los mensajes del storyboard es un pedido de cambio: el director
//   rehace el mundo 3D con eso y llega el storyboard nuevo.
// El trabajo lo hace reels-fabrica (actions storyboard_*), llamada con x-cron-secret.

import { transcribeAudio } from './guion-reel-core.ts'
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

interface FilaBot { id: string; contenido_id: string; estado: string; datos: { g?: { titulo?: string } }; telegram_msgs: number[] | null }
const COLS = 'id, contenido_id, estado, datos, telegram_msgs'

async function fila(admin: Admin, id: string): Promise<FilaBot | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await admin.from('video_storyboards').select(COLS).eq('id', id).maybeSingle()
  return data as FilaBot | null
}

const tituloDe = (f: FilaBot) => f.datos?.g?.titulo ?? 'video'

export async function callbackStoryboard(admin: Admin, callbackId: string, chatId: number, messageId: number, accion: string, id: string): Promise<boolean> {
  if (!['sb_ok', 'sb_cor', 'sb_no'].includes(accion)) return false
  const responder = (text?: string) => tg('answerCallbackQuery', { callback_query_id: callbackId, ...(text ? { text } : {}) })
  const sinBotones = () => tg('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } })
  const f = await fila(admin, id)
  const vale = f && (accion === 'sb_ok' ? f.estado === 'esperando' : ['esperando', 'error'].includes(f.estado))
  if (!f || !vale) {
    await responder(f?.estado === 'aprobado' ? 'Ya está aprobado' : f?.estado === 'corrigiendo' ? 'Se está corrigiendo'
      : f?.estado === 'armando' ? 'Se está armando' : f?.estado === 'error' ? 'Ese storyboard no salió: corregilo o descartalo' : 'Ese storyboard ya no está')
    if (f?.estado !== 'error') await sinBotones()
    return true
  }
  const titulo = tituloDe(f)

  if (accion === 'sb_cor') {
    await responder()
    const r = await mandar(chatId, `${cabecera({ tipo: 'storyboard', id: f.contenido_id })}\n«${titulo}»\nDecime qué cambiar (texto o audio), respondiendo a este mensaje. Nombrá el cuadro si podés: «2.1: más cerca de Martín», «en la escena 4, que el abogado le muestre el contrato».`, {
      reply_markup: { force_reply: true, input_field_placeholder: 'Qué cambiar' },
    })
    const mid = (r.result as { message_id?: number } | undefined)?.message_id
    if (mid) await admin.from('video_storyboards').update({ telegram_chat: chatId, telegram_msgs: [...(f.telegram_msgs ?? []), mid].slice(-20) }).eq('id', f.id)
    return true
  }

  if (accion === 'sb_no') {
    const r = await llamar({ action: 'storyboard_descartar', storyboard_id: f.id })
    await responder(r.ok ? 'Descartado' : 'No se pudo')
    if (r.ok) { await sinBotones(); await mandar(chatId, textoHecho(f.contenido_id, `Descartado: «${titulo}». No se gastó en voz ni en render.`)) }
    else await mandar(chatId, textoNoSePudo(f.contenido_id, `Descartar «${titulo}»: ${String(r.datos.error ?? 'sin respuesta')}`))
    return true
  }

  // sb_ok: se produce el mundo aprobado; responde enseguida y sigue en segundo plano.
  await responder('Produciendo…')
  await sinBotones()
  await mandar(chatId, textoHecho(f.contenido_id, `Storyboard aprobado: «${titulo}». Se produce tal cual y te llega acá cuando esté listo.`))
  enSegundoPlano((async () => {
    const r = await llamar({ action: 'storyboard_aprobar', storyboard_id: f.id })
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

/** Una respuesta (texto o audio) a un mensaje del storyboard: el cambio que pide Marco. True si lo atendió. */
export async function mensajeStoryboard(admin: Admin, msg: MsgTg): Promise<boolean> {
  if (!msg.reply_to_message) return false
  const chat = msg.chat.id
  const { data } = await admin.from('video_storyboards').select(COLS)
    .eq('telegram_chat', chat).contains('telegram_msgs', [msg.reply_to_message.message_id]).maybeSingle()
  const f = data as FilaBot | null
  if (!f) return false
  const marco = chatMarco()
  if (marco && chat !== marco) { await mandar(chat, 'Los storyboards son solo para Marco.'); return true }
  if (!['esperando', 'error'].includes(f.estado)) {
    await mandar(chat, f.estado === 'corrigiendo' || f.estado === 'armando' ? 'Ya lo estoy rehaciendo; te llega el storyboard nuevo en unos minutos.'
      : f.estado === 'aprobado' ? 'Ese storyboard ya se aprobó y se está produciendo.' : 'Ese storyboard se descartó.')
    return true
  }
  const texto = (msg.text ?? msg.caption ?? '').trim()
  const audio = msg.voice ?? msg.audio
  if (!texto && !audio) { await mandar(chat, 'Mandame el cambio por escrito o en un audio.'); return true }
  await mandar(chat, 'Recibido. Rehago el storyboard con eso y te llega en unos minutos.')
  enSegundoPlano((async () => {
    try {
      let cambio = texto
      if (audio) {
        const { data: a, mime } = await bajarAudio(audio.file_id)
        const dicho = (await transcribeAudio(a, mime, Deno.env.get('GROQ_API_KEY'), Deno.env.get('OPENAI_API_KEY'))).trim()
        if (!dicho) throw new Error('No entendí el audio. Probá de nuevo o mandámelo por escrito.')
        cambio = [cambio, dicho].filter(Boolean).join('\n\n')
      }
      const r = await llamar({ action: 'storyboard_corregir', storyboard_id: f.id, cambio })
      if (!r.ok) await avisarMarco(textoNoSePudo(f.contenido_id, `Corregir el storyboard: ${String(r.datos.error ?? 'sin respuesta de la fábrica')}`))
    } catch (e) {
      await avisarMarco(textoNoSePudo(f.contenido_id, e instanceof Error ? e.message : String(e)))
    }
  })())
  return true
}
