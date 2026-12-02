// Notas publicadas para la web (marcorossi.com.ar/notas). Lectura pública, solo GET.
//
//   GET /functions/v1/web-notas-publicas            → { notas: [...] } (sin el cuerpo)
//   GET /functions/v1/web-notas-publicas?slug=xxx   → { nota: {...} } (con el cuerpo en Markdown) o 404
//   GET /functions/v1/web-notas-publicas?guias=1    → { guias: [...] } (guías para descargar, sin las páginas)
//   GET /functions/v1/web-notas-publicas?guia=xxx   → { guia: {...} } con las páginas, las imágenes y el PDF, o 404
//     (formato de las páginas: _shared/guias-core.ts; imágenes y PDF en el bucket público web-guias)
//
// Solo devuelve estado = 'publicada'. Sin JWT (registrada en supabase/config.toml).
// La consulta el servidor de la web (sin CORS: no es para el navegador). No expone nada del sistema.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CAMPOS_LISTA = 'slug, titulo, bajada, area, meta_title, meta_description, publicada_at, updated_at'
const CAMPOS_NOTA = `${CAMPOS_LISTA}, cuerpo, faqs, fuentes`
const CAMPOS_GUIA_LISTA = 'slug, titulo, bajada, publico, area, palabra_clave, meta_title, meta_description, publicada_at, updated_at, imagenes'
const CAMPOS_GUIA = `${CAMPOS_GUIA_LISTA}, para_quien, paginas, fuentes, pdf_path`

const publica = (ruta: string) =>
  `${(Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')}/storage/v1/object/public/web-guias/${ruta}`

type FilaGuia = Record<string, unknown> & { imagenes?: string[]; pdf_path?: string | null }

function resumenGuia(g: FilaGuia) {
  const { imagenes, pdf_path: _pdf, paginas: _p, para_quien: _q, fuentes: _f, ...resto } = g
  return { ...resto, portada_url: imagenes?.[0] ? publica(imagenes[0]) : null }
}

function guiaCompleta(g: FilaGuia) {
  const { imagenes, pdf_path, ...resto } = g
  // La última imagen es la del anuncio de Instagram: en la web no va.
  const paginas = (imagenes ?? []).slice(0, -1).map(publica)
  return { ...resto, portada_url: paginas[0] ?? null, imagenes: paginas, pdf_url: pdf_path ? publica(pdf_path) : null }
}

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
    const params = new URL(req.url).searchParams
    const guia = params.get('guia')
    if (guia) {
      if (!/^[a-z0-9-]{1,80}$/.test(guia)) return respuesta({ error: 'slug inválido' }, 400)
      const { data } = await admin.from('web_guias').select(CAMPOS_GUIA).eq('slug', guia).eq('estado', 'publicada').maybeSingle()
      return data ? respuesta({ guia: guiaCompleta(data as FilaGuia) }) : respuesta({ error: 'No existe' }, 404)
    }
    if (params.has('guias')) {
      const { data, error } = await admin.from('web_guias').select(CAMPOS_GUIA_LISTA).eq('estado', 'publicada')
        .order('publicada_at', { ascending: false }).limit(200)
      if (error) throw error
      return respuesta({ guias: ((data ?? []) as FilaGuia[]).map(resumenGuia) })
    }
    const slug = params.get('slug')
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
