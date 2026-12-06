/**
 * Prueba del capítulo del alquiler (06/12/2026): el mundo que armó el director en producción, otra vez por la
 * validación, con lo nuevo (el celular cuando llega el WhatsApp, el papel apoyado y a tamaño real, el plano detalle).
 * Uso (desde frontend/): npx tsx ../vps/escenas-3d/benchmark/alquiler.mts <carpeta> [mundo.json]  → parte-1.json, parte-2.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { validarEscenario3d } from '../../../supabase/functions/_shared/escenas3d-core.ts'

const carpeta = process.argv[2] ?? '.'
const LOC = [
  'Un viernes, a Martín le llegó un WhatsApp inesperado. La inmobiliaria le avisa que el alquiler sube más de lo pactado en su contrato.',
  'Para eso le piden que firme un papel de conformidad. Martín duda: no sabe si está obligado a firmar ni qué dice su contrato.',
  'Esa noche no firma nada. Se queda en la mesa de la cocina, sin saber qué hacer, porque no quiere quedar mal con nadie.',
  'El lunes, Martín va al estudio y le lleva toda la documentación. El abogado analiza su caso y le indica que pida el aumento por escrito.',
  'El abogado le explica que nada de las condiciones iniciales puede modificarse de un solo lado. Martín puede negarse a firmar.',
  'Eso sí, el abogado le recomienda el diálogo. Martín sale del estudio con el contrato en la mano, más tranquilo.',
  'Si te pasa algo parecido a Martín, hacé tu primera consulta, virtual y sin cargo, con un diagnóstico de tu caso. Y seguí la cuenta para ver el próximo caso de Martín.',
]
// Otro mundo producido (ej. ultimo-mundo.json de la VPS) como tercer argumento.
const prod = JSON.parse(readFileSync(process.argv[3] ?? new URL('./alquiler-mundo.json', import.meta.url), 'utf8'))
// Lo que mandó el director, sin los cortes que agregó la validación de entonces.
const crudo = { partes: prod.partes.map((p: { tomas: { camara: Record<string, unknown> }[] }) => ({
  ...p, tomas: p.tomas.map((t) => { const { cortes: _c, ...camara } = t.camara; return { ...t, camara } }),
})) }
const m = validarEscenario3d(crudo, LOC)!
const partes = (m as unknown as { partes?: unknown[] }).partes ?? [m]
partes.forEach((p, i) => writeFileSync(join(carpeta, `parte-${i + 1}.json`), JSON.stringify(p)))
for (const [i, p] of (partes as { tomas: { acciones: { accion: string }[]; grafico?: { mensaje?: unknown }; camara: { cortes?: unknown[] } }[]; objetos: { tipo: string; id?: string; x: number; y: number; z?: number }[] }[]).entries()) {
  console.log(`parte ${i + 1}:`, p.objetos.filter((o) => o.tipo === 'documento' || o.tipo === 'papeles').map((o) => `${o.id} ${o.x},${o.y} z=${o.z ?? '-'}`).join(' | '))
  p.tomas.forEach((t, k) => console.log(`  toma ${k + 1}: ${t.acciones.map((a) => a.accion).join(',')} cortes=${t.camara.cortes?.length ?? 0}${t.grafico?.mensaje ? ' MENSAJE ' + JSON.stringify(t.grafico.mensaje) : ''}`))
}
