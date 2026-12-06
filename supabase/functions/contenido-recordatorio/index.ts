// ─────────────────────────────────────────────────────────────────────────────
// Edge function: contenido-recordatorio
//
// Invocada por pg_cron todos los días a las 12:00 UTC (9:00 Argentina).
// Busca contenidos con publicar_el = hoy y estado = 'aprobado'.
// → Notificación push/email interna a creador y asignado.
// → Mensaje de Telegram a Marco con la lista de lo que hay que publicar hoy.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { avisar, codigo } from '../_shared/avisos.ts'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
  })
}

const CATEGORIA_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  twitter: 'X / Twitter',
  newsletter: 'Newsletter',
  email_cliente: 'Email a cliente',
  whatsapp_difusion: 'WhatsApp difusión',
  blog: 'Blog',
  video_guion: 'Guion video',
  otro: 'Contenido',
}

interface ContenidoRow {
  id: string
  titulo: string
  categoria: string
  created_by: string
  asignado_a: string | null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })

  const cronSecret = Deno.env.get('CRON_SECRET')
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) {
    return json({ error: 'No autorizado' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
  const marcoChatId = Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? ''
  const admin = createClient(supabaseUrl, serviceKey)

  const today = new Date().toISOString().slice(0, 10)

  const { data: contenidos, error } = await admin
    .from('contenidos')
    .select('id, titulo, categoria, created_by, asignado_a')
    .eq('publicar_el', today)
    .eq('estado', 'aprobado')
    .is('deleted_at', null)

  if (error) return json({ error: error.message }, 500)
  if (!contenidos?.length) return json({ sent: 0, skipped: 'sin_contenidos_hoy' })

  // Push interno a creador y asignado
  let sent = 0
  for (const c of contenidos as ContenidoRow[]) {
    const label = CATEGORIA_LABEL[c.categoria] ?? c.categoria
    const userIds = [...new Set([c.created_by, c.asignado_a].filter((id): id is string => !!id))]
    for (const userId of userIds) {
      try {
        const res = await fetch(`${supabaseUrl}/functions/v1/dispatch-alert-notification`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}` },
          body: JSON.stringify({
            tipo: 'CONTENIDO_PROGRAMADO',
            usuario_id: userId,
            titulo: `Publicar hoy: ${c.titulo}`,
            mensaje: `Tenés un contenido de ${label} aprobado programado para hoy.`,
            url: '/contenidos',
          }),
        })
        if (res.ok) sent++
      } catch (e) {
        console.error('dispatch failed for contenido', c.id, e)
      }
    }
  }

  // A Marco por el bot de contenidos, con el formato único (AVISO · Hoy, una línea por pieza con su código).
  if (botToken && marcoChatId) {
    const filas = contenidos as ContenidoRow[]
    const lineas = filas.map((c) => `- ${CATEGORIA_LABEL[c.categoria] ?? c.categoria} · «${c.titulo}» ${codigo(c.id)}`.trim())
    try {
      await avisar({
        tipo: 'aviso', formato: 'hoy', id: filas.length === 1 ? filas[0].id : null,
        estado: `Hoy sale${filas.length === 1 ? '' : 'n'} ${filas.length} pieza${filas.length === 1 ? '' : 's'} aprobada${filas.length === 1 ? '' : 's'}.`,
        lineas: filas.length === 1 ? [] : lineas, titulo: filas.length === 1 ? filas[0].titulo : null,
      }, { admin, sinCosto: true, bot: { token: botToken, chat: Number(marcoChatId) } })
    } catch (e) {
      console.error('Telegram send failed', e)
    }
  }

  return json({ sent, contenidos: contenidos.length })
})
