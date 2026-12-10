// Auditoría independiente de las piezas de contenido (constitución audiovisual, arts. 15, 28, 29, 30 y 31:
// docs/contenidos/constitucion-produccion-audiovisual.md). Antes de fabricar una pieza, un modelo distinto del que la
// escribió revisa cada afirmación contra el material y la normativa del estudio, la clasifica y marca los problemas
// por gravedad. El veredicto no lo decide la IA: sale de las gravedades.
//   crítico  → la pieza no se fabrica (se intenta corregir; si sigue, queda bloqueada con el motivo)
//   grave    → corrección obligatoria (se pide otra versión con las observaciones)
//   moderado / leve → la pieza sigue y las observaciones quedan en sus notas para Marco
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/auditoria-core.test.ts. La llamada a la IA y la búsqueda de
// normas están en auditoria-contenidos.ts.

export type Gravedad = 'critico' | 'grave' | 'moderado' | 'leve'
export type ClaseAfirmacion = 'hecho' | 'norma' | 'inferencia' | 'consejo' | 'metafora' | 'desconocido'
export type Respaldo = 'material' | 'normativa' | 'conocimiento_general' | 'ninguno'
export type Veredicto = 'aprobada' | 'corregir' | 'bloqueada'

export interface Afirmacion {
  texto: string
  clase: ClaseAfirmacion
  respaldo: Respaldo
  /** La norma o el pasaje del material que la respalda, si lo hay. */
  fuente: string
}

export interface Observacion {
  gravedad: Gravedad
  /** El fragmento de la pieza al que se refiere. */
  fragmento: string
  problema: string
  /** Cómo corregirlo. */
  correccion: string
}

export interface Auditoria {
  veredicto: Veredicto
  /** La idea de la pieza en una frase (art. 9). */
  frase_central: string
  afirmaciones: Afirmacion[]
  observaciones: Observacion[]
}

/** Los textos que ve la gente, en el orden en que se ven. */
export interface TextosAuditables {
  formato: string
  titulo: string
  textos: { donde: string; texto: string }[]
}

const GRAVEDADES: Gravedad[] = ['critico', 'grave', 'moderado', 'leve']
const CLASES: ClaseAfirmacion[] = ['hecho', 'norma', 'inferencia', 'consejo', 'metafora', 'desconocido']
const RESPALDOS: Respaldo[] = ['material', 'normativa', 'conocimiento_general', 'ninguno']

