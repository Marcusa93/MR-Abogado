// Universo stickman «¿Es legal si…?» (08/12/2026, pedido de Marco con su ejemplo del súper): muñequitos de cabeza
// blanca dibujados en la VPS con canvas (vps/fabrica-contenidos/stickman: dibujo.mjs, escena.mjs, render.mjs), sin IA
// de imagen ni placa de video. La IA director escribe una toma por escena con listas cerradas (nunca código) y
// `leerStickman` deja pasar solo lo que el dibujante sabe hacer. Conserva sus propios colores (amarillo en títulos y
// precios): Marco pidió no cambiarlos. Sin APIs de Deno: lo testea vitest (frontend/src/test/stickman-core.test.ts),
// que además compara estas listas con las del dibujante.

import { etiquetaFiel } from './escenas3d-core.ts'

export const FONDOS_STICK = ['casa', 'estudio', 'super', 'caja', 'comercio', 'reparticion', 'juzgado', 'banco', 'mesa_entradas', 'oficina', 'calle', 'liso'] as const
export const OBJETOS_STICK = ['precio', 'pantalla', 'versus', 'ticket', 'celular', 'balanza', 'signos', 'exclamacion', 'sobre', 'papel', 'ley', 'caja',
  'heladera', 'reloj', 'calendario', 'plata', 'producto', 'carro', 'sello', 'opcion', 'x', 'tilde', 'computadora', 'circulo'] as const
export const CARAS_STICK = ['neutral', 'contento', 'enojado', 'preocupado', 'canchero', 'decidido', 'sorprendido', 'triste'] as const
export const POSES_STICK = ['parado', 'cintura', 'festeja', 'encoge', 'cabeza', 'senala', 'telefono', 'sostiene', 'entrega', 'saluda', 'habla',
  'piensa', 'brazos_cruzados', 'lee'] as const
export const POSICIONES_STICK = ['izq', 'centro', 'der', 'izq2', 'der2'] as const
export const COLORES_STICK = ['amarillo', 'rojo', 'verde', 'celeste', 'blanco', 'navy', 'negro'] as const
const ICONOS = ['llave', 'cambio', 'plata', 'x', 'tilde']

/**
 * Quién es quién (ids de dibujo.mjs). Martín no entra: Marco todavía no decidió en qué universo vive (08/12/2026).
 * Cada uno se distingue por pelo, ropa, edad y accesorios; sin barbas (Marco, 08/12/2026).
 */
export const ELENCO_STICK: Record<string, string> = {
  abogado: 'el abogado del estudio (rubio, traje navy); solo en el estudio o acompañando al cliente',
  lucia: 'Lucía, joven (cola de caballo castaña, remera rosa)',
  norma: 'Norma, jubilada (rodete canoso, anteojos, cartera)',
  carlos: 'Don Carlos, jubilado (bigote, bastón)',
  laura: 'Laura, adulta (melena negra, anteojos, camisa blanca)',
  diego: 'Diego, adulto (camisa celeste, maletín)',
  valeria: 'Valeria, adulta (pelo largo, pollera verde, cartera)',
  rodrigo: 'Rodrigo, joven (rulos, buzo gris, gorra)',
  sofi: 'Sofi, nena (trenzas pelirrojas, vestido amarillo)',
  tomi: 'Tomi, nene (flequillo rubio, mochila)',
  empleado: 'empleado de comercio (delantal verde)',
  cajera: 'cajera del súper (delantal, cola rubia)',
  jefe: 'el jefe o el dueño (traje gris, bigote)',
  medica: 'médica (guardapolvo)',
  policia: 'policía (uniforme navy)',
}
export const IDS_ELENCO_STICK = Object.keys(ELENCO_STICK)

