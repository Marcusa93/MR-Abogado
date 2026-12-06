// Avisos de Contenidos con el formato único (aviso-core.ts): costo de la pieza, push a Marco y envío por el bot de
// contenidos. Toda función que le avisa algo a Marco sobre Contenidos pasa por acá.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { type Aviso, type BotonTg, botonVer, llevaPush, pushDeAviso, textoAviso } from './aviso-core.ts'

export * from './aviso-core.ts'

export const APP_URL = (Deno.env.get('APP_URL') ?? 'https://app.marcorossi.com.ar').replace(/\/$/, '')

// deno-lint-ignore no-explicit-any
type Admin = any

function adminPorDefecto(): Admin | null {
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  return url && key ? createClient(url, key) : null
}

/** Lo que costó una pieza hasta ahora (null si no tiene nada registrado). */
export async function costoPieza(admin: Admin, id?: string | null): Promise<number | null> {
  if (!id) return null
  const { data } = await admin.from('llm_costos').select('costo_usd').eq('contenido_id', id).limit(500)
  const total = ((data ?? []) as { costo_usd: number | null }[]).reduce((s, r) => s + (Number(r.costo_usd) || 0), 0)
  return total > 0 ? total : null
}

/** Push a Marco (quien administra la caja, o PUSH_MARCO_USER_ID). Nunca corta el flujo si falla. */
export async function pushMarco(admin: Admin, payload: { title: string; body: string; url: string; tag: string }): Promise<void> {
  try {
    let uid = Deno.env.get('PUSH_MARCO_USER_ID') ?? ''
    if (!uid) {
      const { data } = await admin.from('profiles').select('id').eq('caja_admin', true).eq('activo', true).limit(1).maybeSingle()
      uid = (data as { id?: string } | null)?.id ?? ''
    }
    if (!uid) return
    await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-push-notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` },
      body: JSON.stringify({ user_ids: [uid], payload }),
    })
  } catch (e) {
    console.error('[avisos] push', e)
  }
}

export function botContenidos(): { token: string; chat: number } | null {
  const chat = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '')
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  return chat && token ? { token, chat } : null
}

export interface OpcionesAviso {
  /** Botones de acción (sin «Ver en Contenidos»: se agrega solo al final). */
  botones?: BotonTg[][]
  /** Sin el botón «Ver en Contenidos». */
  sinVer?: boolean
  /** Espera el OK de Marco: además de Telegram, va por push. */
  esperaOk?: boolean
  /** Video o fotos de la pieza. */
  medio?: { video?: string; fotos?: string[] }
  /** Si no se pasa, se busca el costo de la pieza (cuando hay id). */
  sinCosto?: boolean
  admin?: Admin
  /** Otro chat u otro bot (por defecto, el bot de contenidos a Marco). */
  bot?: { token: string; chat: number } | null
}

/** Teclado con el formato único: los botones de acción y, al final, «Ver en Contenidos». */
export function teclado(id: string | null | undefined, botones: BotonTg[][] = [], sinVer = false): BotonTg[][] {
  return sinVer ? botones : [...botones, [botonVer(APP_URL, id)]]
}

async function tg(token: string, metodo: string, cuerpo: unknown): Promise<{ ok: boolean; message_id?: number }> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
    })
    const j = await r.json().catch(() => ({})) as { ok?: boolean; result?: { message_id?: number } | { message_id?: number }[] }
    const res = Array.isArray(j.result) ? j.result[0] : j.result
    return { ok: r.ok && j.ok !== false, message_id: res?.message_id }
  } catch {
    return { ok: false }
  }
}

/**
 * Manda un aviso con el formato único por el bot de contenidos (con el video o las fotos si los hay) y, si espera el OK
 * de Marco o es un error, también por push. Devuelve el id del mensaje de Telegram (para editarlo después).
 */
export async function avisar(a: Aviso, o: OpcionesAviso = {}): Promise<number | null> {
  const admin = o.admin ?? adminPorDefecto()
  if (a.costo === undefined && !o.sinCosto && a.id && admin) a.costo = await costoPieza(admin, a.id).catch(() => null)
  const texto = textoAviso(a)
  const kb = teclado(a.id, o.botones ?? [], o.sinVer)
  const markup = kb.length ? { inline_keyboard: kb } : undefined
  const bot = o.bot === undefined ? botContenidos() : o.bot
  let mid: number | null = null
  if (bot) {
    const { token, chat } = bot
    const m = o.medio ?? {}
    let r: { ok: boolean; message_id?: number } = { ok: false }
    if (m.video) {
      r = await tg(token, 'sendVideo', { chat_id: chat, video: m.video, caption: texto.slice(0, 1024), supports_streaming: true, reply_markup: markup })
    } else if (m.fotos?.length === 1) {
      r = await tg(token, 'sendPhoto', { chat_id: chat, photo: m.fotos[0], caption: texto.slice(0, 1024), reply_markup: markup })
    } else if (m.fotos && m.fotos.length > 1) {
      // Los álbumes no llevan botones: van en un mensaje aparte con la misma cabecera.
      const album = m.fotos.slice(0, 10).map((url, i) => ({ type: 'photo', media: url, ...(i === 0 ? { caption: texto.slice(0, 1024) } : {}) }))
      if ((await tg(token, 'sendMediaGroup', { chat_id: chat, media: album })).ok) {
        r = await tg(token, 'sendMessage', { chat_id: chat, text: texto.split('\n').slice(0, 2).join('\n'), reply_markup: markup, disable_web_page_preview: true })
      }
    }
    if (!r.ok) r = await tg(token, 'sendMessage', { chat_id: chat, text: texto.slice(0, 4096), reply_markup: markup, disable_web_page_preview: true })
    mid = r.message_id ?? null
  }
  if (admin && llevaPush(a.tipo, !!o.esperaOk)) await pushMarco(admin, pushDeAviso(a, APP_URL))
  return mid
}
