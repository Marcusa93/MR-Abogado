// Pone en cada reel programado la portada que contrasta con la anterior (portadas-core.ts). contenidos.imagen_url es la
// que sale, portada_alt la otra y portada_cara cuál es la de imagen_url. Corre en instagram-programados cada 15 minutos.

import { ahoraEnArgentina, sumarDias } from './instagram.ts'
import { type Cara, caraNatural, elegirCaras, otraCara, type PiezaCara } from './portadas-core.ts'

// deno-lint-ignore no-explicit-any
type Admin = any
const BUCKET = 'contenidos-media'

/** La URL del archivo si está en contenidos-media; null si la fábrica no lo subió. */
export async function urlSiExiste(admin: Admin, supabaseUrl: string, ruta: string): Promise<string | null> {
  const k = ruta.lastIndexOf('/')
  const { data } = await admin.storage.from(BUCKET).list(ruta.slice(0, k), { search: ruta.slice(k + 1), limit: 10 })
  if (!((data ?? []) as { name: string }[]).some((f) => f.name === ruta.slice(k + 1))) return null
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${ruta}`
}

interface Fila {
  id: string; titulo: string; publicar_el: string; publicar_hora: string | null; publicado_at: string | null; estado: string
  instagram_formato: string | null; instagram_media_id: string | null; instagram_container_id: string | null
  instagram_publicando_at: string | null; reel_trabajo_id: string | null; imagen_url: string | null
  portada_alt: string | null; portada_cara: Cara | null
}

export async function ordenarPortadas(admin: Admin): Promise<{ id: string; titulo: string; cara: Cara; cambio: boolean }[]> {
  const desde = sumarDias(ahoraEnArgentina(new Date()).fecha, -14)
  const { data, error } = await admin.from('contenidos')
    .select('id, titulo, publicar_el, publicar_hora, publicado_at, estado, instagram_formato, instagram_media_id, instagram_container_id, instagram_publicando_at, reel_trabajo_id, imagen_url, portada_alt, portada_cara')
    .eq('categoria', 'instagram').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
    .neq('instagram_formato', 'historia').gte('publicar_el', desde).limit(200)
  if (error) throw error
  const filas = (data ?? []) as Fila[]
  if (!filas.length) return []
  const [{ data: caps }, { data: afuera }] = await Promise.all([
    admin.from('contenido_propuestas').select('contenido_id').eq('serie', 'martin').in('contenido_id', filas.map((f) => f.id)),
    // Lo que se subió desde el celular también ocupa un lugar en el perfil (son videos: cuentan como imagen).
    admin.from('redes_publicaciones').select('externo_id, publicado_at').eq('red', 'instagram').is('contenido_id', null)
      .neq('tipo', 'historia').gte('publicado_at', `${desde}T03:00:00Z`).limit(50),
  ])
  const serie = new Set(((caps ?? []) as { contenido_id: string }[]).map((x) => x.contenido_id))
  const lista: { cuando: string; fila: Fila | null; p: PiezaCara }[] = filas.map((f) => {
    const natural = caraNatural({ formato: f.instagram_formato, serie: serie.has(f.id) ? 'martin' : null, deMarco: !!f.reel_trabajo_id })
    const salio = f.estado === 'publicado' || !!f.instagram_media_id || !!f.instagram_container_id || !!f.instagram_publicando_at
    const real = f.publicado_at ? ahoraEnArgentina(new Date(f.publicado_at)) : null
    return {
      cuando: real ? `${real.fecha} ${real.hora}` : `${f.publicar_el.slice(0, 10)} ${(f.publicar_hora ?? '10:00').slice(0, 5)}`,
      fila: f, p: { id: f.id, natural, actual: f.portada_cara ?? natural, puedeCambiar: !salio && !!f.portada_alt && !!f.imagen_url },
    }
  })
  for (const r of (afuera ?? []) as { externo_id: string; publicado_at: string }[]) {
    const t = ahoraEnArgentina(new Date(r.publicado_at))
    lista.push({ cuando: `${t.fecha} ${t.hora}`, fila: null, p: { id: r.externo_id, natural: 'imagen', actual: 'imagen', puedeCambiar: false } })
  }
  lista.sort((a, b) => a.cuando.localeCompare(b.cuando))
  const caras = elegirCaras(lista.map((x) => x.p))
  const out: { id: string; titulo: string; cara: Cara; cambio: boolean }[] = []
  for (const [i, { fila: f, p }] of lista.entries()) {
    if (!f || f.estado !== 'aprobado') continue
    const cambio = p.puedeCambiar && caras[i] !== p.actual
    if (cambio) {
      const { error: e } = await admin.from('contenidos')
        .update({ imagen_url: f.portada_alt, portada_alt: f.imagen_url, portada_cara: otraCara(p.actual) })
        .eq('id', f.id).eq('estado', 'aprobado').eq('imagen_url', f.imagen_url).is('instagram_publicando_at', null)
      if (e) console.error('[portadas]', f.id, e.message)
    }
    out.push({ id: f.id, titulo: f.titulo, cara: caras[i], cambio })
  }
  return out
}
