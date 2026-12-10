// Contenido desde un caso del estudio (10/12/2026, pedido de Marco: «si yo mando una actuación —demanda, sentencia o
// lo que fuere— que se genere un contenido del caso anonimizado o con el prompt que yo le agregue»).
// reels-fabrica action `caso_anonimo` lee la actuación con los permisos de quien la pide, la IA la cuenta sin datos de
// nadie (ANONIMIZAR_SYSTEM) y este módulo controla con reglas fijas que no quede nada identificable (`restos`). El
// texto vuelve a la app para que Marco lo vea y lo corrija antes de fabricar la pieza (no se fabrica nada acá).
// Puro, sin Deno: lo testea vitest (frontend/src/test/caso-anonimo.test.ts).

export const ANONIMIZAR_SYSTEM = `Sos del Estudio Jurídico Marco Rossi (Tucumán, Argentina). Te pasan una actuación real de un expediente del estudio (demanda, sentencia, resolución, escrito o lo que fuere) y tenés que contarla como material para una publicación en redes, SIN NINGÚN DATO QUE PERMITA SABER DE QUIÉN SE TRATA.

Sacá siempre: nombres y apellidos (de partes, testigos, peritos, jueces, abogados, empresas, comercios y marcas), DNI, CUIT, CUIL, números de expediente, de legajo o de cuenta, domicilios, localidades chicas o barrios, teléfonos, mails, patentes, fechas exactas (dejá el año o «hace unos meses»), montos exactos que permitan ubicar el caso (redondealos: «unos dos millones»), nombres de juzgados y de tribunales (decí «un juzgado civil de Tucumán»).
Reemplazalos por roles: «un trabajador», «la empresa», «su ex pareja», «la aseguradora», «el juzgado».
Mantené lo que sirve para explicar: qué pasó, qué se pidió, qué normas se aplicaron (leyes y artículos sí van), qué se resolvió y por qué, y qué le enseña a cualquiera que esté en una situación parecida.
No inventes nada que no esté en la actuación. Si la actuación no dice cómo terminó, no lo digas.

Devolvé solo JSON:
{
  "material": "el caso contado en 8 a 20 líneas, claro, en castellano rioplatense, sin datos de nadie",
  "area": "laboral | civil | previsional | familia | penal | otro",
  "titulo": "de qué trata, en menos de 10 palabras",
  "quitados": ["tipos de datos que sacaste, ej. «nombres de las partes», «número de expediente»"]
}`

export interface CasoAnonimo {
  material: string
  area: string
  titulo: string
  quitados: string[]
}

const AREAS = ['laboral', 'civil', 'previsional', 'familia', 'penal', 'otro']

export function leerAnonimo(salida: string | null | undefined): CasoAnonimo | null {
  if (!salida) return null
  const json = salida.slice(salida.indexOf('{'), salida.lastIndexOf('}') + 1)
  try {
    const o = JSON.parse(json) as Record<string, unknown>
    const material = typeof o.material === 'string' ? o.material.trim() : ''
    if (material.length < 40) return null
    const area = typeof o.area === 'string' && AREAS.includes(o.area.trim().toLowerCase()) ? o.area.trim().toLowerCase() : 'otro'
    return {
      material: material.slice(0, 6000),
      area,
      titulo: typeof o.titulo === 'string' ? o.titulo.trim().slice(0, 120) : '',
      quitados: Array.isArray(o.quitados) ? o.quitados.filter((x): x is string => typeof x === 'string').slice(0, 10) : [],
    }
  } catch {
    return null
  }
}