export interface PersonaStick {
  id: string; x: string | number; cara: string; pose: string; mira?: 'izq' | 'der' | 'frente'
  cambios?: { en: number; cara?: string; pose?: string }[]
  camina?: { desde: string | number; en: number; dura: number }
}
export interface ObjetoStick {
  tipo: string; en?: number; hasta?: number; x?: number; y?: number; escala?: number; giro?: number; delante?: boolean
  en_mano?: string; texto?: string; color?: string; mensajes?: string[]; inclina?: 'si' | 'no'; izq?: string; der?: string
  icono?: string; rota?: boolean; firma?: boolean
}
export interface TextoStick { texto: string; en?: number; hasta?: number; x?: number; y?: number; color?: string; fondo?: string; giro?: number }
export interface TomaStick {
  fondo: string; cartel?: string; cartel2?: string; tenue?: boolean; sacudidas?: number[]
  personas: PersonaStick[]; objetos: ObjetoStick[]; carteles: TextoStick[]
  titulo?: TextoStick; globo?: { quien: string; texto: string; en?: number; hasta?: number }
}
export interface PiezaStick { franja: { texto: string; destacado?: string }; tomas: TomaStick[] }

export const STICKMAN_SYSTEM = `Sos el director de los videos «¿Es legal si…?» de un estudio jurídico de Tucumán: muñequitos de palito con cabeza blanca, fondos planos y textos grandes, como los memes explicativos. Para cada escena del guion armás UNA toma que muestra literalmente lo que dice la voz en ese momento.

Devolvé SOLO JSON: { "franja": { "texto": "¿Es legal?", "destacado": "legal" }, "tomas": [ una por escena, en orden ] }.

Cada toma:
{ "fondo": uno de FONDOS, "cartel": texto del cartel del lugar (opcional, comercio/reparticion/banco/oficina/juzgado/mesa_entradas/super), "cartel2": segunda línea (solo reparticion),
  "personas": [ { "id": del ELENCO, "x": "izq"|"centro"|"der"|"izq2"|"der2", "cara": de CARAS, "pose": de POSES, "mira": "izq"|"der"|"frente",
                  "cambios": [ { "en": segundos desde que empieza la toma, "cara"?, "pose"? } ], "camina": { "desde": posición, "en": s, "dura": s } } ],
  "objetos": [ { "tipo": de OBJETOS, "en": s, "x": 0..1, "y": 0..1 (o "en_mano": id de una persona de la toma), "texto"?, "color"?, "escala"?, "delante"?,
                 "mensajes"? (celular: hasta 4 burbujas cortas), "inclina"? ("si"|"no", balanza), "izq"?, "der"? (platos de la balanza), "icono"? (opcion: llave|cambio|plata|x|tilde), "rota"? (heladera), "firma"? (papel) } ],
  "carteles": [ { "texto": nombre o rótulo corto, "en", "x", "y", "fondo"?: color, "color"?: color } ],
  "titulo": { "texto": palabra o frase grande (opcional), "en", "y", "color"? },
  "globo": { "quien": id de una persona de la toma, "texto": lo que dice (hasta 40 caracteres), "en" },
  "tenue": true si el fondo tiene que quedar apagado (escenas de duda o de explicación), "sacudidas": [segundos] para un golpe de efecto }

REGLAS:
- La primera toma es la pregunta: el protagonista con cara de duda y "titulo" «¿ES LEGAL?» o la pregunta corta. La de «Depende…» lleva la balanza ("inclina" sin valor: se mueve). La de «consultá a un abogado» y la del estudio van en el fondo "estudio" con el abogado.
- El protagonista es UNA persona del elenco y es la misma en todo el video, con su id. Otra persona solo si la historia la nombra (la cajera, el jefe, la médica…). Máximo 3 personas por toma, sin repetir id.
- Cada toma tiene al menos una persona, salvo la de la balanza.
- La cara y la pose cuentan lo que siente: duda (preocupado, piensa, encoge), enojo (enojado, cintura, brazos_cruzados), sorpresa (sorprendido, cabeza), alivio (contento, festeja). Usá "cambios" cuando cambia en la misma escena.
- Números en precios, pantallas, tickets o carteles: SOLO los que dice la voz en esa escena. Textos cortos (hasta 20 caracteres), en castellano.
- Posiciones: x entre 0.1 y 0.9 (0.5 es el centro), y entre 0.15 y 0.6 para lo que flota arriba de las personas; nada encima de las caras.
- Nada de marcas, logos, nombres de empresas reales ni personas reales.`

const n = (v: unknown, min: number, max: number, def?: number): number | undefined => {
  const x = Number(v)
  if (!Number.isFinite(x)) return def
  return Math.min(max, Math.max(min, Math.round(x * 100) / 100))
}
const txt = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : undefined
}
const de = <T extends string>(lista: readonly T[], v: unknown, def?: T): T | undefined =>
  (lista as readonly string[]).includes(String(v)) ? v as T : def
