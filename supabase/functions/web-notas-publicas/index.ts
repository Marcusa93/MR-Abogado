// Notas publicadas para la web (marcorossi.com.ar/notas). Lectura pública, solo GET.
//
//   GET /functions/v1/web-notas-publicas            → { notas: [...] } (sin el cuerpo)
//   GET /functions/v1/web-notas-publicas?slug=xxx   → { nota: {...} } (con el cuerpo en Markdown) o 404
//
// Solo devuelve estado = 'publicada'. Sin JWT (registrada en supabase/config.toml).
// La consulta el servidor de la web (sin CORS: no es para el navegador). No expone nada del sistema.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CAMPOS_LISTA = 'slug, titulo, bajada, area, meta_title, meta_description, publicada_at, updated_at'
const CAMPOS_NOTA = `${CAMPOS_LISTA}, cuerpo, faqs, fuentes`

function respuesta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Lo consulta el servidor de la web (no el navegador): sin CORS. Se cachea 5 minutos.
      'Cache-Control': 'public, max-age=300',
    },
  })
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return respuesta({ error: 'Solo GET' }, 405)
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const slug = new URL(req.url).searchParams.get('slug')
    if (slug) {
      if (!/^[a-z0-9-]{1,80}$/.test(slug)) return respuesta({ error: 'slug inválido' }, 400)
      const { data } = await admin.from('web_notas').select(CAMPOS_NOTA).eq('slug', slug).eq('estado', 'publicada').maybeSingle()
      return data ? respuesta({ nota: data }) : respuesta({ error: 'No existe' }, 404)
    }
    const { data, error } = await admin.from('web_notas').select(CAMPOS_LISTA).eq('estado', 'publicada')
      .order('publicada_at', { ascending: false }).limit(200)
    if (error) throw error
    return respuesta({ notas: data ?? [] })
  } catch (err) {
    console.error('[web-notas-publicas]', err)
    return respuesta({ error: 'error interno' }, 500)
  }
})