/** Palabras con nombre propio de la carátula y del cliente (sin «c/», «s/», tipos de juicio ni palabras comunes). */
export function nombresDelCaso(...textos: (string | null | undefined)[]): string[] {
  const comunes = new Set(['contra', 'sobre', 'cobro', 'pesos', 'daños', 'perjuicios', 'despido', 'divorcio', 'alimentos',
    'sucesion', 'sucesión', 'juicio', 'ordinario', 'sumario', 'ejecutivo', 'amparo', 'otros', 'otro', 'otra', 'otras',
    'actor', 'demandado', 'sociedad', 'anonima', 'anónima', 'responsabilidad', 'limitada', 'provincia', 'tucuman', 'tucumán',
    'estado', 'nacional', 'argentina', 'banco', 'seguros', 'compañia', 'compañía', 'laboral', 'civil', 'familia', 'penal',
    'cuidado', 'personal', 'régimen', 'regimen', 'comunicacion', 'comunicación', 'indemnizacion', 'indemnización', 'reajuste',
    'haberes', 'previsional', 'acción', 'accion', 'beneficio', 'litigar', 'costas', 'medida', 'cautelar', 'incidente',
    'municipalidad', 'superior', 'gobierno', 'administracion', 'administración', 'nacion', 'nación', 'anses', 'caja'])
  // Lo que va después de «s/» es el objeto del juicio («accidente de trabajo»), no un nombre.
  const palabras = textos.filter((t): t is string => !!t).map((t) => t.split(/\bs\s*\//i)[0]).join(' ')
    .split(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/)
    .filter((p) => p.length >= 4 && !comunes.has(p.toLowerCase()))
  return [...new Set(palabras.map((p) => p.toLowerCase()))]
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Lo identificable que quedó en el texto: nombres del caso, documentos, números de expediente, teléfonos, mails y
 * domicilios con número. Vacío = limpio.
 */
export function restos(texto: string, nombres: string[]): string[] {
  const hallados: string[] = []
  const plano = sinTildes(texto)
  for (const n of nombres) {
    if (new RegExp(`\\b${sinTildes(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(plano)) hallados.push(`nombre «${n}»`)
  }
  if (/\b\d{1,2}\.?\d{3}\.?\d{3}\b/.test(texto)) hallados.push('un número de documento')
  if (/\b(20|23|24|27|30|33|34)-?\d{8}-?\d\b/.test(texto)) hallados.push('un CUIT o CUIL')
  if (/\b(expte\.?|expediente)\s*(n[°ºo.]*\s*)?\d+/i.test(texto) || /\b\d{2,6}\/\d{2,4}\b/.test(texto)) hallados.push('un número de expediente')
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(texto)) hallados.push('un mail')
  if (/\b(\+?54\s?)?(9\s?)?(381|11)\s?-?\d{3,4}\s?-?\d{4}\b/.test(texto)) hallados.push('un teléfono')
  if (/\b(calle|av\.?|avenida|pasaje|barrio|b°)\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)*\s+(n[°º]\s*)?\d{2,5}\b/i.test(texto)) hallados.push('un domicilio')
  return [...new Set(hallados)]
}

/** Tapa lo que el control encontró: nombres del caso y números identificables. */
export function tapar(texto: string, nombres: string[]): string {
  let t = texto
  for (const n of nombres) {
    t = t.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '[…]')
  }
  return t
    .replace(/\b(20|23|24|27|30|33|34)-?\d{8}-?\d\b/g, '[…]')
    .replace(/\b\d{1,2}\.?\d{3}\.?\d{3}\b/g, '[…]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[…]')
    .replace(/\b(expte\.?|expediente)\s*(n[°ºo.]*\s*)?[\d/-]+/gi, 'el expediente')
}

/** El material que va a la pieza: el caso anonimizado y, si Marco escribió algo, su indicación. */
export function materialDePieza(c: Pick<CasoAnonimo, 'material'>, indicaciones?: string): string {
  const i = (indicaciones ?? '').trim()
  return `Caso real del estudio, contado sin datos de nadie (no lo presentes como inventado ni agregues datos):\n\n${c.material}` +
    (i ? `\n\nLo que pide el Dr. Rossi para esta pieza: ${i}` : '')
}