const pos = (v: unknown): string | number =>
  typeof v === 'number' ? n(v, 0.1, 0.9, 0.5)! : de(POSICIONES_STICK, v, 'centro')!

/** Un texto con cifras solo pasa si esas cifras se dicen en la escena. */
function fiel(v: unknown, max: number, locucion: string): string | undefined {
  const t = txt(v, max)
  return t && etiquetaFiel(t, locucion) ? t : undefined
}

function leerToma(t: Record<string, unknown>, locucion: string, dur: number): TomaStick {
  const enT = (v: unknown) => n(v, 0, Math.max(0, dur - 0.3), 0)
  const personas: PersonaStick[] = []
  for (const p of Array.isArray(t.personas) ? t.personas as Record<string, unknown>[] : []) {
    if (!p || typeof p !== 'object' || personas.length >= 3) continue
    const id = String(p.id ?? '')
    if (!IDS_ELENCO_STICK.includes(id) || personas.some((q) => q.id === id)) continue
    const persona: PersonaStick = { id, x: pos(p.x), cara: de(CARAS_STICK, p.cara, 'neutral')!, pose: de(POSES_STICK, p.pose, 'parado')! }
    const mira = de(['izq', 'der', 'frente'] as const, p.mira)
    if (mira) persona.mira = mira
    const cambios = (Array.isArray(p.cambios) ? p.cambios as Record<string, unknown>[] : []).slice(0, 3)
      .map((c) => ({ en: enT(c?.en)!, cara: de(CARAS_STICK, c?.cara), pose: de(POSES_STICK, c?.pose) }))
      .filter((c) => c.cara || c.pose)
      .map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as { en: number; cara?: string; pose?: string })
    if (cambios.length) persona.cambios = cambios
    const ca = p.camina as Record<string, unknown> | undefined
    if (ca && typeof ca === 'object') persona.camina = { desde: pos(ca.desde), en: enT(ca.en)!, dura: n(ca.dura, 0.6, 3, 1.6)! }
    personas.push(persona)
  }
  const ids = new Set(personas.map((p) => p.id))
  const objetos: ObjetoStick[] = []
  for (const o of Array.isArray(t.objetos) ? t.objetos as Record<string, unknown>[] : []) {
    if (!o || typeof o !== 'object' || objetos.length >= 4) continue
    const tipo = de(OBJETOS_STICK, o.tipo)
    if (!tipo) continue
    const x: ObjetoStick = { tipo, en: enT(o.en) }
    const mano = String(o.en_mano ?? '')
    if (mano && ids.has(mano)) x.en_mano = mano
    else { x.x = n(o.x, 0.08, 0.92, 0.5); x.y = n(o.y, 0.1, 0.85, 0.4) }
    const escala = n(o.escala, 0.4, 1.6)
    if (escala !== undefined) x.escala = escala
    const giro = n(o.giro, -0.3, 0.3)
    if (giro !== undefined) x.giro = giro
    const hasta = n(o.hasta, 0.3, 30)
    if (hasta !== undefined && hasta > (x.en ?? 0)) x.hasta = hasta
    if (o.delante === true) x.delante = true
    const texto = tipo === 'ley' ? fiel(o.texto, 60, locucion) : fiel(o.texto, tipo === 'versus' ? 30 : 22, locucion)
    if (texto) x.texto = texto
    const color = de(COLORES_STICK, o.color)
    if (color) x.color = color
    if (tipo === 'celular') {
      const ms = (Array.isArray(o.mensajes) ? o.mensajes : []).map((m) => fiel(m, 60, locucion)).filter((m): m is string => !!m).slice(0, 4)
      if (ms.length) x.mensajes = ms
    }
    if (tipo === 'balanza') {
      const inc = de(['si', 'no'] as const, o.inclina)
      if (inc) x.inclina = inc
      const izq = txt(o.izq, 8), der = txt(o.der, 8)
      if (izq) x.izq = izq
      if (der) x.der = der
    }
    if (tipo === 'opcion') { const ic = de(ICONOS, o.icono); if (ic) x.icono = ic }
    if (tipo === 'heladera' && o.rota === true) x.rota = true
    if (tipo === 'papel' && o.firma === true) x.firma = true
    objetos.push(x)
  }
  const carteles: TextoStick[] = []
  for (const c of Array.isArray(t.carteles) ? t.carteles as Record<string, unknown>[] : []) {
    const texto = fiel(c?.texto, 22, locucion)
    if (!texto || carteles.length >= 2) continue
    const k: TextoStick = { texto, en: enT(c.en), x: n(c.x, 0.15, 0.85, 0.5), y: n(c.y, 0.12, 0.85, 0.2) }
    const fondo = de(COLORES_STICK, c.fondo), color = de(COLORES_STICK, c.color)
    if (fondo) k.fondo = fondo
    if (color) k.color = color
    const giro = n(c.giro, -0.2, 0.2)
    if (giro !== undefined) k.giro = giro
    carteles.push(k)
  }
  const toma: TomaStick = { fondo: de(FONDOS_STICK, t.fondo, 'liso')!, personas, objetos, carteles }
  const cartel = fiel(t.cartel, 24, locucion)
  if (cartel) toma.cartel = cartel
  const cartel2 = txt(t.cartel2, 20)
  if (cartel2 && toma.fondo === 'reparticion') toma.cartel2 = cartel2
  if (t.tenue === true) toma.tenue = true
  const sac = (Array.isArray(t.sacudidas) ? t.sacudidas : []).map((s) => enT(s)!).slice(0, 2)
  if (sac.length) toma.sacudidas = sac
  const ti = t.titulo as Record<string, unknown> | undefined
  const tt = ti && typeof ti === 'object' ? fiel(ti.texto, 30, locucion) : undefined
  if (tt) {
    toma.titulo = { texto: tt, en: enT(ti!.en), y: n(ti!.y, 0.08, 0.5, 0.18) }
    const color = de(COLORES_STICK, ti!.color)
    if (color) toma.titulo.color = color
  }
  const gl = t.globo as Record<string, unknown> | undefined
  const gt = gl && typeof gl === 'object' ? fiel(gl.texto, 40, locucion) : undefined
  if (gt && ids.has(String(gl!.quien))) toma.globo = { quien: String(gl!.quien), texto: gt, en: enT(gl!.en) }
  return toma
}

