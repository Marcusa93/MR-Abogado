/**
 * Banco de fondos 3D para el feed (05/12/2026): fotos fijas del universo Escenario, sin texto y con la gente lejos,
 * para las placas y carruseles. Cada lugar es un mundo con varias tomas; la fábrica renderiza un cuadro por toma
 * (CUADRO_3D=medio) y `correr.sh` recorta cada cuadro a 4:5. Uso (desde frontend/): npx tsx ../vps/escenas-3d/fondos/fondos.ts
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { segundosDe, validarMundo3d } from '../../../supabase/functions/_shared/escenas3d-core.ts'

const VOZ = 'Una toma tranquila del lugar, sin apuro.'
type Lado = 'frente' | 'izquierda' | 'derecha'
const toma = (sujeto: string, plano: 'general' | 'medio', lado: Lado = 'frente') =>
  ({ historia: `Fondo: ${sujeto}`, camara: { plano, sujeto, lado, movimiento: 'quieta' } })

export const LUGARES: { nombre: string; tema: string; mundo: Record<string, unknown> }[] = [
  { nombre: 'estudio', tema: 'estudio jurídico con el logo', mundo: { lugar: 'estudio', color: 'arena', objetos: [
    { tipo: 'escritorio', x: 0, y: 1.8 }, { tipo: 'silla', x: 0, y: 2.5, rot: 180 }, { tipo: 'computadora', x: 0.4, y: 1.8 },
    { tipo: 'estante', pared: 'norte', x: -1.9 }, { tipo: 'estante', pared: 'norte', x: 1.9 }, { tipo: 'planta', x: 2.6, y: 2.8 },
    { tipo: 'ventana', pared: 'oeste', x: 0.5 }, { tipo: 'cuadro', pared: 'este', x: 0.5 },
    { tipo: 'papeles', x: 0.1, y: 1.7, cantidad: 3 }, { tipo: 'lampara', x: -2.6, y: 2.6 },
    { id: 'abogado', tipo: 'persona_sentada', x: 0, y: 2.5, rot: 0 },
    { id: 'clienta', tipo: 'persona', x: -1.8, y: -1.6, color: 'mostaza', pelo: 'oscuro' },
  ], tomas: [toma('abogado', 'general'), toma('abogado', 'general', 'izquierda'), toma('abogado', 'general', 'derecha'),
    toma('clienta', 'general', 'derecha'), toma('abogado', 'medio', 'izquierda')] } },
  { nombre: 'espera', tema: 'sala de espera', mundo: { lugar: 'espera', color: 'crema', objetos: [
    { tipo: 'sofa', x: -1.2, y: 2.4, rot: 180 }, { tipo: 'mostrador', x: 1.8, y: 1.6 }, { tipo: 'planta', x: -2.6, y: 2.8 },
    { tipo: 'planta', x: 2.7, y: -1.5 }, { tipo: 'cuadro', pared: 'norte', x: -1.2 }, { tipo: 'ventana', pared: 'oeste', x: 0 },
    { tipo: 'mesa', x: -1.2, y: 1.2, escala: 0.6 }, { tipo: 'lampara', x: 0.2, y: 2.7 },
    { id: 'vecino', tipo: 'persona_sentada', x: -1.4, y: 2.4, rot: 0, color: 'verde', pelo: 'gris' },
    { id: 'recepcion', tipo: 'persona', x: 1.8, y: 2.3, rot: 0, color: 'celeste', pelo: 'castano' },
  ], tomas: [toma('vecino', 'general'), toma('vecino', 'general', 'derecha'), toma('recepcion', 'general', 'izquierda'),
    toma('recepcion', 'general')] } },
  { nombre: 'oficina', tema: 'escritorio con documentos', mundo: { lugar: 'oficina', color: 'gris_claro', objetos: [
    { tipo: 'escritorio', x: -1.4, y: 2.0 }, { tipo: 'computadora', x: -1.4, y: 2.0 }, { tipo: 'silla', x: -1.4, y: 2.7, rot: 180 },
    { tipo: 'escritorio', x: 1.4, y: 2.0 }, { tipo: 'papeles', x: 1.2, y: 1.9, cantidad: 5 }, { tipo: 'documento', x: 1.6, y: 1.9 },
    { tipo: 'archivero', x: -2.8, y: 0.6 }, { tipo: 'impresora', x: 2.8, y: 0.2 }, { tipo: 'planta', x: 2.7, y: 3.0 },
    { tipo: 'ventana', pared: 'norte', x: 0 }, { tipo: 'pizarra', x: -2.6, y: 3.0 },
    { id: 'empleado', tipo: 'persona_sentada', x: -1.4, y: 2.7, rot: 0, color: 'azul', pelo: 'oscuro' },
    { id: 'jefa', tipo: 'persona', x: 1.4, y: 2.8, rot: 0, color: 'bordo', pelo: 'castano' },
  ], tomas: [toma('empleado', 'general'), toma('jefa', 'general', 'derecha'), toma('jefa', 'medio', 'izquierda'),
    toma('empleado', 'general', 'izquierda')] } },
  { nombre: 'tribunal', tema: 'sala de audiencias', mundo: { lugar: 'tribunal', color: 'madera', objetos: [
    { tipo: 'estrado', x: 0, y: 2.6 }, { tipo: 'columna', x: -2.6, y: 1.5 }, { tipo: 'columna', x: 2.6, y: 1.5 },
    { tipo: 'banco', x: -1.6, y: 0.2 }, { tipo: 'banco', x: 1.6, y: 0.2 }, { tipo: 'balanza', x: 0.6, y: 2.6 },
    { tipo: 'martillo', x: -0.4, y: 2.6 }, { tipo: 'cuadro', pared: 'norte', x: 0 },
    { id: 'abogado', tipo: 'persona', x: -0.8, y: 1.2, rot: 0 },
    { id: 'publico', tipo: 'persona_sentada', x: 1.6, y: 0.2, rot: 0, color: 'oliva', pelo: 'oscuro' },
  ], tomas: [toma('abogado', 'general'), toma('abogado', 'general', 'izquierda'), toma('abogado', 'general', 'derecha'),
    toma('publico', 'general', 'izquierda')] } },
  { nombre: 'biblioteca', tema: 'biblioteca jurídica', mundo: { lugar: 'biblioteca', color: 'madera_oscura', objetos: [
    { tipo: 'estante', pared: 'norte', x: -2 }, { tipo: 'estante', pared: 'norte', x: 0 }, { tipo: 'estante', pared: 'norte', x: 2 },
    { tipo: 'estante', pared: 'oeste', x: 0 }, { tipo: 'mesa', x: 0.4, y: 0.6 }, { tipo: 'papeles', x: 0.4, y: 0.6, cantidad: 4 },
    { tipo: 'lampara', x: 2.4, y: 1.8 }, { tipo: 'silla', x: 0.4, y: -0.1 },
    { id: 'lectora', tipo: 'persona', x: -2.2, y: 1.2, rot: 0, color: 'crema', pelo: 'castano' },
  ], tomas: [toma('lectora', 'general'), toma('lectora', 'general', 'derecha'), toma('lectora', 'general', 'izquierda')] } },
  { nombre: 'calle', tema: 'calle de Tucumán con tribunales', mundo: { lugar: 'calle', color: 'celeste', objetos: [
    { tipo: 'edificio', x: -6, y: 9, pisos: 5, frente: 12 }, { tipo: 'edificio', x: 8, y: 10, pisos: 3, frente: 8 },
    { tipo: 'arbol', x: 3, y: 4 }, { tipo: 'arbol', x: -3, y: 3 }, { tipo: 'arbol', x: 6, y: 2 }, { tipo: 'auto', x: 4.5, y: -3 },
    { tipo: 'calle', x: 0, y: -3, largo: 80 },
    { id: 'peaton', tipo: 'persona', x: -1, y: 2, rot: 0, color: 'azul', pelo: 'oscuro' },
    { id: 'abogado', tipo: 'persona', x: 1.5, y: 5, rot: 0 },
  ], tomas: [toma('peaton', 'general'), toma('peaton', 'general', 'izquierda'), toma('abogado', 'general', 'derecha'),
    toma('abogado', 'general')] } },
]

const aqui = dirname(fileURLToPath(import.meta.url))
for (const [k, l] of LUGARES.entries()) {
  const voces = (l.mundo.tomas as unknown[]).map(() => VOZ)
  const m = validarMundo3d(l.mundo, voces)
  if (!m) throw new Error(`${l.nombre} no valida`)
  // Cámaras a mano: abiertas desde la entrada del cuarto (o desde la vereda), quietas, con la gente lejos. Las del
  // director se paran frente a cada persona y, con gente sentada, quedaban detrás de los muebles.
  const afuera = m.lugar === 'calle' || m.lugar === 'obra'
  const fondo = afuera ? -9 : -m.largo / 2 + Math.min(1.6, m.largo * 0.12)
  const lado = afuera ? 3.5 : m.ancho / 2 - Math.min(1.6, m.ancho * 0.16)
  const vistas: [number, number, number, number][] = [ // x de la cámara, altura, x a donde mira, lente
    [0, 1.6, 0, 18], [-lado, 1.7, lado * 0.35, 18], [lado, 1.7, -lado * 0.35, 18], [-lado * 0.5, 1.3, 0.4, 24], [lado * 0.5, 2.1, -0.4, 16],
  ]
  m.tomas.forEach((t, i) => {
    const [x, z, mx, lente] = vistas[i % vistas.length]
    const desde = [x, fondo, z]
    const hacia = afuera ? [mx, 6, 3] : [mx, m.largo / 4, 1.0]
    t.camara = { desde, hacia, hasta: desde, hacia_final: hacia, lente }
    t.acciones = []
    ;(t as { segundos?: number }).segundos = segundosDe(VOZ)
  })
  writeFileSync(join(aqui, `fondo-${k + 1}.json`), JSON.stringify(m, null, 1))
  console.log(`${l.nombre}: ${m.tomas.length} tomas, ${m.objetos.length} objetos`)
}
