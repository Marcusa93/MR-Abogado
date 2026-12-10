// Reparto por área en las propuestas (10/12/2026, Marco aprobó: «que las propuestas sigan los porcentajes»).
// Cada servicio del estudio tiene su parte del feed (PESO_SERVICIO). Antes de pedir el lote, reels-fabrica cuenta lo que
// salió o está programado en los últimos 30 días (servicioDe) y `cuposDelLote` reparte las piezas nuevas para acercarse
// a esa parte; `bloqueReparto` se lo dice a la IA. Los pedidos a medida no lo usan (ahí manda lo que pide Marco).
// Las mismas palabras y pesos que el mapa de servicios de Contenidos › Calendario (frontend lote-semana.tsx).
// Puro, sin Deno: lo testea vitest (frontend/src/test/servicios-core.test.ts).

export type Servicio = 'laboral' | 'civil' | 'previsional' | 'familia' | 'penal' | 'estudio'

export const NOMBRE_SERVICIO: Record<Servicio, string> = {
  laboral: 'Laboral (despidos, accidentes de trabajo, trabajo no registrado, indemnizaciones)',
  civil: 'Civil (choques, alquileres, consumidor, daños, herencias)',
  previsional: 'Previsional (jubilaciones, pensiones, reajustes, ANSES)',
  familia: 'Familia (alimentos, divorcio, cuidado personal, régimen de comunicación)',
  penal: 'Penal',
  estudio: 'El estudio (cómo trabajamos, la consulta)',
}

/** La parte del feed que le toca a cada servicio, en porcentaje. */
export const PESO_SERVICIO: Record<Servicio, number> = { laboral: 30, civil: 30, previsional: 20, familia: 15, penal: 0, estudio: 5 }

const PALABRAS: [Servicio, RegExp][] = [
  ['previsional', /previsional|jubil|pensi[oó]n|anses|aportes|reajuste/i],
  ['laboral', /laboral|despid|indemniz|trabaj|empleador|\bart\b|sueldo|registr|aguinaldo|vacaciones/i],
  ['familia', /familia|alimentari|divorci|hij[oa]s|r[ée]gimen de comunicaci|tenencia|cuidado personal/i],
  ['penal', /penal|fiscal|denuncia|citaci[oó]n|delito|imputad/i],
  ['civil', /civil|choque|tr[áa]nsito|alquiler|inquilin|herencia|sucesi|consumidor|contrato|da[ñn]o|heladera|garant[ií]a/i],
  ['estudio', /consulta|el estudio|nosotros|c[oó]mo trabajamos/i],
]

/** De qué servicio habla una pieza: primero la fuente, después el título y el comienzo del texto. */
export function servicioDe(p: { fuente?: string | null; titulo?: string | null; material?: string | null }): Servicio {
  for (const texto of [p.fuente ?? '', p.titulo ?? '', (p.material ?? '').slice(0, 600)]) {
    const hit = PALABRAS.find(([, re]) => re.test(texto))
    if (hit) return hit[0]
  }
  return 'estudio'
}

const SERVICIOS = Object.keys(PESO_SERVICIO) as Servicio[]

export function contarPorServicio(piezas: { titulo?: string | null; cuerpo?: string | null }[]): Record<Servicio, number> {
  const r = Object.fromEntries(SERVICIOS.map((s) => [s, 0])) as Record<Servicio, number>
  for (const p of piezas) r[servicioDe({ titulo: p.titulo, material: p.cuerpo })]++
  return r
}

/**
 * Cuántas piezas del lote van a cada servicio para que lo hecho más el lote se acerque a la parte de cada uno.
 * Reparte de a una, siempre al servicio más lejos de su parte (en piezas). Penal (0 %) no recibe.
 */
export function cuposDelLote(hecho: Record<Servicio, number>, piezas: number): Record<Servicio, number> {
  const cupos = Object.fromEntries(SERVICIOS.map((s) => [s, 0])) as Record<Servicio, number>
  const conPeso = SERVICIOS.filter((s) => PESO_SERVICIO[s] > 0)
  const base = SERVICIOS.reduce((a, s) => a + hecho[s], 0)
  for (let i = 0; i < piezas; i++) {
    const total = base + i + 1
    let mejor = conPeso[0]
    let falta = -Infinity
    for (const s of conPeso) {
      const f = (total * PESO_SERVICIO[s]) / 100 - (hecho[s] + cupos[s])
      if (f > falta + 1e-9) { falta = f; mejor = s }
    }
    cupos[mejor]++
  }
  return cupos
}

/** El pedido a la IA: qué salió en el mes y cuántas piezas del lote van a cada área. */
export function bloqueReparto(hecho: Record<Servicio, number>, cupos: Record<Servicio, number>): string {
  const total = SERVICIOS.reduce((a, s) => a + hecho[s], 0)
  const conCupo = SERVICIOS.filter((s) => cupos[s] > 0)
  if (!conCupo.length) return ''
  const mes = SERVICIOS.filter((s) => hecho[s] > 0 || PESO_SERVICIO[s] > 0)
    .map((s) => `${s} ${hecho[s]} (${total ? Math.round((hecho[s] / total) * 100) : 0} % de ${PESO_SERVICIO[s]} %)`).join(', ')
  return [
    'REPARTO POR ÁREA (obligatorio). Cada servicio del estudio tiene su parte del feed: laboral 30 %, civil 30 %, previsional 20 %, familia 15 %, el estudio 5 %; penal solo si lo pide el material.',
    `Lo que salió o está programado en los últimos 30 días: ${mes}.`,
    `En este lote, los temas van así: ${conCupo.map((s) => `${cupos[s]} de ${NOMBRE_SERVICIO[s]}`).join('; ')}.`,
    'Si para un área no hay material, usá lo que preguntan las consultas de esa área o una duda frecuente, sin inventar datos ni normas. Los capítulos de Martín también cuentan: elegí su tema según este reparto.',
  ].join('\n')
}
