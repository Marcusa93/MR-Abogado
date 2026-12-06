// Guías para descargar: lo que necesita Deno (Storage, la fábrica de la VPS, el PDF y el bot de contenidos).
// El formato, la validación y los textos están en guias-core.ts (sin Deno, con tests). Lo usan web-notas
// (modos guia_*) y telegram-contenido-webhook (callbacks gu_*).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { PDFDocument } from 'https://esm.sh/pdf-lib@1.17.1'
import { generarImagenIA, tipoImagen } from './ia-imagenes.ts'
import { BUCKET_GUIAS, type Guia, indicesAnuncio, type PaginaGuia, paginasParaDibujar } from './guias-core.ts'
import { APP_URL, type Aviso, pushDeAviso, pushMarco, textoAviso } from './avisos.ts'

// deno-lint-ignore no-explicit-any
export type Admin = SupabaseClient<any, any, any>

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')
const CONTENIDOS_DEFAULT = 'https://vps.marcorossi.com.ar/contenidos'
const TG = 'https://api.telegram.org'

export interface FilaGuia {
  id: string
  slug: string
  titulo: string
  bajada: string | null
  publico: 'clientes' | 'colegas'
  area: string | null
  palabra_clave: string
  para_quien: string | null
  paginas: PaginaGuia[]
  caption_anuncio: string | null
  prompt_imagen: string | null
  fuentes: { norma: string; articulo: string | null }[]
  alertas: string[]
  estado: string
  imagenes: string[]
  /** Las páginas de la versión que se está dibujando (pasan a `imagenes` cuando la fábrica termina). */
  imagenes_nuevas: string[]
  pdf_path: string | null
  trabajo: string | null
  contenido_id: string | null
  updated_at: string
  created_by: string | null
}

export const urlPublica = (ruta: string) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET_GUIAS}/${ruta}`

/** La fila como Guia (para dibujarla). */
export function guiaDeFila(f: FilaGuia): Guia {
  return {
    titulo: f.titulo, slug: f.slug, bajada: f.bajada ?? '', publico: f.publico, area: f.area, palabra_clave: f.palabra_clave,
    para_quien: f.para_quien ?? '', paginas: f.paginas, caption_anuncio: f.caption_anuncio ?? '', prompt_imagen: f.prompt_imagen ?? '',
    meta_title: f.titulo, meta_description: f.bajada ?? '', fuentes: f.fuentes ?? [], dudas: [],
  }
}

/**
 * Pide a la fábrica las páginas de la guía (con un dibujo de portada si se puede). Las páginas quedan en
 * web-guias/<id>/v<n>/pagina-NN.jpg (cada versión en su carpeta: Telegram y la web cachean por URL).
 */
export async function dibujarGuia(admin: Admin, f: FilaGuia, estiloVisual?: string): Promise<{ trabajo: string; paginas: number }> {
  const token = Deno.env.get('FABRICA_REELS_TOKEN')
  const secretoAviso = Deno.env.get('FABRICA_REELS_CALLBACK_SECRET')
  if (!token || !secretoAviso) throw new Error('Falta la configuración de la fábrica (FABRICA_REELS_TOKEN)')
  const version = Date.now().toString(36)
  const base = `${f.id}/${version}`

  // Dibujo de la portada: si no sale, la portada va con el fondo de la marca.
  let fondoUrl: string | undefined
  try {
    const img = await generarImagenIA(f.prompt_imagen || 'legal documents on a desk', 'ilustrado', estiloVisual ?? 'plano')
    if (img) {
      const { mime, ext } = tipoImagen(img.bytes)
      const ruta = `${base}/fondo.${ext}`
      const { error } = await admin.storage.from(BUCKET_GUIAS).upload(ruta, img.bytes, { contentType: mime, upsert: true })
      if (!error) fondoUrl = urlPublica(ruta)
    }
  } catch (e) {
    console.warn('[guias] sin dibujo de portada:', e instanceof Error ? e.message : e)
  }

  const paginas = paginasParaDibujar(guiaDeFila(f))
  const rutas = paginas.map((_, i) => `${base}/pagina-${String(i + 1).padStart(2, '0')}.jpg`)
  const subidas = await Promise.all(rutas.map(async (r) => {
    const { data, error } = await admin.storage.from(BUCKET_GUIAS).createSignedUploadUrl(r, { upsert: true })
    if (error || !data?.signedUrl) throw new Error(`no pude preparar la subida (${error?.message ?? 'sin URL'})`)
    return data.signedUrl
  }))
  const contenidosUrl = (Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')
  const res = await fetch(`${contenidosUrl}/piezas`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      piezas: [{
        id: f.id, tipo: 'imagenes', plantilla: 'guia',
        comunes: { web: 'marcorossi.com.ar' },
        placas: paginas.map((p, i) => ({ datos: p, subir_a: subidas[i] })),
        ...(fondoUrl ? { fondo_url: fondoUrl, fondo_tipo: 'foto' } : {}),
      }],
      avisar_a: `${SUPABASE_URL}/functions/v1/web-notas`,
      avisar_secreto: secretoAviso,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const r = await res.json().catch(() => ({})) as { trabajo?: string; error?: string }
  if (res.status !== 202 || !r.trabajo) throw new Error(`la fábrica rechazó la guía (${res.status}${r.error ? `: ${r.error}` : ''})`)
  // Una publicada sigue en la web con sus páginas hasta que la fábrica termina las nuevas.
  await admin.from('web_guias').update({
    trabajo: r.trabajo, imagenes_nuevas: rutas, error: null, ...(f.estado === 'publicada' ? {} : { estado: 'armando' }),
  }).eq('id', f.id)
  return { trabajo: r.trabajo, paginas: paginas.length }
}

/** PDF con las páginas de la guía (sin la del anuncio), a la mitad de tamaño: se lee bien y pesa poco. */
export async function armarPdf(admin: Admin, f: FilaGuia): Promise<string> {
  const rutas = f.imagenes.slice(0, -1)
  const pdf = await PDFDocument.create()
  pdf.setTitle(f.titulo)
  pdf.setAuthor('Estudio Jurídico Marco Rossi')
  pdf.setSubject(f.bajada ?? '')
  pdf.setCreator('marcorossi.com.ar')
  for (const ruta of rutas) {
    const { data, error } = await admin.storage.from(BUCKET_GUIAS).download(ruta)
    if (error || !data) throw new Error(`falta la página ${ruta}`)
    const img = await pdf.embedJpg(new Uint8Array(await data.arrayBuffer()))
    const pagina = pdf.addPage([img.width / 2, img.height / 2])
    pagina.drawImage(img, { x: 0, y: 0, width: img.width / 2, height: img.height / 2 })
  }
  const bytes = await pdf.save()
  const carpeta = rutas[0]?.split('/').slice(0, -1).join('/') || f.id
  const ruta = `${carpeta}/${f.slug}.pdf`
  const { error } = await admin.storage.from(BUCKET_GUIAS).upload(ruta, bytes, { contentType: 'application/pdf', upsert: true })
  if (error) throw new Error(`no pude guardar el PDF: ${error.message}`)
  return ruta
}

// ── Telegram (bot de contenidos) ────────────────────────────────────────────

export function chatMarco(): number | null {
  const v = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '')
  return Number.isFinite(v) && v !== 0 ? v : null
}

export async function tg(metodo: string, body: Record<string, unknown>): Promise<{ ok?: boolean; result?: unknown; description?: string }> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!token) return {}
  const r = await fetch(`${TG}/bot${token}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null)
  return (await r?.json().catch(() => ({}))) ?? {}
}

