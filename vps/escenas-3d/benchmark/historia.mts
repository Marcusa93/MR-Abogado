/**
 * Prueba de «lo que dice la historia se ve» (05/12/2026): Martín entra con la heladera en su caja, la desembala, la ve
 * rota y después un auto lo choca en la moto. El director pone casi nada; el desglose completa objetos y acciones.
 * Uso (desde frontend/): npx tsx ../vps/escenas-3d/benchmark/historia.mts <carpeta>
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { leerDesglose } from '../../../supabase/functions/_shared/desglose3d.ts'
import { COLORES_3D, OBJETOS_3D, segundosDe, validarEscenario3d } from '../../../supabase/functions/_shared/escenas3d-core.ts'
import { DESGLOSE_HELADERA, LOC_HELADERA } from '../../../frontend/src/test/fixtures/historia-heladera.ts'

const carpeta = process.argv[2] ?? '.'
const d = leerDesglose(DESGLOSE_HELADERA, 4, OBJETOS_3D, COLORES_3D)!
const crudo = { partes: [
  { lugar: 'sala', color: 'crema', objetos: [
    { tipo: 'mesa', x: 0.8, y: 1.6 }, { tipo: 'silla', x: 0, y: 1.6, rot: 90 }, { tipo: 'planta', x: 2.4, y: 3.2 },
    { tipo: 'ventana', pared: 'norte', x: -1 }, { id: 'martin', tipo: 'persona', x: -0.5, y: 0.6 },
  ], tomas: [
    { camara: { plano: 'general', sujeto: 'martin' } }, { camara: { plano: 'medio', sujeto: 'martin' } },
    { camara: { plano: 'medio', sujeto: 'heladera' } },
  ] },
  { lugar: 'calle', objetos: [
    { tipo: 'calle', x: 0, y: 0, rot: 90 }, { tipo: 'edificio', x: -6, y: 9, pisos: 4 }, { tipo: 'arbol', x: 5, y: 5 },
    { id: 'martin', tipo: 'persona', x: 2, y: 1 }, { id: 'auto', tipo: 'auto', x: -10, y: -1, rot: 90, color: 'rojo' },
    { id: 'moto', tipo: 'libre', nombre: 'moto', x: 1, y: -0.5, rot: 90, piezas: JSON.parse(DESGLOSE_HELADERA).escenas[3].objetos[0].piezas },
  ], tomas: [{ camara: { plano: 'general', sujeto: 'moto' } }] },
] }
const m = validarEscenario3d(crudo, LOC_HELADERA, [], d)
if (!m?.partes) throw new Error('no valida')
let i = 0
m.partes.forEach((p, k) => {
  p.tomas.forEach((t) => { (t as { segundos?: number }).segundos = segundosDe(LOC_HELADERA[i++]) })
  writeFileSync(join(carpeta, `historia-${k + 1}.json`), JSON.stringify(p, null, 1))
})
console.log(JSON.stringify(m.partes.map((p) => p.tomas.map((t) => t.acciones.map((a) => `${a.id}:${a.accion}${a.objeto ? '>' + a.objeto : ''}${a.a ? '>' + a.a : ''}@${a.en}`)))))
