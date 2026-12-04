// Música de las piezas: la pista del banco del estudio (banco_medios tipo 'musica', contenidos-media/banco/) que
// corresponde al universo (universos.ts, ordenarPistas), con un link firmado para la fábrica de la VPS, que la mezcla
// debajo de la voz. Sin pistas en el banco, la pieza sale sin música (como hasta diciembre de 2026).

// deno-lint-ignore-file no-explicit-any
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { musicaDe, ordenarPistas, type IdUniverso, type PistaBanco } from './universos.ts'

type Admin = SupabaseClient<any, any, any>

/** Música para una pieza del universo, o null. Anota el uso. El link dura 8 h (las animaciones esperan hasta 15 min). */
export async function elegirMusica(admin: Admin, universo: IdUniverso): Promise<{ url: string; volumen: number; id: string } | null> {
  if (Deno.env.get('MUSICA_PIEZAS') === 'no') return null
  const { data, error } = await admin.from('banco_medios').select('id, ruta, etiquetas, usos, ultimo_uso')
    .eq('tipo', 'musica').eq('estado', 'listo').eq('apto', true).is('deleted_at', null).limit(200)
  if (error || !data?.length) return null
  const [pista] = ordenarPistas(data as PistaBanco[], universo)
  if (!pista) return null
  const { data: firma } = await admin.storage.from('contenidos-media').createSignedUrl(pista.ruta, 8 * 3600)
  if (!firma?.signedUrl) return null
  await admin.from('banco_medios').update({ usos: pista.usos + 1, ultimo_uso: new Date().toISOString() }).eq('id', pista.id)
  return { url: firma.signedUrl, volumen: musicaDe(universo).volumen, id: pista.id }
}