/** Link a Contenidos › Guías y palabras (la pantalla de las guías). */
export const URL_GUIAS = `${APP_URL}/contenidos?tab=guias`

/** Le manda a Marco las páginas (álbum), el PDF y el aviso (formato único) con Publicar / Corregir / Descartar. */
export async function mandarGuiaAMarco(admin: Admin, f: FilaGuia, encabezado = 'Guía para revisar'): Promise<boolean> {
  const chat = chatMarco()
  if (!chat) return false
  const fotos = f.imagenes.slice(0, 10).map((r) => urlPublica(r))
  const ids: number[] = []
  const album = await tg('sendMediaGroup', { chat_id: chat, media: fotos.map((u) => ({ type: 'photo', media: u })) })
  if (Array.isArray(album.result)) for (const m of album.result as { message_id?: number }[]) if (m.message_id) ids.push(m.message_id)
  const dudas = (f.alertas ?? []).filter((a) => a.startsWith('Verificar: ')).map((a) => a.slice(11))
  const g = guiaDeFila(f)
  const enLaWeb = /web/i.test(encabezado)
  const aviso: Aviso = {
    tipo: 'guia', id: f.id, titulo: g.titulo,
    estado: enLaWeb ? 'Corregida: ya está en la web con los cambios' : /corregida/i.test(encabezado) ? 'Corregida: espera tu OK' : 'Espera tu OK',
    lineas: [
      g.bajada,
      `Para ${g.publico === 'colegas' ? 'colegas' : 'clientes'} · ${Math.max(0, f.imagenes.length - 1)} páginas · palabra clave ${g.palabra_clave}`,
      g.fuentes.length ? `Fuentes: ${g.fuentes.map((x) => `${x.norma}${x.articulo ? ` ${x.articulo}` : ''}`).join('; ')}` : 'Sin fuentes de la base del estudio.',
      dudas.length ? `Para verificar:\n- ${dudas.join('\n- ')}` : '',
      'Si la publicás, queda en marcorossi.com.ar/guias y te armo el carrusel que la anuncia. Para corregir, respondé a este mensaje con lo que hay que cambiar.',
    ],
  }
  const texto = textoAviso(aviso).slice(0, 4000)
  const botones = [
    [{ text: 'Publicar', callback_data: `gu_pub:${f.id}` }, { text: 'Corregir', callback_data: `gu_cor:${f.id}` }],
    [{ text: 'Descartar', callback_data: `gu_des:${f.id}` }],
    [...(f.pdf_path ? [{ text: 'Ver el PDF', url: urlPublica(f.pdf_path) }] : []), { text: 'Ver en Contenidos', url: URL_GUIAS }],
  ]
  const msg = await tg('sendMessage', { chat_id: chat, text: texto, disable_web_page_preview: true, reply_markup: { inline_keyboard: botones } })
  const id = (msg.result as { message_id?: number } | undefined)?.message_id
  if (id) ids.push(id)
  if (ids.length) await admin.from('guia_telegram').upsert(ids.map((message_id) => ({ chat_id: chat, message_id, guia_id: f.id })))
  if (!enLaWeb) await pushMarco(admin, { ...pushDeAviso(aviso, APP_URL), url: '/contenidos?tab=guias' })
  return !!id
}

