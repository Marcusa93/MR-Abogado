// Edge function: estadisticas-web
//
// Números agregados de las consultas que llegaron por el sitio público, para el
// vigía del sitio (repo webabogado-produccion). Solo conteos: ningún dato de
// personas.
//
// Server-to-server, sin CORS. Auth: header `x-ingesta-secret` igual a
// WEB_INGEST_SECRET (el mismo de ingesta-web). Deploy con --no-verify-jwt
// (registrada en supabase/config.toml).
//
// GET ?desde=2026-11-01&hasta=2026-11-30
//   Fechas ISO. Una fecha sola (AAAA-MM-DD) es el día entero en hora de
//   Argentina: `hasta` lo incluye. Con hora (2026-11-01T00:00:00Z), `hasta` no
//   se incluye. Rango máximo: 400 días.
//   → {
//       ok: true,
//       desde, hasta,                                   // ISO, [desde, hasta)
//       total:           { consultas, convertidas },
//       por_canal:       [{ canal: 'web' | 'turno', consultas, convertidas }],
//       por_fuente:      [{ fuente: string | null, consultas, convertidas }],  // null = sin atribución
//       por_tipo_asunto: [{ tipo_asunto, consultas, convertidas }],
//     }
//
// Cuenta las consultas de canal 'web' (formulario) y 'turno' (Cal.com) creadas
// en el rango, por consultas.origen_web->>'fuente' y por tipo_asunto.
// "Convertida" = pasó a expediente: consultas.convertida_expediente_id (FK a
// expedientes, se completa al convertir) o estado 'convertida'.
//
// Montos de honorarios: no se informan. presupuestos.estado
// (presentado/aceptado) no se actualiza desde la app (todas las filas están en
// 'borrador'), honorarios_calculados mezcla montos fijos con estimaciones de
// cuota litis y cotizaciones.precio_conjunto puede reemplazar la suma.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { secretoIgual } from '../_shared/secreto.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const INGESTA_SECRET = Deno.env.get('WEB_INGEST_SECRET') ?? ''

const CANALES = ['web', 'turno']
const MAX_DIAS = 400
const PAGINA = 1000

// Server-to-server: sin encabezados CORS (ningún navegador tiene que leer esto).
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

/** Una fecha sola es el día entero en Argentina (UTC-3, sin horario de verano). */
function limite(v: string | null, esHasta: boolean): Date | null {
  const s = (v ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00-03:00`)
    if (Number.isNaN(d.getTime())) return null
    if (esHasta) d.setUTCDate(d.getUTCDate() + 1)
    return d
  }
  if (!/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})?$/.test(s)) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

interface Fila {
  canal: string
  tipo_asunto: string
  estado: string
  convertida_expediente_id: string | null
  origen_web: { fuente?: unknown } | null
}

interface Grupo { consultas: number; convertidas: number }

function sumar(m: Map<string | null, Grupo>, clave: string | null, convertida: boolean) {
  const g = m.get(clave) ?? { consultas: 0, convertidas: 0 }
  g.consultas++
  if (convertida) g.convertidas++
  m.set(clave, g)
}

function lista<K extends string>(m: Map<string | null, Grupo>, nombre: K) {
  return [...m]
    .sort((a, b) => b[1].consultas - a[1].consultas || String(a[0]).localeCompare(String(b[0])))
    .map(([clave, g]) => ({ [nombre]: clave, ...g }) as Record<K, string | null> & Grupo)
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return json({ error: 'Método no permitido' }, 405)
  if (!secretoIgual(req.headers.get('x-ingesta-secret'), INGESTA_SECRET)) return json({ error: 'No autorizado' }, 401)

  const params = new URL(req.url).searchParams
  const desde = limite(params.get('desde'), false)
  const hasta = limite(params.get('hasta'), true)
  if (!desde || !hasta) return json({ error: 'desde y hasta tienen que ser fechas ISO (AAAA-MM-DD)' }, 400)
  if (desde >= hasta) return json({ error: 'desde tiene que ser anterior a hasta' }, 400)
  if (hasta.getTime() - desde.getTime() > MAX_DIAS * 24 * 60 * 60 * 1000) {
    return json({ error: `El rango no puede superar ${MAX_DIAS} días` }, 400)
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  try {
    const filas: Fila[] = []
    for (let i = 0; ; i += PAGINA) {
      const { data, error } = await admin.from('consultas')
        .select('canal, tipo_asunto, estado, convertida_expediente_id, origen_web')
        .in('canal', CANALES)
        .gte('created_at', desde.toISOString())
        .lt('created_at', hasta.toISOString())
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(i, i + PAGINA - 1)
      if (error) throw error
      filas.push(...((data ?? []) as Fila[]))
      if (!data || data.length < PAGINA) break
    }

    const porCanal = new Map<string | null, Grupo>()
    const porFuente = new Map<string | null, Grupo>()
    const porTipo = new Map<string | null, Grupo>()
    let convertidas = 0
    for (const f of filas) {
      const conv = !!f.convertida_expediente_id || f.estado === 'convertida'
      if (conv) convertidas++
      const raw = f.origen_web?.fuente
      const fuente = typeof raw === 'string' && raw.trim() ? raw.trim() : null
      sumar(porCanal, f.canal, conv)
      sumar(porFuente, fuente, conv)
      sumar(porTipo, f.tipo_asunto, conv)
    }

    console.log(`[estadisticas-web] ${desde.toISOString()}..${hasta.toISOString()} → ${filas.length} consultas`)
    return json({
      ok: true,
      desde: desde.toISOString(),
      hasta: hasta.toISOString(),
      total: { consultas: filas.length, convertidas },
      por_canal: lista(porCanal, 'canal'),
      por_fuente: lista(porFuente, 'fuente'),
      por_tipo_asunto: lista(porTipo, 'tipo_asunto'),
    })
  } catch (e) {
    console.error('[estadisticas-web] error:', e instanceof Error ? e.message : e)
    return json({ error: 'Error interno' }, 500)
  }
})