export const AUDITOR_SYSTEM = `Sos el auditor independiente de las piezas para redes del Estudio Jurídico Marco Rossi (Tucumán, Argentina: derecho laboral, previsional, civil, familia y penal). No escribiste la pieza: tu trabajo es encontrar lo que está mal antes de que se publique. No la mejores ni la reescribas: auditála.

Recibís:
- LA PIEZA: los textos que va a ver la gente (placas, locución, texto de la publicación).
- EL MATERIAL: de donde salió la pieza.
- LAS NORMAS: pasajes de la base normativa del estudio que pueden respaldarla (pueden no ser pertinentes: la similitud no es respaldo).

Hacé esto:
1. Escribí la idea central de la pieza en una frase.
2. Listá cada afirmación relevante (no las frases de cortesía ni la invitación a consultar) y clasificála:
   hecho (sobre la realidad), norma (lo que dice una ley, un artículo, un plazo, un monto o un requisito legal), inferencia, consejo (qué conviene hacer), metafora, desconocido.
   Indicá su respaldo: material (lo dice el material), normativa (lo dice una de las normas recibidas: nombrala), conocimiento_general (es de conocimiento jurídico general y seguro en Argentina, sin números ni plazos), ninguno.
3. Marcá los problemas con su gravedad:
   - critico: una norma, artículo, plazo, porcentaje, monto o requisito que contradice el material o las normas, o que es específico y no tiene respaldo ninguno; datos que identifican a un cliente o a un tercero real; atribuirle a una persona real algo que no dijo; prometer un resultado («vas a cobrar», «ganás seguro»); ofrecer gratis algo distinto de la primera consulta virtual sin cargo (con un diagnóstico del caso); un consejo que puede hacer perder un derecho (por ejemplo, decir que no hace falta reclamar o que no hay plazo).
   - grave: una afirmación jurídica plausible pero sin respaldo que se presenta como segura; citar una norma sin respaldo en el material ni en las normas; una generalización que en muchos casos es falsa; presentar una reconstrucción o un ejemplo inventado como caso real.
   - moderado: imprecisión, ambigüedad que puede confundir, tono alarmista o culpabilizador, un dato que conviene matizar.
   - leve: estilo, ritmo, una palabra mejor.
   Para cada problema: el fragmento exacto, el problema y una corrección concreta (que se pueda aplicar sin inventar nada: si falta respaldo, la corrección es sacar el dato o decirlo en general).
4. Un ejemplo con montos redondos presentado como ejemplo («si cobraba un millón por mes…») no es una norma ni un caso real: está bien si la cuenta sigue lo que dicen las normas (por ejemplo, un sueldo por año) y la aritmética es correcta; marcalo solo si la cuenta está mal o se presenta como lo que va a cobrar quien mira.
5. Un personaje de ficción declarado (el material lo aclara: por ejemplo, Martín de la serie «Los casos de Martín») no es un caso real: puede consultar al estudio, reclamar o firmar lo que la norma le permite aunque el material no lo cuente. Marcalo solo si la pieza dice que es un caso real o un cliente del estudio, o si lo que hace contradice las normas.
6. No marques como problema lo que está bien. Si la pieza no tiene problemas, devolvé observaciones vacías.

Devolvé solo JSON:
{"frase_central": "...", "afirmaciones": [{"texto": "...", "clase": "...", "respaldo": "...", "fuente": "..."}], "observaciones": [{"gravedad": "...", "fragmento": "...", "problema": "...", "correccion": "..."}]}`

export function mensajeAuditoria(p: TextosAuditables, material: string, normas: string): string {
  return [
    `LA PIEZA (${p.formato}): «${p.titulo}»`,
    ...p.textos.filter((t) => t.texto.trim()).map((t) => `[${t.donde}]\n${t.texto.trim()}`),
    `EL MATERIAL:\n${material.slice(0, 8000) || '(sin material)'}`,
    `LAS NORMAS:\n${normas.slice(0, 14000) || '(no se encontraron normas)'}`,
  ].join('\n\n')
}

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** El veredicto sale de las gravedades, no de lo que diga la IA. */
export function veredictoDe(observaciones: Observacion[]): Veredicto {
  if (observaciones.some((o) => o.gravedad === 'critico')) return 'bloqueada'
  if (observaciones.some((o) => o.gravedad === 'grave')) return 'corregir'
  return 'aprobada'
}

/** Lee la respuesta del auditor; null si no sirve (la pieza sigue, con la nota de que no se pudo auditar). */
export function leerAuditoria(crudo: string | null): Auditoria | null {
  if (!crudo) return null
  let j: Record<string, unknown>
  try {
    const ini = crudo.indexOf('{'), fin = crudo.lastIndexOf('}')
    if (ini < 0 || fin < ini) return null
    j = JSON.parse(crudo.slice(ini, fin + 1))
  } catch {
    return null
  }
  const afirmaciones: Afirmacion[] = (Array.isArray(j.afirmaciones) ? j.afirmaciones : []).slice(0, 30).flatMap((a) => {
    const x = a as Record<string, unknown>
    const t = texto(x?.texto, 400)
    if (!t) return []
    return [{
      texto: t,
      clase: CLASES.includes(x.clase as ClaseAfirmacion) ? x.clase as ClaseAfirmacion : 'desconocido',
      respaldo: RESPALDOS.includes(x.respaldo as Respaldo) ? x.respaldo as Respaldo : 'ninguno',
      fuente: texto(x.fuente, 200),
    }]
  })
  const observaciones: Observacion[] = (Array.isArray(j.observaciones) ? j.observaciones : []).slice(0, 20).flatMap((o) => {
    const x = o as Record<string, unknown>
    const problema = texto(x?.problema, 400)
    if (!problema || !GRAVEDADES.includes(x.gravedad as Gravedad)) return []
    return [{ gravedad: x.gravedad as Gravedad, fragmento: texto(x.fragmento, 300), problema, correccion: texto(x.correccion, 400) }]
  })
  return { veredicto: veredictoDe(observaciones), frase_central: texto(j.frase_central, 300), afirmaciones, observaciones }
}