/**
 * La palabra de la guía queda activa en palabras_clave (Contenidos › Palabras clave). Si esa palabra ya manda otra
 * cosa, no se pisa: queda cargada apagada y se avisa.
 */
export async function activarPalabraGuia(admin: Admin, f: Pick<FilaGuia, 'id' | 'palabra_clave' | 'created_by'>): Promise<'activa' | 'ocupada'> {
  const { data: ya } = await admin.from('palabras_clave').select('id, guia_id').eq('clave', f.palabra_clave).eq('activa', true).maybeSingle()
  const actual = ya as { id: string; guia_id: string | null } | null
  if (actual?.guia_id === f.id) return 'activa'
  const { error } = await admin.from('palabras_clave').insert({
    clave: f.palabra_clave, tipo: 'guia', guia_id: f.id, activa: !actual, created_by: f.created_by,
  })
  if (error) console.error('[guias] palabra clave:', error.message)
  return actual ? 'ocupada' : 'activa'
}

/**
 * Error de una guía a Marco, con el formato único (ERROR · #código, la guía y el motivo) y por push. Con `guia`, el
 * aviso lleva su código y su título; sin ella, el texto va entero como detalle.
 */
export async function avisarMarco(texto: string, guia?: { id?: string | null; titulo?: string | null }): Promise<void> {
  const aviso: Aviso = { tipo: 'error', id: guia?.id ?? null, titulo: guia?.titulo ?? null, estado: 'Guía', lineas: [texto] }
  const chat = chatMarco()
  if (chat) {
    await tg('sendMessage', {
      chat_id: chat, text: textoAviso(aviso).slice(0, 4000), disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [[{ text: 'Ver en Contenidos', url: URL_GUIAS }]] },
    })
  }
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (url && key) await pushMarco(createClient(url, key), { ...pushDeAviso(aviso, APP_URL), url: '/contenidos?tab=guias' })
}

/**
 * Publicar: queda en la web y se arma el borrador del carrusel que la anuncia (portada, dos páginas y la del
 * anuncio), listo para programar. Devuelve el id del contenido.
 */
export async function publicarGuia(admin: Admin, f: FilaGuia): Promise<string | null> {
  const { error } = await admin.from('web_guias').update({ estado: 'publicada', publicada_at: new Date().toISOString() }).eq('id', f.id)
  if (error) throw new Error(error.message)
  await activarPalabraGuia(admin, f)
  if (f.contenido_id) return f.contenido_id
  const urls = indicesAnuncio(f.imagenes.length).map((i) => urlPublica(f.imagenes[i]))
  if (!urls.length) return null
  const { data, error: iErr } = await admin.from('contenidos').insert({
    titulo: `Guía: ${f.titulo}`.slice(0, 200),
    categoria: 'instagram',
    estado: 'borrador',
    cuerpo: f.caption_anuncio ?? '',
    notas_internas: `Anuncio de la guía «${f.titulo}» (palabra clave ${f.palabra_clave}). La guía: marcorossi.com.ar/guias/${f.slug}. ` +
      `Para que ManyChat la mande, tiene que existir la automatización con la palabra ${f.palabra_clave}.`,
    created_by: f.created_by,
    reel_estado: 'listo',
    instagram_formato: 'carrusel',
    imagen_url: urls[0],
    imagenes: urls,
  }).select('id').single()
  if (iErr || !data) throw new Error(`no pude crear el anuncio: ${iErr?.message}`)
  const contenidoId = (data as { id: string }).id
  await admin.from('web_guias').update({ contenido_id: contenidoId }).eq('id', f.id)
  return contenidoId
}
