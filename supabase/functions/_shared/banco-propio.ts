// Banco del estudio (tabla banco_medios, archivos en contenidos-media/banco/): videos y fotos propios que la fábrica
// busca antes que el stock. Se usan solo los que están listos, aptos (sin personas reconocibles ni textos legibles,
// según la IA o el equipo) y sin dar de baja. Se pueden repetir: entre varios iguales va primero el menos usado.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import type { FondoStock, TipoFondo } from './stock-orden.ts'

export const BANCO_BUCKET = 'contenidos-media'
export const BANCO_CARPETA = 'banco'

interface FilaBanco {
  id: string; tipo: TipoFondo; ruta: string; miniatura: string | null; nombre: string | null; descripcion: string | null
  etiquetas: string[]; duracion: number | null; ancho: number | null; alto: number | null; ultimo_uso: string | null
}

function urlStorage(ruta: string): string {
  // Mismo formato que urlStorage de reels-core: la app y la publicación saben firmarlo.
  return `${(Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')}/storage/v1/object/public/${BANCO_BUCKET}/${ruta}`
}

function aFondo(f: FilaBanco): FondoStock {
  return {
    proveedor: 'estudio', tipo: f.tipo, id: f.id, url: urlStorage(f.ruta),
    ancho: f.ancho ?? 1080, alto: f.alto ?? 1920, duracion: Number(f.duracion ?? 0),
    miniatura: f.miniatura ? urlStorage(f.miniatura) : urlStorage(f.ruta),
    etiquetas: [...f.etiquetas, ...(f.descripcion ? [f.descripcion] : [])].join(', '),
    autor: 'Banco del estudio', pagina: f.nombre ?? '',
  }
}

/** Medios propios listos y aptos de un tipo, los menos usados primero. */
export async function mediosPropios(admin: SupabaseClient, tipo: TipoFondo): Promise<FondoStock[]> {
  const { data, error } = await admin.from('banco_medios')
    .select('id, tipo, ruta, miniatura, nombre, descripcion, etiquetas, duracion, ancho, alto, ultimo_uso')
    .eq('tipo', tipo).eq('estado', 'listo').eq('apto', true).is('deleted_at', null)
    .order('ultimo_uso', { ascending: true, nullsFirst: true }).limit(500)
  if (error) { console.warn('[banco-propio]', error.message); return [] }
  return ((data ?? []) as FilaBanco[]).map(aFondo)
}

/** Un medio propio por id (fondo ya elegido en una propuesta). */
export async function medioPropio(admin: SupabaseClient, id: string): Promise<FondoStock | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await admin.from('banco_medios')
    .select('id, tipo, ruta, miniatura, nombre, descripcion, etiquetas, duracion, ancho, alto, ultimo_uso')
    .eq('id', id).eq('estado', 'listo').is('deleted_at', null).maybeSingle()
  return data ? aFondo(data as FilaBanco) : null
}

/** La URL que puede bajar la VPS: los medios propios con link firmado (6 h); el stock, tal cual. */
export async function urlParaFabrica(admin: SupabaseClient, f: FondoStock | null | undefined): Promise<string | undefined> {
  if (!f) return undefined
  if (f.proveedor !== 'estudio') return f.url
  const ruta = decodeURIComponent((f.url.split(`/object/public/${BANCO_BUCKET}/`)[1] ?? '').split('?')[0])
  if (!ruta) return undefined
  const { data } = await admin.storage.from(BANCO_BUCKET).createSignedUrl(ruta, 6 * 3600)
  return data?.signedUrl ?? undefined
}

/** Cuenta el uso de un medio propio (para rotar). */
export async function marcarUso(admin: SupabaseClient, f: FondoStock | null | undefined): Promise<void> {
  if (!f || f.proveedor !== 'estudio') return
  const { data } = await admin.from('banco_medios').select('usos').eq('id', f.id).maybeSingle()
  await admin.from('banco_medios').update({
    usos: ((data as { usos?: number } | null)?.usos ?? 0) + 1, ultimo_uso: new Date().toISOString(),
  }).eq('id', f.id)
}

/** Lo que se le pide a la IA que mira la miniatura. */
export const BANCO_ETIQUETAR_SYSTEM = `Mirás un cuadro de un video o una foto que un estudio jurídico de Tucumán (Argentina) subió a su banco propio para usar de fondo en sus publicaciones de Instagram.

Devolvé SOLO un JSON:
{
  "descripcion": "una frase en castellano con lo que se ve",
  "etiquetas_es": ["8 a 15 sustantivos o acciones concretas en castellano: objetos, lugar, acción (documentos, firma, escritorio, tribunal, fachada, calle, manos, computadora, código, biblioteca)"],
  "etiquetas_en": ["lo mismo en inglés"],
  "persona_reconocible": true | false,
  "texto_legible": true | false,
  "motivo": "si alguna de las dos es true, qué se ve (sin nombrar a nadie)"
}

persona_reconocible: true si se ve la cara de alguien de frente o de perfil con nitidez. Manos, espaldas, siluetas o personas lejanas y fuera de foco no cuentan.
texto_legible: true si se lee un texto que puede ser de un caso o de una persona (nombres, números de expediente, DNI, montos, direcciones). Carteles de la calle, títulos de libros o el nombre del estudio no cuentan.`

export interface EtiquetasBanco {
  descripcion: string
  etiquetas: string[]
  apto: boolean
  motivo: string | null
}

/** Valida la respuesta de la IA: etiquetas en minúscula, sin repetir, hasta 30. */
export function leerEtiquetasBanco(crudo: string | null): EtiquetasBanco | null {
  if (!crudo) return null
  try {
    const j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, '')) as Record<string, unknown>
    const lista = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => String(x).toLowerCase().trim()).filter((x) => x && x.length <= 40)
    const etiquetas = [...new Set([...lista(j.etiquetas_es), ...lista(j.etiquetas_en)])].slice(0, 30)
    const persona = j.persona_reconocible === true
    const texto = j.texto_legible === true
    return {
      descripcion: String(j.descripcion ?? '').trim().slice(0, 300),
      etiquetas,
      apto: !persona && !texto,
      motivo: persona || texto
        ? (String(j.motivo ?? '').trim() || (persona ? 'Se ve una persona reconocible.' : 'Se lee un texto que puede ser de un caso.')).slice(0, 300)
        : null,
    }
  } catch {
    return null
  }
}