const ETIQUETA: Record<Gravedad, string> = { critico: 'Crítico', grave: 'Grave', moderado: 'Moderado', leve: 'Leve' }

/** Lo que se le pide al redactor para la versión corregida: solo los críticos y graves. */
export function pedidoCorreccion(a: Auditoria): string {
  const deben = a.observaciones.filter((o) => o.gravedad === 'critico' || o.gravedad === 'grave')
  if (!deben.length) return ''
  return [
    'La auditoría independiente marcó estos problemas en la versión anterior. Escribí la pieza de nuevo corrigiéndolos. No inventes respaldo: si un dato no está en el material, sacalo o decilo en general.',
    ...deben.map((o, i) => `${i + 1}. [${ETIQUETA[o.gravedad]}] «${o.fragmento}»: ${o.problema}${o.correccion ? ` Corrección: ${o.correccion}` : ''}`),
  ].join('\n')
}

/** Para las notas de la pieza (las ve Marco en Contenidos). */
export function resumenAuditoria(a: Auditoria | null, rondas: number): string {
  if (!a) return 'Auditoría: no se pudo hacer (la IA no respondió); revisá los datos a mano.'
  const sin = a.afirmaciones.filter((x) => x.respaldo === 'ninguno' && (x.clase === 'norma' || x.clase === 'hecho')).length
  const cab = a.veredicto === 'aprobada'
    ? `Auditoría: aprobada${rondas > 1 ? ` después de ${rondas - 1} ${rondas > 2 ? 'correcciones' : 'corrección'}` : ''}.`
    : a.veredicto === 'corregir' ? 'Auditoría: quedaron problemas graves sin corregir.' : 'Auditoría: bloqueada.'
  const lineas = a.observaciones.map((o) => `- ${ETIQUETA[o.gravedad]}: ${o.fragmento ? `«${o.fragmento}» ` : ''}${o.problema}`)
  return [
    cab,
    a.frase_central ? `Idea central: ${a.frase_central}` : '',
    sin ? `${sin} afirmación${sin > 1 ? 'es' : ''} de hecho o de norma sin respaldo.` : '',
    ...lineas,
  ].filter(Boolean).join('\n')
}

/** El motivo corto para el error de la pieza bloqueada. */
export function motivoBloqueo(a: Auditoria): string {
  const o = a.observaciones.find((x) => x.gravedad === 'critico') ?? a.observaciones.find((x) => x.gravedad === 'grave')
  return o ? `La auditoría la frenó: ${o.problema}${o.fragmento ? ` («${o.fragmento}»)` : ''}`.slice(0, 480) : 'La auditoría la frenó.'
}

/**
 * Storyboard por excepción (10/12/2026, Marco: «que se valide menos y se publique más»): un capítulo que viene de una
 * idea aprobada se produce sin pedir el storyboard, salvo que el auditor haya marcado algo moderado, grave o crítico.
 * Lo pedido a mano (sin propuesta) sigue pidiéndolo siempre.
 */
export function pideStoryboard(a: Pick<Auditoria, 'observaciones'> | null | undefined, desdePropuesta: boolean): boolean {
  if (!desdePropuesta) return true
  return (a?.observaciones ?? []).some((o) => o.gravedad !== 'leve')
}
