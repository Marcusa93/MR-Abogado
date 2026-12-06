// Datos de la prueba «lo que dice la historia se ve» (tests y benchmark/historia.mts).
export const MOTO = [
  { forma: 'cil', x: 0, y: -0.6, z: 0.3, an: 0.1, pr: 0.6, al: 0.6, color: 'negro' },
  { forma: 'cil', x: 0, y: 0.6, z: 0.3, an: 0.1, pr: 0.6, al: 0.6, color: 'negro' },
  { forma: 'caja', x: 0, y: 0, z: 0.6, an: 0.3, pr: 1.1, al: 0.3, color: 'rojo' },
]
export const DESGLOSE_HELADERA = JSON.stringify({ escenas: [
  { objetos: [{ tipo: 'heladera', nombre: 'heladera', en_caja: true }], acciones: [{ quien: 'protagonista', accion: 'entrar' }, { quien: 'protagonista', accion: 'llevar', objeto: 'heladera' }] },
  { objetos: [], acciones: [{ quien: 'protagonista', accion: 'desembalar', objeto: 'heladera' }] },
  { objetos: [{ tipo: 'heladera', nombre: 'heladera' }], acciones: [{ quien: 'protagonista', accion: 'romper', objeto: 'heladera' }] },
  { objetos: [{ tipo: 'libre', nombre: 'moto', piezas: MOTO }, { tipo: 'auto', nombre: 'auto' }], acciones: [{ quien: 'chofer', accion: 'chocar', objeto: 'auto', a: 'moto' }] },
] })
export const LOC_HELADERA = [
  'Martín compró una heladera nueva y entra con la caja a su departamento.',
  'La saca de la caja con cuidado.',
  'Y ve que está rota: no enfría y pierde agua.',
  'Una semana después, volviendo en su moto, un auto lo choca en la esquina.',
]

