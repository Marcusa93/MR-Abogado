/**
 * Prueba de cuerpos (05/12/2026): Martín y la heladera que llegó fallada. La voz nombra la heladera (el director la
 * pone sola), Martín cruza la cocina con la mesa en el medio y en el estudio el abogado está lejos cuando le da la mano.
 * Uso (desde frontend/): npx tsx ../vps/escenas-3d/benchmark/heladera.mts [carpeta] [núcleo]
 */
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [, , carpeta = '.', nucleo = '../../../supabase/functions/_shared/escenas3d-core.ts'] = process.argv
const { segundosDe, validarEscenario3d } = await import(resolve(nucleo))

export const LOCUCIONES = [
  'Martín compró una heladera nueva. A la semana, dejó de enfriar.',
  'Cruza la cocina, agarra la factura y piensa qué puede hacer.',
  'Va al estudio. El abogado lo recibe y le da la mano.',
  'Le explica que la ley de defensa del consumidor le da garantía: puede pedir que la reparen, que se la cambien o que le devuelvan la plata.',
]
const crudo = { partes: [
  { lugar: 'sala', color: 'crema', objetos: [
    { tipo: 'mesa', x: 0, y: 0.3 }, { tipo: 'silla', x: -0.8, y: 0.3, rot: 90 }, { tipo: 'silla', x: 0.8, y: 0.3, rot: -90 },
    { tipo: 'ventana', pared: 'norte', x: -1.4 }, { tipo: 'planta', x: -2.5, y: 2.9 },
    { id: 'martin', tipo: 'persona', x: 1.2, y: 1.9, rot: 180 }, { id: 'factura', tipo: 'documento', x: -2.2, y: -1.6 },
    { tipo: 'mesa', x: -2.2, y: -1.9, rot: 90 },
  ], tomas: [
    { historia: 'Martín abre la heladera que no enfría', camara: { plano: 'medio', sujeto: 'martin' },
      acciones: [{ id: 'martin', accion: 'pensar', en: 0.6, dura: 3 }] },
    { historia: 'Martín cruza la cocina hasta la factura', camara: { plano: 'general', sujeto: 'martin' },
      acciones: [{ id: 'martin', accion: 'mover', hasta: [-1.6, -1.4], en: 0.2, dura: 1.5 }, { id: 'martin', accion: 'pensar', en: 4, dura: 2 }] },
  ] },
  { lugar: 'estudio', color: 'arena', objetos: [
    { tipo: 'escritorio', x: 0.6, y: 1.8 }, { tipo: 'estante', pared: 'norte', x: -1.8 }, { tipo: 'planta', x: 2.6, y: 2.8 },
    { tipo: 'cartel_pared', pared: 'oeste', x: 0, texto: 'ESTUDIO JURIDICO' },
    { id: 'martin', tipo: 'persona', x: -2.2, y: -1.2 }, { id: 'abogado', tipo: 'persona', x: 1.6, y: 1.0 },
  ], tomas: [
    { historia: 'El abogado lo recibe y le da la mano', camara: { plano: 'general', sujeto: 'abogado', con: 'martin' },
      acciones: [{ id: 'abogado', accion: 'dar_la_mano', a: 'martin', en: 0.5, dura: 2 }] },
    { historia: 'El abogado le explica la garantía', camara: { plano: 'medio', sujeto: 'abogado', con: 'martin' },
      acciones: [{ id: 'abogado', accion: 'hablar', a: 'martin', en: 0.3, dura: 5 }, { id: 'martin', accion: 'asentir', en: 4, dura: 2 }] },
  ] },
] }

const m = validarEscenario3d(crudo, LOCUCIONES)
if (!m?.partes) throw new Error('no valida')
let i = 0
m.partes.forEach((p: { tomas: { segundos?: number }[] }, k: number) => {
  p.tomas.forEach((t) => { t.segundos = segundosDe(LOCUCIONES[i++]) })
  writeFileSync(join(carpeta, `heladera-${k + 1}.json`), JSON.stringify(p, null, 1))
})
console.log(JSON.stringify(m.partes.map((p: { objetos: { tipo: string; id?: string; x: number; y: number }[]; tomas: { acciones: unknown[] }[] }) => ({
  objetos: p.objetos.filter((o) => ['persona', 'heladera'].includes(o.tipo)), acciones: p.tomas.map((t) => t.acciones) }))))