/** Segundos aproximados de una locución (2,5 palabras por segundo), para acotar los tiempos de cada toma. */
export function segundosStick(locucion: string): number {
  return Math.max(2.5, locucion.trim().split(/\s+/).length / 2.5 + 0.35)
}

/**
 * Lee lo que devolvió el director: una toma por escena, todo dentro de las listas. Si faltan tomas o ninguna tiene
 * gente, null (se le pide de nuevo). El protagonista (la persona que más aparece fuera del estudio) se mantiene.
 */
export function leerStickman(crudo: string | null, locuciones: string[]): PiezaStick | null {
  if (!crudo) return null
  let d: Record<string, unknown>
  try {
    const limpio = crudo.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
    d = JSON.parse(limpio.slice(limpio.indexOf('{'), limpio.lastIndexOf('}') + 1))
  } catch { return null }
  const tomas = Array.isArray(d.tomas) ? d.tomas as Record<string, unknown>[] : []
  if (tomas.length !== locuciones.length) return null
  const leidas = tomas.map((t, i) => leerToma(t && typeof t === 'object' ? t : {}, locuciones[i], segundosStick(locuciones[i])))
  if (leidas.filter((t) => t.personas.length).length < Math.ceil(leidas.length / 2)) return null
  const f = d.franja as Record<string, unknown> | undefined
  const franja = { texto: txt(f?.texto, 28) ?? '¿Es legal?', destacado: txt(f?.destacado, 14) }
  if (!franja.destacado || !franja.texto.includes(franja.destacado)) delete franja.destacado
  return { franja, tomas: leidas }
}

/** Una línea por toma para las notas y el manifiesto. */
export function resumenStick(p: PiezaStick): string[] {
  return p.tomas.map((t, i) => `${i + 1}. ${t.fondo}: ${t.personas.map((x) => `${x.id} (${x.cara}, ${x.pose})`).join(', ') || 'sin personas'}${
    t.objetos.length ? `; ${t.objetos.map((o) => o.texto ? `${o.tipo} «${o.texto}»` : o.tipo).join(', ')}` : ''}${t.titulo ? `; título «${t.titulo.texto}»` : ''}`)
}
