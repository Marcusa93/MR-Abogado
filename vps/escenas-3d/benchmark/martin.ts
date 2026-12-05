/**
 * Benchmark fijo del Escenario (mandato fase 2, VII): el video de Martín (despido sin causa) con el guion y la
 * locución de la pieza b6f8d649. El mundo está escrito a mano y validado con el núcleo, para que cada mejora se
 * compare sobre la misma escena. Uso (desde frontend/): npx tsx ../vps/escenas-3d/benchmark/martin.ts
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { segundosDe, validarEscenario3d } from '../../../supabase/functions/_shared/escenas3d-core.ts'

export const LOCUCIONES = [
  'Imaginá a Martín. Trabaja hace seis años en una fábrica. Un lunes a la mañana, su jefe lo llama y le grita que está despedido, sin causa.',
  'Le acercan un papel para que firme ahí mismo. Martín no sabe cuánto le corresponde, y duda.',
  'Esa noche, en su casa, Martín mira el papel sin firmar. Decide pedir ayuda antes de hacer nada.',
  'Al día siguiente va al estudio jurídico. Se sienta frente al abogado y le cuenta lo que pasó.',
  'El abogado le explica: como el despido fue sin causa, le corresponde un mes de la mejor remuneración mensual, normal y habitual del último año, por cada año trabajado.',
  'Además, hay preaviso, y si lo despiden a mitad de mes, la integración de ese mes. También vacaciones y aguinaldo proporcionales.',
  'Martín sale del estudio sabiendo qué le corresponde y cuáles son sus opciones.',
  'Si te pasa algo parecido, no firmes sin saber. La primera consulta es gratis y dura veinte minutos. Escribinos.',
]

const martin = (x: number, y: number, rot = 0) => ({ id: 'martin', tipo: 'persona', x, y, rot, color: 'verde', pelo: 'castano' })

const crudo = { partes: [
  { lugar: 'oficina', color: 'gris_claro', objetos: [
    { tipo: 'escritorio', x: -1.6, y: 2.2 }, { tipo: 'silla', x: -1.6, y: 2.9, rot: 180 }, { tipo: 'computadora', x: -1.6, y: 2.2 },
    { tipo: 'archivero', x: -2.9, y: 1.0 }, { tipo: 'impresora', x: 2.8, y: -0.6 }, { tipo: 'planta', x: 2.8, y: 3.2 },
    { tipo: 'ventana', pared: 'oeste', x: 0 }, { tipo: 'cartel_pared', pared: 'norte', x: 0.8, texto: 'FABRICA' },
    martin(-0.7, 0.4), { id: 'jefe', tipo: 'persona', x: 0.8, y: 0.6, color: 'gris', pelo: 'gris', corbata: true },
    { id: 'papel', tipo: 'documento', x: 0.8, y: 2.1 }, { tipo: 'escritorio', x: 0.8, y: 2.2 },
  ], tomas: [
    { historia: 'El jefe le grita a Martín que está despedido', camara: { plano: 'medio', sujeto: 'jefe', con: 'martin' },
      acciones: [{ id: 'jefe', accion: 'gritar', a: 'martin', dice: '¡Estás despedido!', en: 2.5, dura: 3 }, { id: 'martin', accion: 'cabizbajo', en: 4.5, dura: 3 }] },
    { historia: 'El jefe le acerca un papel y Martín duda', camara: { plano: 'medio', sujeto: 'martin', con: 'jefe' },
      acciones: [{ id: 'jefe', accion: 'entregar', a: 'martin', en: 0.3, dura: 2 }, { id: 'martin', accion: 'pensar', en: 2.4, dura: 3 }] },
  ] },
  { lugar: 'sala', color: 'crema', objetos: [
    { tipo: 'sofa', x: -0.6, y: 1.8, rot: 180 }, { tipo: 'mesa', x: -0.6, y: 0.4 }, { tipo: 'lampara', x: 1.6, y: 2.4 },
    { tipo: 'planta', x: -2.6, y: 2.8 }, { tipo: 'ventana', pared: 'norte', x: 1.6 }, { tipo: 'cuadro', pared: 'oeste', x: 0 },
    martin(0.6, 0.8, 200), { id: 'papel', tipo: 'documento', x: -0.6, y: 0.4 },
  ], tomas: [
    { historia: 'De noche, Martín mira el papel sin firmar', camara: { plano: 'medio', sujeto: 'martin' },
      acciones: [{ id: 'martin', accion: 'pensar', en: 0.4, dura: 4 }] },
  ] },
  { lugar: 'estudio', color: 'arena', objetos: [
    { tipo: 'escritorio', x: 0, y: 1.6 }, { tipo: 'estante', pared: 'norte', x: -1.8 }, { tipo: 'estante', pared: 'norte', x: 1.8 },
    { tipo: 'cartel_pared', pared: 'oeste', x: 0, texto: 'ESTUDIO JURIDICO' }, { tipo: 'planta', x: 2.6, y: 2.8 },
    { tipo: 'silla', x: -0.5, y: 0.6 }, martin(-0.9, 0.4), { id: 'abogado', tipo: 'persona', x: 0.9, y: 0.5 },
    { id: 'papel', tipo: 'documento', x: 0, y: 1.6 },
  ], tomas: [
    { historia: 'Martín le cuenta al abogado lo que pasó', camara: { plano: 'medio', sujeto: 'martin', con: 'abogado' },
      acciones: [{ id: 'martin', accion: 'hablar', a: 'abogado', en: 0.3, dura: 4 }, { id: 'abogado', accion: 'asentir', en: 1.5, dura: 2 }] },
    { historia: 'El abogado le explica qué le corresponde', camara: { plano: 'medio', sujeto: 'abogado', con: 'martin' },
      acciones: [{ id: 'abogado', accion: 'hablar', a: 'martin', en: 0.3, dura: 6 }, { id: 'martin', accion: 'asentir', en: 4, dura: 2 }] },
    { historia: 'El abogado le señala los rubros', camara: { plano: 'primer_plano', sujeto: 'abogado' },
      acciones: [{ id: 'abogado', accion: 'senalar', a: 'martin', en: 0.4, dura: 4 }] },
    { historia: 'Se dan la mano', camara: { plano: 'medio', sujeto: 'martin', con: 'abogado' },
      acciones: [{ id: 'martin', accion: 'dar_la_mano', a: 'abogado', en: 0.5, dura: 2.5 }, { id: 'abogado', accion: 'dar_la_mano', a: 'martin', en: 0.5, dura: 2.5 }] },
  ] },
  { lugar: 'calle', color: 'celeste', objetos: [
    { tipo: 'edificio', x: -5, y: 6, texto: 'ESTUDIO' }, { tipo: 'arbol', x: 3, y: 3 }, { tipo: 'auto', x: 4, y: -2 },
    martin(-1, 1), { tipo: 'cartel', x: 2, y: 5, texto: 'CONSULTA GRATIS' },
  ], tomas: [
    { historia: 'Martín camina tranquilo por la calle', camara: { plano: 'general', sujeto: 'martin' },
      acciones: [{ id: 'martin', accion: 'mover', hasta: [1.5, -1], en: 0.3, dura: 4 }, { id: 'martin', accion: 'celebrar', en: 5, dura: 2 }] },
  ] },
] }

const m = validarEscenario3d(crudo, LOCUCIONES)
if (!m?.partes) throw new Error('el benchmark no valida')
const aqui = dirname(fileURLToPath(import.meta.url))
let i = 0
m.partes.forEach((p, k) => {
  p.tomas.forEach((t) => { (t as { segundos?: number }).segundos = segundosDe(LOCUCIONES[i++]) })
  writeFileSync(join(aqui, `martin-${k + 1}.json`), JSON.stringify(p, null, 1))
})
console.log(m.partes.map((p) => `${p.lugar}: ${p.tomas.length} tomas, ${p.objetos.length} objetos`).join(' | '))
