// Mundo low-poly del universo «Escenario» (constitución audiovisual art. 4, fase 3): la IA describe UN lugar 3D para
// todo el video (objetos de bloques, personajes sin rasgos, carteles) y una toma por escena del guion, con su
// movimiento de cámara, acciones sobre los objetos (aparecer, subir, partir, inclinar…) y etiquetas. La VPS lo arma y
// lo renderiza entero en Blender (vps/escenas-3d/construir.py, pieza 'escenario'): sin IA de imagen ni de video, así
// que cada toma se parece a la anterior y no se inventa nada.
//
// La IA nunca escribe Python: solo este JSON, que acá se valida contra listas cerradas y se acota al tamaño del lugar.
// Las etiquetas solo pueden mostrar cifras que se dicen en esa escena.
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/escenas3d.test.ts.

import {
  altoPiezas, type EscenaDesglose, huellaPiezas, type ObjetoHistoria, type Pieza3d, validarPiezas,
} from './desglose3d.ts'
import {
  acomodarPersonas, camino, dentro, DISTANCIA_GESTO, HUELLA, largoDe, type Mapa, obstaculo, type Obstaculo, objetosDeLaVoz, lugarParaObjeto,
  PASO, puntoLibre,
} from './cuerpos3d.ts'
import { ALTO_TAPA, camaraCelular, camaraDetalle, ladoLibre, mensajeDeLaVoz, mesaDebajo, momentoDe, papelesALaMesa, VOZ_CELULAR, VOZ_PAPEL } from './momentos3d.ts'

export const LUGARES_3D = ['tribunal', 'oficina', 'estudio', 'biblioteca', 'sala', 'espera', 'calle', 'obra'] as const
export type Lugar3d = typeof LUGARES_3D[number]
const AFUERA: Lugar3d[] = ['calle', 'obra']

const OBJETOS_ADENTRO = [
  'mesa', 'escritorio', 'silla', 'banco', 'estrado', 'estante', 'cuadro', 'ventana', 'puerta', 'cartel_pared', 'columna',
  'lampara', 'planta', 'computadora', 'impresora', 'archivero', 'sofa', 'pizarra', 'mostrador',
  // De una casa (05/12/2026): lo que pasa en la vida de los personajes (la heladera fallada, el lavarropas, la tele).
  'heladera', 'cocina', 'lavarropas', 'televisor', 'cama', 'sillon', 'notebook',
] as const
const OBJETOS_AFUERA = ['calle', 'edificio', 'grua', 'auto', 'arbol', 'cartel'] as const
// "libre": lo que no tiene modelo se fabrica con piezas simples (05/12/2026: «lo que fuere debe estar representado»).
const OBJETOS_TODOS = ['persona', 'persona_sentada', 'papeles', 'documento', 'balanza', 'moneda', 'martillo', 'caja', 'libre'] as const
export const OBJETOS_3D = [...OBJETOS_ADENTRO, ...OBJETOS_AFUERA, ...OBJETOS_TODOS] as const
export type Objeto3dTipo = typeof OBJETOS_3D[number]

/** Los mismos nombres que COLORES en construir.py. */
/**
 * Martín, el protagonista de la serie «Los casos de Martín» (05/12/2026): se ve igual en todos los capítulos. Camisa
 * celeste sin saco ni corbata (modelo informal de Quaternius) y pelo castaño, piel clara. Como el abogado, no se cambia.
 */
export const MARTIN_3D = { color: 'celeste', pelo: 'castano' } as const

/** Acciones del desglose cuyo «a» es otra persona. */
/** Lo de una casa: solo en la casa (sala) o en una oficina, que puede ser el comercio que los vende. */
const DOMESTICOS = ['heladera', 'cocina', 'lavarropas', 'televisor', 'cama']
const LUGAR_DOMESTICO: string[] = ['sala', 'oficina']
const A_PERSONA = new Set(['entregar', 'dar_la_mano', 'hablar', 'gritar'])
/** Nombres que el desglose pone como «quien» o «a» y no son una persona del cuadro (lugares, el público). */
const NO_SON_PERSONAS = /^(casa|hogar|estudio|calle|comercio|negocio|tienda|local|oficina|tribunal|juzgado|sala|banco|empresa|defensa|organismo|publico|camara|gente|todos|nadie|espectador|audiencia|telefono|celular)/

/** Si el video es un capítulo de la serie (el guion o el material nombran a Martín). */
export function esCapituloMartin(textos: string[]): boolean {
  return textos.some((t) => /\bMart[ií]n\b/.test(t))
}

export const COLORES_3D = [
  'navy', 'azul', 'celeste', 'mostaza', 'naranja', 'rojo', 'bordo', 'verde', 'oliva', 'gris', 'gris_claro', 'blanco',
  'crema', 'arena', 'madera', 'madera_oscura', 'negro', 'dorado', 'violeta', 'rosa',
] as const
/**
 * Gestos de cuerpo de los personajes (construir.py los arma con cadera, cuello, brazos y cara): lo que se reconoce sin
 * audio. "a" es a quién se dirige (se gira hacia él), "dice" un globo corto de diálogo y "objeto" lo que lleva en brazos.
 */
export const GESTOS_3D = [
  'gritar', 'senalar', 'cabizbajo', 'entregar', 'dar_la_mano', 'celebrar', 'golpear_mesa', 'pensar', 'firmar', 'negar',
  'asentir', 'llevar', 'hablar', 'celular',
] as const
export const ACCIONES_3D = [
  'aparecer', 'desaparecer', 'subir', 'bajar', 'mover', 'girar', 'saltar', 'inclinar', 'partir',
  // Lo que pasa en las historias (05/12/2026): la heladera que se abre, la caja que se desarma, lo que se rompe o se
  // cae y los choques.
  'abrir', 'desembalar', 'romper', 'caer', 'chocar', ...GESTOS_3D,
] as const
/** Qué muestra una cifra además del número: billetes o calendarios que aparecen de a uno, o un contador que sube. */
export const VISUALES_CIFRA = ['billetes', 'calendarios', 'contador', 'plata'] as const
const ES_GESTO = (a: string) => (GESTOS_3D as readonly string[]).includes(a)

export const PLANOS_3D = ['general', 'medio', 'primer_plano', 'detalle'] as const
export const LADOS_3D = ['frente', 'izquierda', 'derecha'] as const
export const MOVIMIENTOS_3D = ['acercar', 'alejar', 'lateral', 'subir', 'orbitar'] as const

/** Distancia, altura de la cámara, altura a la que mira y lente de cada plano (sujeto de 1,9 m). */
const PLANO: Record<typeof PLANOS_3D[number], { dist: number; alto: number; mira: number; lente: number }> = {
  general: { dist: 4.8, alto: 1.9, mira: 1.15, lente: 28 },
  medio: { dist: 3.1, alto: 1.45, mira: 1.3, lente: 35 },
  // Los personajes tienen la cabeza grande: el primer plano deja ver hombros y manos (si no, una cara sin gesto).
  primer_plano: { dist: 2.7, alto: 1.6, mira: 1.45, lente: 40 },
  detalle: { dist: 1.5, alto: 1.25, mira: 0.95, lente: 50 },
}

/**
 * Cámara de un plano: se para frente al sujeto (o a 35° de un lado), a la distancia del plano, y hace un solo
 * movimiento. El frente de cada objeto mira a -y; con "rot" (grados) gira en el sentido de las agujas al revés.
 */
export function camaraDePlano(
  sujeto: { x: number; y: number; rot?: number; tipo?: string; z?: number; escala?: number },
  plano: typeof PLANOS_3D[number], lado: typeof LADOS_3D[number], mov: typeof MOVIMIENTOS_3D[number],
  factor = 1,
): Camara3d {
  const p = { ...PLANO[plano] }
  // Si no entra en el cuarto: más cerca y con un lente más abierto, para que el encuadre sea parecido.
  // Un objeto grande (balanza de escala 1,4) se toma de proporcionalmente más lejos.
  p.dist *= factor * Math.max(1, Math.min(2, sujeto.escala ?? 1))
  p.lente = Math.max(18, Math.round(p.lente * factor))
  if (sujeto.z != null) { p.mira = sujeto.z; p.alto = Math.max(p.alto, sujeto.z - 0.1) }
  if (sujeto.tipo === 'edificio') { p.dist *= 2.6; p.alto += 1.5; p.mira += 3 }
  if (sujeto.tipo === 'persona_sentada') { p.alto -= 0.35; p.mira -= 0.35 }
  const base = ((sujeto.rot ?? 0) * Math.PI) / 180 + (lado === 'izquierda' ? -0.6 : lado === 'derecha' ? 0.6 : 0)
  const punto = (ang: number, dist: number, alto: number) =>
    [sujeto.x + Math.sin(ang) * dist, sujeto.y - Math.cos(ang) * dist, alto]
  const mira = [sujeto.x, sujeto.y, p.mira]
  let a0 = base, a1 = base, d0 = p.dist, d1 = p.dist, h0 = p.alto, h1 = p.alto
  if (mov === 'acercar') { d0 = p.dist * 1.35; d1 = p.dist * 0.92 }
  else if (mov === 'alejar') { d0 = p.dist * 0.92; d1 = p.dist * 1.35 }
  else if (mov === 'lateral') { a0 = base - 0.22; a1 = base + 0.22 }
  else if (mov === 'orbitar') { a0 = base - 0.45; a1 = base + 0.45 }
  else if (mov === 'subir') { h1 = p.alto + 1.1 }
  return {
    desde: punto(a0, d0, h0), hacia: mira, hasta: punto(a1, d1, h1),
    hacia_final: [mira[0], mira[1], mira[2] + (mov === 'subir' ? 0.25 : 0)], lente: p.lente,
  }
}

/**
 * A qué altura mirar un objeto en un plano (el centro de lo que se ve, como lo arma construir.py): los papeles, las
 * monedas y el martillo van sobre la mesa (0,79 m), el documento es un cartel parado y la balanza crece con la escala.
 * Personas y edificios: sin altura (la pone el plano).
 */
export function alturaMira(o: { tipo: string; z?: number; escala?: number }): number | undefined {
  const e = o.escala ?? 1
  switch (o.tipo) {
    case 'papeles': case 'moneda': case 'martillo': return (o.z ?? 0.79) + 0.06
    case 'documento': return (o.z ?? 0) + 0.55 * e
    case 'balanza': return 1.3 * e // mide 1,9 m: platos a 0,9 y cruz a 1,65
    case 'caja': return 0.3 * e
    case 'lampara': return (o.z ?? 0.79) + 0.3
    case 'mesa': case 'escritorio': case 'estrado': return 0.85
    case 'silla': case 'banco': return 0.6
    case 'planta': return 0.6 * e
    case 'computadora': return (o.z ?? 0.75) + 0.22
    case 'impresora': case 'mostrador': return 0.9 * e
    case 'archivero': case 'sofa': return 0.5 * e
    case 'pizarra': return 1.2 * e
    case 'auto': return 1
    case 'arbol': return 2
    case 'cartel': return 2.2
    case 'grua': return 6
    default: return undefined
  }
}

/**
 * Acciones que tienen sentido para cada tipo de objeto (las demás se descartan: un calendario de pared que se parte o
 * un papel que salta no cuentan nada). Saltar es de personas (alegría), partir de edificios y cajas, inclinar de la
 * balanza; lo colgado en la pared no hace nada.
 */
export function accionConSentido(accion: typeof ACCIONES_3D[number], tipo: string): boolean {
  if (EN_PARED.includes(tipo) || tipo === 'calle') return false
  const persona = tipo === 'persona' || tipo === 'persona_sentada'
  if (ES_GESTO(accion)) return persona
  switch (accion) {
    case 'saltar': return persona
    case 'partir': return tipo === 'edificio' || tipo === 'caja'
    case 'inclinar': return tipo === 'balanza'
    case 'girar': return persona || tipo === 'moneda'
    case 'mover': return persona || ['auto', 'caja', 'documento', 'papeles', 'moneda', 'libre'].includes(tipo)
    case 'abrir': return ['heladera', 'caja', 'lavarropas', 'cocina'].includes(tipo)
    case 'desembalar': return tipo === 'caja'
    case 'chocar': return tipo === 'auto'
    case 'caer': return persona || !['edificio', 'calle', 'estrado', 'grua'].includes(tipo)
    case 'romper': return !persona && !['calle', 'edificio'].includes(tipo)
    default: return true
  }
}

const EN_PARED = ['cuadro', 'ventana', 'puerta', 'estante', 'cartel_pared']
const CON_TEXTO = ['cartel', 'cartel_pared', 'edificio']
const PAREDES = ['norte', 'oeste', 'este'] as const

export interface Objeto3d {
  id?: string
  tipo: Objeto3dTipo
  x: number
  y: number
  rot?: number
  escala?: number
  pared?: typeof PAREDES[number]
  z?: number
  color?: string
  texto?: string
  pisos?: number
  frente?: number
  largo?: number
  altura?: number
  cantidad?: number
  pelo?: 'oscuro' | 'gris' | 'castano' | 'rubio'
  piel?: 'clara' | 'oscura'
  /** "libre": cómo lo llama la historia y sus piezas. */
  nombre?: string
  piezas?: Pieza3d[]
  /** Caja: el id de lo que tiene adentro (se arma a su medida y lo tapa hasta que la desembalan). */
  contiene?: string
  /** Caja a medida: ancho, profundidad y alto. */
  medidas?: number[]
}

export interface Camara3d {
  desde: number[]; hacia: number[]; hasta: number[]; hacia_final: number[]; lente: number
  /** Cortes dentro de la toma (como los videos profesionales: un plano cada 2 o 3 segundos). "en": segundo del corte. */
  cortes?: { en: number; desde: number[]; hacia: number[]; hasta: number[]; hacia_final: number[]; lente: number }[]
}
// (en el JSON de la IA, "camara" también puede ser { plano, sujeto, lado, movimiento }: ver camaraDePlano)
export interface Accion3d {
  id: string; accion: typeof ACCIONES_3D[number]; en: number; dura: number; valor?: number; hasta?: number[]
  /** Al caminar: los puntos de paso esquivando muebles y personas (el último es "hasta"). */
  ruta?: number[][]
  /** Al caminar: a quién queda mirando cuando llega (el que va a saludar mira al otro, no a la cámara). */
  mira?: string
  /** Gestos: a quién se dirige, qué dice (globo) y qué lleva en brazos. */
  a?: string; dice?: string; objeto?: string
  /** Mover: aparece ahí de golpe (en el corte), sin caminar; sirve para que alguien llegue por la puerta. */
  salto?: boolean
}
export interface Etiqueta3d { texto: string; id?: string; pos?: number[]; en: number }
/**
 * Gráfico encima de la toma, como los videos explicativos profesionales: titular con una palabra destacada, cifra
 * grande con su aclaración y la fuente abajo. Las cifras salen de lo que dice la voz y la fuente, de las normas que
 * encontró el auditor (nunca inventadas).
 */
export interface Grafico3d {
  titular?: string; destacar?: string; cifra?: string; detalle?: string; fuente?: string
  /** La cifra se ve: billetes o calendarios que aparecen de a uno (cantidad, de 1 a 12) o un contador que sube. */
  visual?: typeof VISUALES_CIFRA[number]; cantidad?: number
  /** La cuenta que da la cifra, en una o dos líneas («$1.000.000 x 6 años», «+ $1.000.000 x 2 meses»): con visual
   *  'plata' se ve arriba de la cifra grande. Sus números los dice la voz en esta escena o en las anteriores. */
  cuenta?: string[]
  /** El mensaje que cuenta la voz (WhatsApp), como notificación: quién escribe, qué dice y en qué segundo. */
  mensaje?: { de: string; texto: string; en: number }
}
export interface Toma3d { camara: Camara3d; acciones: Accion3d[]; etiquetas: Etiqueta3d[]; grafico?: Grafico3d; historia?: string }

export interface Mundo3d {
  lugar: Lugar3d
  ancho: number
  largo: number
  alto: number
  cielo?: string
  color?: string
  objetos: Objeto3d[]
  tomas: Toma3d[]
  /** Varios lugares (la empresa, el estudio…): cada uno es un mundo con sus tomas, en orden. Arriba quedan el primero y
   *  todas las tomas juntas (una por escena). */
  partes?: Mundo3d[]
}

/** Alto de los objetos que pueden llegar en caja (para armarla a su medida). */
const ALTO_OBJETO: Record<string, number> = {
  heladera: 1.8, cocina: 0.95, lavarropas: 0.86, televisor: 0.8, sillon: 0.95, notebook: 0.05, computadora: 0.5,
  impresora: 0.6, silla: 1, mesa: 0.8, escritorio: 0.8, lampara: 1.6, planta: 1.1, archivero: 0.7, sofa: 0.96,
}

const MEDIDAS: Record<Lugar3d, [number, number, number]> = {
  tribunal: [10, 14, 4.5], oficina: [6, 7, 2.9], estudio: [6, 7, 2.9], biblioteca: [8, 12, 4.2], sala: [6, 8, 3],
  espera: [7, 9, 3], calle: [40, 60, 30], obra: [40, 60, 30],
}

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : def
}
const de = <T extends string>(lista: readonly T[], v: unknown): T | undefined =>
  (lista as readonly string[]).includes(String(v)) ? v as T : undefined

/** Textos de carteles y etiquetas: cortos, solo letras, números y signos comunes (nada que parezca código). */
export function textoSeguro(v: unknown, max = 24): string {
  return String(v ?? '').replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü0-9 .,:%$°/+-]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Globo de diálogo: frase corta, con signos de exclamación y pregunta. */
export function textoGlobo(v: unknown): string {
  return String(v ?? '').replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü0-9 .,:%$¡!¿?-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30)
}

/** Las cifras de un texto, sin separadores (1.500 y 1500 son la misma). */
const cifras = (s: string) => (s.match(/\d[\d.,]*/g) ?? []).map((c) => c.replace(/[.,]/g, ''))

const PALABRAS_NUMERO: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40,
  cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200,
  doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500,
  quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800,
  ochocientas: 800, novecientos: 900, novecientas: 900,
}

/**
 * Los números que dice un texto, en cifras o en palabras («un millón», «seis millones», «dos meses»): la voz los lee
 * en palabras y los gráficos los muestran en cifras.
 */
export function numerosDichos(texto: string): Set<string> {
  const dichos = new Set(cifras(texto))
  const palabras = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/)
  let total = 0
  let actual = 0
  let hay = false
  const cerrar = () => {
    if (hay) dichos.add(String(total + actual))
    total = actual = 0
    hay = false
  }
  for (const w of palabras) {
    if (w in PALABRAS_NUMERO) { actual += PALABRAS_NUMERO[w]; hay = true }
    else if (w === 'mil') { total += (actual || 1) * 1000; actual = 0; hay = true }
    else if (w === 'millon' || w === 'millones') { total = (total + (actual || 1)) * 1_000_000; actual = 0; hay = true }
    else if (w === 'y' && hay && actual >= 30 && actual < 100) continue // «treinta y cinco»
    else if (/^\d+$/.test(w) && hay) { cerrar(); dichos.add(w) }
    else cerrar()
  }
  cerrar()
  return dichos
}

/** Una etiqueta solo puede mostrar cifras que se dicen en su escena (ninguna inventada), en cifras o en palabras. */
export function etiquetaFiel(texto: string, locucion: string): boolean {
  const dichas = numerosDichos(locucion)
  return cifras(texto).every((c) => dichas.has(c))
}

/** Dónde está una persona en el segundo t de la toma: desde donde arrancó, siguiendo sus caminatas (ruta incluida). */
export function posicionEn(id: string, t: number, acciones: Accion3d[], inicio: Map<string, number[]>): number[] {
  const movs = acciones.filter((a) => a.accion === 'mover' && a.id === id && a.hasta).sort((a, b) => a.en - b.en)
  let p = inicio.get(id) ?? movs[0]?.hasta ?? [0, 0]
  for (const m of movs) {
    if (t < m.en) break
    const puntos = [p, ...((m.ruta ?? [m.hasta!]) as number[][])]
    const frac = m.salto || m.dura <= 0 ? 1 : Math.min(1, (t - m.en) / m.dura)
    if (frac >= 1) { p = puntos[puntos.length - 1]; continue }
    const tramos = puntos.slice(1).map((q, k) => Math.hypot(q[0] - puntos[k][0], q[1] - puntos[k][1]))
    let falta = frac * tramos.reduce((s, x) => s + x, 0)
    for (const [k, l] of tramos.entries()) {
      if (falta <= l || k === tramos.length - 1) {
        const f = l > 0 ? Math.min(1, falta / l) : 1
        const a = puntos[k], b = puntos[k + 1]
        return [Math.round((a[0] + (b[0] - a[0]) * f) * 100) / 100, Math.round((a[1] + (b[1] - a[1]) * f) * 100) / 100]
      }
      falta -= l
    }
  }
  return [p[0], p[1]]
}

/**
 * Una etiqueta repite algo que la voz dice en esa escena (una palabra de cinco letras o más, o una cifra): «REPARACIÓN»
 * aparecía en tomas que hablaban de otra cosa (06/12/2026).
 */
export function etiquetaDicha(texto: string, locucion: string): boolean {
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const dichas = new Set(norm(locucion).split(/[^a-z0-9]+/).filter(Boolean))
  const claves = norm(texto).split(/[^a-z0-9]+/).filter((w) => w.length >= 5 || /\d/.test(w))
  return claves.length > 0 && claves.some((w) => dichas.has(w))
}

/**
 * Pocas etiquetas en todo el video (06/12/2026, Marco: sobraban): como mucho una por toma, nunca en dos tomas
 * seguidas, sin repetir un texto y hasta tres en total.
 */
export function racionarEtiquetas(tomas: { etiquetas: { texto: string }[] }[], maximo = 3): void {
  const usadas = new Set<string>()
  let antes = false
  for (const t of tomas) {
    const et = t.etiquetas.find((x) => !usadas.has(x.texto.toLowerCase()))
    if (!et || antes || usadas.size >= maximo) { t.etiquetas = []; antes = false; continue }
    t.etiquetas = [et]
    usadas.add(et.texto.toLowerCase())
    antes = true
  }
}

/** Segundos aproximados de una escena (unas 2,4 palabras por segundo). */
export const segundosDe = (locucion: string) => Math.max(2.5, locucion.split(/\s+/).filter(Boolean).length / 2.4 + 0.35)

/**
 * Valida y acota el mundo escrito por la IA. `locuciones`: lo que dice cada escena, en orden (una toma por escena).
 * Lo que no está en las listas se descarta, los números se llevan al tamaño del lugar y la cámara queda adentro.
 * Devuelve null si no sirve (sin lugar o sin objetos).
 */
/** Valida el gráfico de una toma: cifras dichas por la voz y fuente solo de la lista. Null si no queda nada. */
export function validarGrafico(crudo: unknown, locucion: string, fuentes: string[] = [], anteriores = ''): Grafico3d | null {
  const r = (crudo ?? {}) as Record<string, unknown>
  if (!crudo || typeof crudo !== 'object') return null
  const g: Grafico3d = {}
  const titular = textoSeguro(r.titular, 42)
  if (titular && etiquetaFiel(titular, locucion)) {
    g.titular = titular
    const destacar = textoSeguro(r.destacar, 24)
    if (destacar && titular.toLowerCase().includes(destacar.toLowerCase())) g.destacar = destacar
  }
  const cifra = textoSeguro(r.cifra, 16)
  // Un «1» suelto («1 consulta») no es una cifra que importe: sin montos ni porcentajes, solo números de 2 para arriba.
  const cifraUtil = /[$%]/.test(cifra) || cifras(cifra).some((c) => Number(c) >= 2)
  if (cifra && cifraUtil && etiquetaFiel(cifra, locucion)) {
    g.cifra = cifra
    const detalle = textoSeguro(r.detalle, 34)
    if (detalle && etiquetaFiel(detalle, locucion)) g.detalle = detalle
  }
  const visual = de(VISUALES_CIFRA, r.visual)
  if (visual && g.cifra) {
    if (visual === 'contador') g.visual = visual
    else if (visual === 'plata') {
      g.visual = visual
      // La cuenta: hasta dos líneas, con números dichos en esta escena o en las anteriores (el total de antes).
      const hasta = `${anteriores} ${locucion}`
      const cuenta = (Array.isArray(r.cuenta) ? r.cuenta : []).slice(0, 2)
        .map((x) => textoSeguro(x, 28).replace(/\s[xX*]\s/g, ' x '))
        .filter((x) => /\d/.test(x) && etiquetaFiel(x, hasta))
      if (cuenta.length) g.cuenta = cuenta
    }
    else {
      // Cuántos billetes o calendarios: lo que dice la voz (por defecto, el número de la cifra), de 1 a 12.
      const n = Math.round(Number(r.cantidad ?? cifras(g.cifra)[0]))
      if (Number.isFinite(n) && n >= 1 && n <= 12 && (n === 1 || etiquetaFiel(String(n), locucion))) { g.visual = visual; g.cantidad = n }
    }
  }
  const pedida = String(r.fuente ?? '').trim().toLowerCase()
  const fuente = pedida ? fuentes.find((f) => f.trim().toLowerCase() === pedida) : undefined
  if (fuente && (g.titular || g.cifra)) g.fuente = textoSeguro(fuente, 60)
  return g.titular || g.cifra ? g : null
}

export function validarMundo3d(crudo: unknown, locuciones: string[], fuentes: string[] = [], desglose: EscenaDesglose[] = []): Mundo3d | null {
  if (!crudo || typeof crudo !== 'object') return null
  const m = crudo as Record<string, unknown>
  const lugar = de(LUGARES_3D, m.lugar)
  if (!lugar) return null
  const afuera = AFUERA.includes(lugar)
  const [anchoD, largoD, altoD] = MEDIDAS[lugar]
  const ancho = num(m.ancho, anchoD, 3, afuera ? 80 : 20)
  const largo = num(m.largo, largoD, 3, afuera ? 120 : 30)
  const alto = num(m.alto, altoD, 2.4, afuera ? 40 : 8)
  const limX = ancho / 2 - 0.3
  const limY = largo / 2 - 0.3
  const permitidos = new Set<string>([...OBJETOS_TODOS, ...(afuera ? OBJETOS_AFUERA : OBJETOS_ADENTRO)])

  const objetos: Objeto3d[] = []
  const ids = new Set<string>()
  for (const o of Array.isArray(m.objetos) ? m.objetos.slice(0, 60) : []) {
    if (!o || typeof o !== 'object') continue
    const r = o as Record<string, unknown>
    const tipo = de(OBJETOS_3D, r.tipo)
    if (!tipo || !permitidos.has(tipo)) continue
    const obj: Objeto3d = { tipo, x: num(r.x, 0, -limX, limX), y: num(r.y, 0, -limY, limY) }
    const id = String(r.id ?? '').toLowerCase()
    if (/^[a-z][a-z0-9_]{0,19}$/.test(id) && !ids.has(id)) { obj.id = id; ids.add(id) }
    if (r.rot != null) obj.rot = num(r.rot, 0, -180, 180)
    // La moneda, como mucho de su tamaño: gigante tapaba media pantalla (la plata se ve en el gráfico, no en 3D).
    if (r.escala != null) obj.escala = num(r.escala, 1, 0.4, tipo === 'moneda' ? 1 : 3)
    const color = de(COLORES_3D, r.color)
    if (color) obj.color = color
    if (EN_PARED.includes(tipo) && !afuera) {
      const pared = de(PAREDES, r.pared) ?? 'norte'
      obj.pared = pared
      // En las paredes laterales, "x" es la posición en profundidad.
      obj.x = num(r.x, 0, pared === 'norte' ? -limX : -limY, pared === 'norte' ? limX : limY)
    }
    if (r.z != null && ['cuadro', 'papeles', 'lampara', 'documento', 'cartel_pared', 'computadora'].includes(tipo)) obj.z = num(r.z, 1, 0, alto - 0.3)
    if (CON_TEXTO.includes(tipo)) { const t = textoSeguro(r.texto); if (t) obj.texto = t }
    if (tipo === 'edificio') { obj.pisos = num(r.pisos, 4, 1, 12); obj.frente = num(r.frente, 8, 4, 20) }
    if (tipo === 'calle') obj.largo = num(r.largo, 60, 10, 120)
    if (tipo === 'grua') obj.altura = num(r.altura, 16, 8, 30)
    if (tipo === 'papeles') obj.cantidad = num(r.cantidad, 3, 1, 8)
    if (tipo === 'libre') {
      const piezas = validarPiezas(r.piezas, COLORES_3D)
      if (!piezas.length) continue
      obj.piezas = piezas
      obj.nombre = textoSeguro(r.nombre, 20).toLowerCase() || obj.id || 'objeto'
      if (!obj.id) { const n = obj.nombre.normalize('NFD').replace(/[^a-z0-9]/g, '_').slice(0, 20); if (/^[a-z]/.test(n) && !ids.has(n)) { obj.id = n; ids.add(n) } }
    }
    if (tipo === 'caja' && r.contiene != null) obj.contiene = String(r.contiene).toLowerCase()
    if (tipo === 'persona' || tipo === 'persona_sentada') {
      const pelo = de(['oscuro', 'gris', 'castano', 'rubio'] as const, r.pelo)
      if (pelo) obj.pelo = pelo
      if (r.piel === 'oscura') obj.piel = 'oscura'
      // El abogado del estudio es siempre el mismo (a Marco le gusta porque se le parece): traje navy y rubio, como
      // Marco (05/12/2026). Nadie más es rubio: el jefe rubio se confundía con él.
      if (obj.id === 'abogado') { obj.color = 'navy'; obj.pelo = 'rubio'; delete obj.piel }
      else if (obj.id === 'martin') { Object.assign(obj, MARTIN_3D); delete obj.piel }
      else if (obj.pelo === 'rubio') obj.pelo = 'castano'
    }
    objetos.push(obj)
  }
  // Cada cosa en su lugar (06/12/2026): el abogado no está en la casa del protagonista (aparecía parado en el living
  // mientras Martín abría la caja) y una heladera, una cocina o una cama no van en el estudio, el tribunal o una
  // oficina de atención (la heladera de la historia quedaba en un rincón del estudio).
  const fueraDeLugar = (o: Objeto3d) =>
    (lugar === 'sala' && o.id === 'abogado' && objetos.some((p) => p !== o && (p.tipo === 'persona' || p.tipo === 'persona_sentada'))) ||
    (!LUGAR_DOMESTICO.includes(lugar) && DOMESTICOS.includes(o.tipo))
  for (let k = objetos.length - 1; k >= 0; k--) {
    const o = objetos[k]
    if (!fueraDeLugar(o)) continue
    objetos.splice(k, 1)
    if (o.id) ids.delete(o.id)
    for (const c of objetos) if (c.contiene && c.contiene === o.id) delete c.contiene
  }
  if (!objetos.length) return null
  // Los papeles, apoyados en una mesa y a tamaño real (06/12/2026: el papel de conformidad salía parado y gigante al
  // lado de la mesa). Los que alguien trae en la mano desde el principio quedan donde están.
  const traidos = new Set<string>()
  for (const t of (Array.isArray(m.tomas) ? m.tomas : []).slice(0, 1)) {
    for (const a of (Array.isArray((t as Record<string, unknown>)?.acciones) ? (t as Record<string, unknown>).acciones as Record<string, unknown>[] : [])) {
      if (a?.accion === 'llevar' && Number(a.en ?? 0) < 0.5) traidos.add(String(a.objeto ?? '').toLowerCase())
    }
  }
  papelesALaMesa(objetos, traidos)
  // Sin personas el mundo queda vacío: un protagonista frente a la cámara por defecto.
  if (!objetos.some((o) => o.tipo === 'persona' || o.tipo === 'persona_sentada')) {
    const id = ids.has('protagonista') ? undefined : 'protagonista'
    if (id) ids.add(id)
    objetos.push({ ...(id ? { id } : {}), tipo: 'persona', x: 0, y: num(-largo / 2 + 4, 0, -limY, limY), color: 'azul' })
  }

  // ── Cuerpos (05/12/2026): lo que ocupa cada cosa en el piso, lo que nombra la voz y nadie adentro de un mueble.
  const realXY = (o: Objeto3d): [number, number, number] => {
    if (!o.pared || afuera) return [o.x, o.y, o.rot ?? 0]
    if (o.pared === 'oeste') return [-ancho / 2 + 0.3, o.x, 90]
    if (o.pared === 'este') return [ancho / 2 - 0.3, o.x, -90]
    return [o.x, largo / 2 - 0.3, 0]
  }
  const huellaDe = (o: Objeto3d): [number, number] | undefined =>
    o.piezas ? huellaPiezas(o.piezas) : o.medidas ? [o.medidas[0], o.medidas[1]] : undefined
  // Lo que está adentro de una caja no estorba aparte: estorba la caja.
  const obstaculos = (): Obstaculo[] => objetos.filter((o) => o.tipo !== 'persona' && o.tipo !== 'persona_sentada'
    && !objetos.some((c) => c.contiene && c.contiene === o.id)).flatMap((o) => {
    const [x, y, rot] = realXY(o)
    const ob = obstaculo(o.tipo, x, y, rot, o.escala ?? 1, { frente: o.frente, huella: huellaDe(o) })
    return ob ? [{ ...ob, id: o.id }] : []
  })
  const lim = { x: afuera ? ancho / 2 : ancho / 2 - 0.1, y: afuera ? largo / 2 : largo / 2 - 0.1 }
  // ── Lo que cuenta la historia (desglose): cada objeto en el lugar, embalado si llega en caja, y quien actúa. ──
  /** El objeto del mundo que la historia llama así (por id, por nombre o por tipo). */
  const buscar = (nombre?: string): Objeto3d | undefined => {
    if (!nombre) return undefined
    const n = nombre.toLowerCase()
    return objetos.find((o) => o.id === n) ?? objetos.find((o) => o.nombre === n) ?? objetos.find((o) => o.tipo === n)
      ?? objetos.find((o) => o.tipo !== 'persona' && o.tipo !== 'persona_sentada' && o.tipo !== 'caja' && (n.includes(o.tipo) || o.tipo.includes(n)))
  }
  const quienEs = new Map<string, string>()
  const idNuevo = (base: string) => {
    let id = base.replace(/[^a-z0-9_]/g, '_').replace(/^[^a-z]+/, '').slice(0, 18) || 'objeto'
    for (let k = 2; ids.has(id); k++) id = `${id.slice(0, 16)}${k}`
    ids.add(id)
    return id
  }
  const puertaDe = (): [number, number] => {
    const p = objetos.find((o) => o.tipo === 'puerta' && o.pared)
    if (!p || p.pared === 'norte') return p ? [p.x, largo / 2 - 0.9] : [-ancho / 2 + 0.7, 0]
    return p.pared === 'oeste' ? [-ancho / 2 + 0.7, p.x] : [ancho / 2 - 0.7, p.x]
  }
  const completarConDesglose = (gente: Objeto3d[], prota?: Objeto3d) => {
    if (!desglose.length || !prota) return
    const personaDe = (quien: string): Objeto3d | undefined => {
      if (quienEs.has(quien)) return objetos.find((o) => o.id === quienEs.get(quien))
      let p = quien === 'protagonista' ? prota : objetos.find((o) => (o.tipo === 'persona' || o.tipo === 'persona_sentada') && o.id === quien)
      // En la casa del protagonista no aparece el abogado (la llamada al estudio se ve del lado de quien llama).
      if (quien === 'abogado' && lugar === 'sala') return undefined
      if (!p && /^[a-z][a-z_]{2,17}$/.test(quien) && !NO_SON_PERSONAS.test(quien)) {
        // Un rol que la historia necesita y el director no puso (el vendedor, el chofer): una persona más, cerca.
        const id = idNuevo(quien)
        const l = lugarParaObjeto('silla', [prota.x, prota.y], obstaculos(), lim, gente.map((o) => [o.x, o.y]), afuera)
        p = { tipo: 'persona', id, x: l ? l.x : prota.x + 1.4, y: l ? Math.max(-limY, l.y - 0.6) : prota.y, color: 'gris', pelo: 'oscuro' }
        objetos.push(p)
        gente.push(p)
      }
      if (p?.id) quienEs.set(quien, p.id)
      return p
    }
    // Los objetos de la historia.
    const vistos = new Map<string, ObjetoHistoria>()
    for (const e of desglose) for (const o of e.objetos) if (!vistos.has(o.nombre)) vistos.set(o.nombre, o)
    for (const o of vistos.values()) {
      // El celular va en la mano con el gesto 'celular' (momentos3d): suelto en el piso, Martín se daba vuelta a mirarlo.
      if (VOZ_CELULAR.test(o.nombre.replace(/_/g, ' '))) continue
      let ob = buscar(o.nombre) ?? (o.tipo !== 'libre' ? buscar(o.tipo) : undefined)
      if (!ob) {
        if (o.tipo !== 'libre' && !permitidos.has(o.tipo)) continue
        if (DOMESTICOS.includes(o.tipo) && !LUGAR_DOMESTICO.includes(lugar)) continue
        // Carteles y edificios no se agregan sueltos: «consulta virtual» quedó como un cartel parado delante de todos.
        if (['cartel', 'cartel_pared', 'edificio', 'calle', 'puerta', 'ventana'].includes(o.tipo)) continue
        const huella = o.piezas ? huellaPiezas(o.piezas) : undefined
        const l = lugarParaObjeto(o.tipo, [prota.x, prota.y], obstaculos(), lim, gente.map((g) => [g.x, g.y]), afuera, huella)
        if (!l) continue
        ob = { tipo: o.tipo as Objeto3dTipo, id: idNuevo(o.nombre), ...l }
        if (o.piezas) { ob.piezas = o.piezas; ob.nombre = o.nombre }
        objetos.push(ob)
      }
      if (ob.tipo !== 'caja' && !ob.nombre) ob.nombre = o.nombre
      // Embalado: una caja a su medida, en el mismo lugar, que lo tapa hasta que la desembalan.
      if (o.en_caja && ob.id && !objetos.some((c) => c.contiene === ob!.id)) {
        const h = huellaDe(ob) ?? HUELLA[ob.tipo] ?? [0.6, 0.6]
        const altoObj = ob.piezas ? altoPiezas(ob.piezas) : ALTO_OBJETO[ob.tipo] ?? 0.8
        objetos.push({
          tipo: 'caja', id: idNuevo(`caja_${ob.id}`), x: ob.x, y: ob.y, rot: ob.rot ?? 0, contiene: ob.id,
          medidas: [Math.round((h[0] + 0.12) * 100) / 100, Math.round((h[1] + 0.12) * 100) / 100, Math.round((altoObj + 0.1) * 100) / 100],
        })
      }
    }
    // Quien actúa existe; quien entra arranca en la puerta (en la primera toma de este lugar).
    for (const [i, e] of desglose.entries()) {
      for (const a of e.acciones) {
        const p = personaDe(a.quien)
        // «a» es una persona solo en lo que se hace con otro (hablar, entregar, dar la mano, gritar); «entrar a casa» o
        // «hablarle al público» no suman a nadie (06/12/2026: aparecían personas llamadas casa, estudio y publico).
        if (a.a && A_PERSONA.has(a.accion) && !NO_SON_PERSONAS.test(a.a) && !buscar(a.a)) personaDe(a.a)
        if (i === 0 && a.accion === 'entrar' && p && !afuera) {
          if (!objetos.some((o) => o.tipo === 'puerta')) objetos.push({ tipo: 'puerta', pared: 'oeste', x: 0, y: 0 })
          const [px, py] = puertaDe()
          const llevaCaja = e.acciones.some((b) => b.accion === 'llevar' && b.quien === a.quien)
          // Adónde va: donde lo había puesto el director (si estaba pegado a la puerta, un poco más adentro).
          entradas.set(p.id!, Math.hypot(p.x - px, p.y - py) > 1.5 ? [p.x, p.y] : [px + (px < 0 ? 2 : -2), py])
          p.x = px; p.y = py
          if (llevaCaja) {
            const caja = cajaDe(e.acciones.find((b) => b.accion === 'llevar' && b.quien === a.quien)?.objeto)
            if (caja) { caja.x = px + (px < 0 ? 0.9 : -0.9); caja.y = py; mudarContenido(caja) }
          }
        }
      }
    }
  }
  /** Primera toma de un lugar: adónde camina el que entra por la puerta. */
  const entradas = new Map<string, [number, number]>()
  /** La caja de un objeto (o el objeto, si es una caja o un papel). */
  const cajaDe = (nombre?: string): Objeto3d | undefined => {
    const ob = buscar(nombre)
    if (!ob) return objetos.find((o) => o.tipo === 'caja')
    if (['caja', 'documento', 'papeles'].includes(ob.tipo)) return ob
    return objetos.find((o) => o.contiene === ob.id)
  }
  /** Lo que está adentro de una caja va donde va la caja. */
  const mudarContenido = (caja: Objeto3d) => {
    const dentroDe = objetos.find((o) => o.id === caja.contiene)
    if (dentroDe) { dentroDe.x = caja.x; dentroDe.y = caja.y; dentroDe.rot = caja.rot ?? 0 }
  }
  /**
   * Toda caja con algo adentro va a la medida de lo que tiene (06/12/2026: la caja que ponía el director venía sin
   * medidas, Blender ponía la caja chica de 60 cm y la heladera quedaba a la vista, levantada en el aire al llevarla).
   */
  const medirCajas = () => {
    for (const c of objetos) {
      if (c.tipo !== 'caja' || !c.contiene || c.medidas) continue
      const ob = objetos.find((o) => o.id === c.contiene)
      if (!ob) { delete c.contiene; continue }
      const h = huellaDe(ob) ?? HUELLA[ob.tipo] ?? [0.6, 0.6]
      const altoObj = ob.piezas ? altoPiezas(ob.piezas) : ALTO_OBJETO[ob.tipo] ?? 0.8
      c.medidas = [Math.round((h[0] + 0.12) * 100) / 100, Math.round((h[1] + 0.12) * 100) / 100, Math.round((altoObj + 0.1) * 100) / 100]
    }
  }
  const acomodarCajas = () => { medirCajas(); for (const c of objetos) if (c.contiene) mudarContenido(c) }
  {
    const gente = objetos.filter((o) => o.tipo === 'persona' || o.tipo === 'persona_sentada')
    const prota = gente.find((o) => o.id === 'martin') ?? gente.find((o) => o.id && o.id !== 'abogado') ?? gente[0]
    for (const tipo of objetosDeLaVoz(locuciones)) {
      if (!permitidos.has(tipo) || objetos.some((o) => o.tipo === tipo) || ids.has(tipo) || !prota) continue
      if (DOMESTICOS.includes(tipo) && !LUGAR_DOMESTICO.includes(lugar)) continue
      if (tipo === 'notebook') {
        const mesa = objetos.find((o) => o.tipo === 'mesa') ?? objetos.find((o) => o.tipo === 'escritorio')
        if (!mesa) continue
        const t = ((mesa.rot ?? 0) * Math.PI) / 180, dx = mesa.tipo === 'escritorio' ? 0.45 : 0
        objetos.push({ tipo, id: tipo, x: Math.round((mesa.x + Math.cos(t) * dx) * 100) / 100, y: Math.round((mesa.y + Math.sin(t) * dx) * 100) / 100, rot: mesa.rot ?? 0 })
        ids.add(tipo)
        continue
      }
      const lugarObj = lugarParaObjeto(tipo, [prota.x, prota.y], obstaculos(), lim, gente.map((o) => [o.x, o.y]), afuera)
      if (lugarObj) { objetos.push({ tipo: tipo as Objeto3dTipo, id: tipo, ...lugarObj }); ids.add(tipo) }
    }
    medirCajas()
    completarConDesglose(gente, prota)
    acomodarPersonas(gente, obstaculos(), lim)
    acomodarCajas()
  }
  const OBST = obstaculos()
  /** Gente sin nombre (los que esperan en el banco): no actúa, pero la cámara no puede quedar pegada a su cabeza
   * (06/12/2026, v10: una nuca ocupaba el cuadro en la sala de espera). */
  const extras = objetos.filter((o) => !o.id && (o.tipo === 'persona' || o.tipo === 'persona_sentada')).map((o) => [o.x, o.y] as [number, number])

  const limCam = { x: afuera ? ancho / 2 : limX, y: afuera ? largo / 2 : limY, zMin: 0.4, zMax: afuera ? 40 : alto - 0.3 }
  const punto = (v: unknown, def: number[], lim: typeof limCam) => {
    const a = Array.isArray(v) ? v : []
    return [num(a[0], def[0], -lim.x, lim.x), num(a[1], def[1], -lim.y, lim.y), num(a[2], def[2], lim.zMin, lim.zMax)]
  }
  const limMira = { x: ancho, y: largo, zMin: 0, zMax: afuera ? 60 : alto }
  // Dónde está de verdad cada objeto (los de pared se cuelgan: "x" es la posición sobre la pared) y hacia dónde mira.
  // Hacia dónde mira cada personaje en cada momento (cambia cuando se gira hacia otro para hablarle o gritarle).
  const rotaciones = new Map<string, number>()
  /** Dónde quedó lo que alguien llevó (la caja con la heladera): para acercarse a desembalarla y para la cámara. */
  const movidos = new Map<string, number[]>()
  /** Lo que ya salió de su caja (se puede abrir, romper, mover). */
  const desembalados = new Set<string>()
  const ubicar = (o: Objeto3d) => {
    if (!o.pared || afuera) {
      const q = o.id ? posiciones.get(o.id) ?? movidos.get(o.id) : undefined
      return { x: q?.[0] ?? o.x, y: q?.[1] ?? o.y, rot: (o.id ? rotaciones.get(o.id) : undefined) ?? o.rot ?? 0, tipo: o.tipo, z: alturaMira(o), escala: o.escala }
    }
    const z = o.z ?? (o.tipo === 'puerta' ? 1.1 : 1.5)
    if (o.pared === 'oeste') return { x: -ancho / 2 + 0.08, y: o.x, rot: 90, tipo: o.tipo, z }
    if (o.pared === 'este') return { x: ancho / 2 - 0.08, y: o.x, rot: -90, tipo: o.tipo, z }
    return { x: o.x, y: largo / 2 - 0.08, rot: 0, tipo: o.tipo, z }
  }
  const adentro = (q: number[]) => Math.abs(q[0]) <= limCam.x - 0.25 && Math.abs(q[1]) <= limCam.y - 0.25
  /**
   * Que la cámara no quede metida en un mueble ni con algo alto entre ella y el sujeto (en la prueba 13 quedó adentro
   * del escritorio y la balanza dorada se cruzaba en una esquina). Radio de lo que ocupa cada cosa, en metros.
   */
  const RADIO: Record<string, number> = {
    mesa: 1, escritorio: 1, estrado: 1.4, banco: 0.9, silla: 0.45, lampara: 0.45, planta: 0.5, balanza: 0.9, columna: 0.45,
    caja: 0.45, persona: 0.55, persona_sentada: 0.6, auto: 2.2, arbol: 1, impresora: 0.5, archivero: 0.4, sofa: 1.1,
    pizarra: 0.5, mostrador: 0.9, heladera: 0.5, cocina: 0.4, lavarropas: 0.4, televisor: 0.7, cama: 1.2, sillon: 0.55,
    computadora: 0.35, notebook: 0.25,
  }
  // Lo que tapa si queda entre la cámara y el sujeto (06/12/2026: el monitor del mostrador ocupaba medio cuadro).
  const ALTOS = ['lampara', 'planta', 'balanza', 'columna', 'arbol', 'persona', 'persona_sentada', 'heladera', 'computadora', 'pizarra', 'televisor', 'escritorio']
  const despejada = (cam: Camara3d, sujeto: Objeto3d, suj: { x: number; y: number }, soloCuerpos = false, nadaEnMedio = true) => {
    for (const ob of objetos) {
      if (ob === sujeto || ob.pared || !RADIO[ob.tipo]) continue
      const q = (ob.id && posiciones.get(ob.id)) || [ob.x, ob.y]
      const r = RADIO[ob.tipo] * Math.max(1, ob.escala ?? 1)
      // Lo que está pegado al sujeto (la mesa donde está el documento) no estorba.
      if (Math.hypot(q[0] - suj.x, q[1] - suj.y) < r) continue
      for (const c of [cam.desde, cam.hasta]) {
        if (Math.hypot(c[0] - q[0], c[1] - q[1]) < r + 0.25) return false
        if (nadaEnMedio && (!soloCuerpos || ob.tipo.startsWith('persona')) && ALTOS.includes(ob.tipo)) {
          // Distancia de lo que está en el medio a la línea cámara → sujeto (los personajes con esqueleto tienen la
          // cabeza grande: a menos de 45 cm de la línea tapan media pantalla).
          const vx = suj.x - c[0], vy = suj.y - c[1]
          const l2 = vx * vx + vy * vy || 1
          const t = Math.max(0, Math.min(1, ((q[0] - c[0]) * vx + (q[1] - c[1]) * vy) / l2))
          const d = Math.hypot(c[0] + t * vx - q[0], c[1] + t * vy - q[1])
          if (t > 0.05 && t < 0.9 && d < (ob.tipo.startsWith('persona') ? 0.65 : r * 0.8)) return false
        }
      }
    }
    return true
  }
  /** El plano pedido; si la cámara queda fuera del cuarto, prueba los otros lados y después la acerca. */
  const encuadrar = (o: Objeto3d, plano: typeof PLANOS_3D[number], lado: typeof LADOS_3D[number], mov: typeof MOVIMIENTOS_3D[number], deCostado = false) => {
    const suj = ubicar(o)
    // Un primer plano es de una cara: para un objeto es un detalle (si no, la cámara mira la pared de atrás).
    if (plano === 'primer_plano' && suj.z != null) plano = 'detalle'
    // Lo de la pared (carteles, cuadros, estantes) se ve entero: de cerca solo se leían letras cortadas.
    if (o.pared && (plano === 'detalle' || plano === 'primer_plano')) plano = 'medio'
    // La balanza mide 2 m de ancho: de cerca solo se veía el palo.
    if (o.tipo === 'balanza' && plano !== 'general') plano = 'medio'
    const lados = [lado, ...LADOS_3D.filter((l) => l !== lado)]
    let primera: Camara3d | undefined, sinChoque: Camara3d | undefined, sinMueble: Camara3d | undefined
    // El plano de dos se acerca antes de cambiar de lado: desde otro lado, uno queda delante del otro y le tapa la cara.
    const pruebas = deCostado
      ? lados.flatMap((l) => [1, 0.8, 0.65, 0.5, 0.4].map((factor) => ({ l, factor })))
      : [1, 0.8, 0.65, 0.5].flatMap((factor) => lados.map((l) => ({ l, factor })))
    {
      for (const { l, factor } of pruebas) {
        const cam = camaraDePlano(suj, plano, l, mov, factor)
        if (!adentro(cam.desde) || !adentro(cam.hasta)) continue
        if (despejada(cam, o, suj)) return cam
        // Si nada queda limpio, al menos que la cámara no esté adentro de un mueble (algo en el medio se tolera).
        if (!sinChoque && despejada(cam, o, suj, true)) sinChoque = cam
        if (!sinMueble && despejada(cam, o, suj, true, false)) sinMueble = cam
        primera ??= cam
      }
    }
    if (sinChoque ?? sinMueble ?? primera) return (sinChoque ?? sinMueble ?? primera)!
    // Último recurso: el mejor lugar libre del cuarto (antes, el centro: en la casa quedaba arriba de la mesa y en el
    // estudio, en el camino del que caminaba). A 1,6–4,5 m del sujeto, fuera de los muebles, lejos de la gente y
    // mejor del lado de la entrada.
    const gente = [...posiciones.values()].filter((q) => Math.hypot(q[0] - suj.x, q[1] - suj.y) > 0.3)
    let mejor: { x: number; y: number; nota: number } | undefined
    for (let x = -limCam.x + 0.3; x <= limCam.x - 0.3; x += 0.3) {
      for (let y = -limCam.y + 0.3; y <= limCam.y - 0.3; y += 0.3) {
        const d = Math.hypot(x - suj.x, y - suj.y)
        if (d < 1.6 || d > 4.5 || OBST.some((ob) => dentro(ob, x, y, 0.2)) || gente.some((q) => Math.hypot(q[0] - x, q[1] - y) < 0.8)) continue
        const nota = Math.abs(d - 2.8) + (y > suj.y ? 0.8 : 0)
        if (!mejor || nota < mejor.nota) mejor = { x, y, nota }
      }
    }
    const [cx, cy] = mejor ? [mejor.x, mejor.y] : [0, 0]
    const l = Math.hypot(suj.x - cx, suj.y - cy) || 1
    const r2 = (v: number) => Math.round(v * 100) / 100
    return {
      desde: [r2(cx), r2(cy), 1.55], hacia: [suj.x, suj.y, suj.z ?? 1.3],
      hasta: [r2(cx + ((suj.x - cx) / l) * 0.5), r2(cy + ((suj.y - cy) / l) * 0.5), 1.55], hacia_final: [suj.x, suj.y, suj.z ?? 1.3], lente: 28,
    }
  }
  const tipos = new Map(objetos.filter((o) => o.id).map((o) => [o.id as string, o.tipo as string]))
  // Dónde está cada personaje en cada momento (cambia cuando camina): nadie termina encimado con otro (se veían dos
  // caras en una, con cuatro ojos).
  const posiciones = new Map(objetos.filter((o) => o.id && (o.tipo === 'persona' || o.tipo === 'persona_sentada'))
    .map((o) => [o.id as string, [o.x, o.y]]))
  /**
   * A dónde llega quien camina: a metro y medio de los demás (más cerca, en los cortes de uno se veía la cabeza del otro
   * pegada), salvo de quien va a ver (`cerca`: a la distancia del gesto, 0,85 m para dar la mano), y nunca adentro de
   * un mueble.
   */
  const destinoLibre = (id: string, crudo: unknown, cerca?: { id: string; dist: number }): [number, number] => {
    const h = Array.isArray(crudo) ? crudo : []
    const desde = posiciones.get(id) ?? [0, 0]
    let d: [number, number] = [num(h[0], desde[0], -limX, limX), num(h[1], desde[1], -limY, limY)]
    for (const [otro, q] of posiciones) {
      if (otro === id) continue
      const minimo = cerca?.id === otro ? cerca.dist : 1.5
      let vx = d[0] - q[0], vy = d[1] - q[1]
      const l = Math.hypot(vx, vy)
      if (l >= minimo - 0.1) continue
      if (l < 0.05) { vx = desde[0] - q[0]; vy = desde[1] - q[1] }
      const n = Math.hypot(vx, vy) || 1
      d = [num(q[0] + (vx / n) * minimo, d[0], -limX, limX), num(q[1] + (vy / n) * minimo, d[1], -limY, limY)]
    }
    const otros = [...posiciones].filter(([o]) => o !== id && o !== cerca?.id).map(([, q]) => q as [number, number])
    const mapa = { obstaculos: OBST, lim, personas: otros, separacion: 1.0 }
    const libre = puntoLibre(mapa, d[0], d[1])
    // Si salir del mueble lo dejó pegado a quien vino a ver (06/12/2026, v9: el abogado quedó a medio metro de Martín y
    // las cabezas se pisaban), se busca un punto libre a la distancia del gesto, alrededor de esa persona.
    const q = cerca && posiciones.get(cerca.id)
    if (q && cerca && Math.hypot(libre[0] - q[0], libre[1] - q[1]) < cerca.dist - 0.15) {
      const a0 = Math.atan2(d[1] - q[1], d[0] - q[0])
      for (const giro of [0, 25, -25, 50, -50, 75, -75, 100, -100, 135, -135, 180]) {
        const a = a0 + (giro * Math.PI) / 180
        const c: [number, number] = [q[0] + Math.cos(a) * cerca.dist, q[1] + Math.sin(a) * cerca.dist]
        if (Math.abs(c[0]) > limX || Math.abs(c[1]) > limY) continue
        const l = puntoLibre(mapa, c[0], c[1])
        if (Math.hypot(l[0] - c[0], l[1] - c[1]) < 0.05) return l
      }
    }
    return libre
  }
  /** El camino de quien camina (puntos de paso) esquivando muebles y a los demás; null si va derecho. */
  const rutaDe = (id: string, hasta: [number, number], cerca?: string, ignorar: string[] = []): [number, number][] | null => {
    const desde = (posiciones.get(id) ?? hasta) as [number, number]
    const otros = [...posiciones].filter(([o]) => o !== id && o !== cerca).map(([, q]) => q as [number, number])
    // La caja que empuja va delante de él: no la esquiva (antes rodeaba su propia caja y la caja iba por otro lado).
    const obs = ignorar.length ? OBST.filter((o) => !o.id || !ignorar.includes(o.id)) : OBST
    const mapa: Mapa = { obstaculos: obs, lim, personas: otros, separacion: 0.7 }
    const r = camino(mapa, desde, hasta, afuera ? 0.5 : 0.2)
    return r && r.length > 1 ? r : null
  }
  const esPersonaO = (o?: Objeto3d) => o?.tipo === 'persona' || o?.tipo === 'persona_sentada'
  const camaraAdentro = (c: Camara3d) => {
    const desde = punto(c.desde, [0, -largo / 2 + 1, 1.6], limCam)
    return { desde, hacia: punto(c.hacia, [0, 0, 1.4], limMira), hasta: punto(c.hasta, desde, limCam), hacia_final: punto(c.hacia_final, c.hacia, limMira), lente: num(c.lente, 35, 16, 85) }
  }
  /**
   * Un sujeto virtual entre dos personas que interactúan en la toma, girado para que la cámara las vea de costado y con
   * la escala justa para que entren las dos (ancho visible de un 35 mm en vertical: 0,58 × distancia).
   */
  let ultimaPareja: [number[], number[]] | undefined
  let parejaConObjeto = false
  const companero = (sujeto: Objeto3d, pedido: string, crudas: unknown[]): Objeto3d | undefined => {
    parejaConObjeto = false
    let otroId = pedido && pedido !== sujeto.id && posiciones.has(pedido) ? pedido : ''
    if (!otroId) {
      for (const a of crudas.map((x) => (x ?? {}) as Record<string, unknown>)) {
        if (!ES_GESTO(String(a.accion)) || a.accion === 'llevar') continue
        const de_ = String(a.id ?? '').toLowerCase(), a_ = String(a.a ?? '').toLowerCase()
        if (de_ === sujeto.id && posiciones.has(a_) && a_ !== de_) { otroId = a_; break }
        if (a_ === sujeto.id && posiciones.has(de_) && a_ !== de_) { otroId = de_; break }
      }
    }
    // Si no le habla a nadie pero hace algo con un objeto (desembala la caja, mira la heladera rota), el plano de dos es
    // con ese objeto: antes la cámara lo enfocaba solo a él y la caja que se abría quedaba fuera de cuadro.
    const delObjeto = (id: string) => {
      const o = objetos.find((x) => x.id === id)
      return o && !esPersonaO(o) && !o.pared && o.tipo !== 'edificio' ? (movidos.get(id) ?? [o.x, o.y]) : undefined
    }
    let p1 = posiciones.get(otroId)
    if (!otroId) {
      for (const a of crudas.map((x) => (x ?? {}) as Record<string, unknown>)) {
        const cand = [a.id, a.objeto, a.a].map((v) => String(v ?? '').toLowerCase())
        if (!cand.includes(sujeto.id ?? '') && !['desembalar', 'romper', 'abrir', 'caer'].includes(String(a.accion))) continue
        const c = cand.find((k) => k && k !== sujeto.id && delObjeto(k))
        if (c) { otroId = c; p1 = delObjeto(c); parejaConObjeto = true; break }
      }
    }
    const p0 = posiciones.get(sujeto.id ?? '')
    ultimaPareja = p0 && p1 ? [p0, p1] : undefined
    if (!otroId || !p0 || !p1) return undefined
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1]
    const sep = Math.hypot(dx, dy)
    if (sep < 0.4 || sep > 4.5) return undefined
    // La cámara se para del lado sur de la línea que los une (de frente a la entrada del cuarto).
    let nx = -dy / sep, ny = dx / sep
    if (ny > 0) { nx = -nx; ny = -ny }
    return {
      tipo: 'persona', x: (p0[0] + p1[0]) / 2, y: (p0[1] + p1[1]) / 2,
      rot: Math.round((Math.atan2(nx, -ny) * 180) / Math.PI), escala: Math.min(2, Math.max(1, (sep + 1.4) / 0.58 / PLANO.medio.dist)),
    }
  }
  /**
   * Cortes dentro de una toma larga, como un video profesional: un plano cada 2 o 3 segundos. Si alguien hace un
   * gesto, se corta a él cuando lo hace y después a la reacción de a quién se dirige; si no, al otro personaje
   * (reacción) o a otro ángulo del mismo.
   */
  /**
   * Cámara para quien camina (06/12/2026: la cámara quedaba quieta, giraba para seguirlo y se le veía la nuca): adelante
   * y al costado de adonde va, así camina hacia ella y se le ve la cara. Si empuja una caja grande, de costado y
   * acompañándolo (de frente la caja lo tapa). Null si el recorrido es corto o no hay lugar.
   */
  const camaraDeCaminata = (p0: number[], p1: number[], empuja: boolean): Record<string, unknown> | null => {
    const d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    if (d < 1.2) return null
    const ux = (p1[0] - p0[0]) / d, uy = (p1[1] - p0[1]) / d, nx = -uy, ny = ux
    const libreEn = (q: number[]) => adentro(q) && !OBST.some((o) => dentro(o, q[0], q[1], 0.25)) &&
      ![...extras, ...posiciones.values()].some((e) => Math.hypot(e[0] - q[0], e[1] - q[1]) < 1.2)
    const r2 = (v: number) => Math.round(v * 100) / 100
    // En un cuarto chico, con el protagonista contra la pared, las dos primeras no entraban y la cámara caía en el
    // camino de la caja (06/12/2026, v8): se prueban más distancias antes de rendirse, siempre de costado.
    const deCostado = [3.2, 2.6, 2.0, 1.7].flatMap((lado) => [0.35, 0.55, 0.15].map((al) => ({ al, ah: Math.min(0.9, al + 0.4), lado, adel: 0 })))
    const formas = empuja ? deCostado
      // Bien al costado y lejos: con la cámara cerca, a mitad de camino pasaba por al lado y salía del cuadro.
      : [{ al: 1.6, ah: 1.3, lado: 3.0, adel: 1 }, { al: 1.2, ah: 1.0, lado: 2.4, adel: 1 }, { al: 1.0, ah: 0.8, lado: 1.8, adel: 1 }, ...deCostado]
    // Recorrido largo (la calle, 20 m): la cámara lo acompaña en paralelo, a la misma altura del camino. Desde el
    // destino se lo veía diminuto a lo lejos (06/12/2026, v8).
    if (d > 6) {
      for (const lado of [3.5, 2.6, 4.5]) {
        for (const s of [1, -1]) {
          const desde = [p0[0] + ux * 1.2 + nx * s * lado, p0[1] + uy * 1.2 + ny * s * lado, 1.5]
          const hasta = [p1[0] - ux * 0.6 + nx * s * lado, p1[1] - uy * 0.6 + ny * s * lado, 1.5]
          if (!libreEn(desde) || !libreEn(hasta)) continue
          return { desde: desde.map(r2), hacia: [r2(p0[0]), r2(p0[1]), 1.3], hasta: hasta.map(r2), hacia_final: [r2(p1[0]), r2(p1[1]), 1.3], lente: 28 }
        }
      }
    }
    for (const f of formas) {
      for (const s of [1, -1]) {
        const desde = f.adel ? [p1[0] + ux * f.al + nx * s * f.lado, p1[1] + uy * f.al + ny * s * f.lado, 1.5]
          : [p0[0] + ux * d * f.al + nx * s * f.lado, p0[1] + uy * d * f.al + ny * s * f.lado, 1.5]
        const hasta = f.adel ? [p1[0] + ux * f.ah + nx * s * f.lado * 0.9, p1[1] + uy * f.ah + ny * s * f.lado * 0.9, 1.5]
          : [p0[0] + ux * d * f.ah + nx * s * f.lado, p0[1] + uy * d * f.ah + ny * s * f.lado, 1.5]
        if (!libreEn(desde) || !libreEn(hasta)) continue
        return { desde: desde.map(r2), hacia: [r2(p0[0]), r2(p0[1]), 1.3], hasta: hasta.map(r2), hacia_final: [r2(p1[0]), r2(p1[1]), 1.3], lente: 24 }
      }
    }
    return null
  }
  /**
   * Si la cámara quedó más cerca del objeto que de la persona (el objeto en el medio), pasa al lado opuesto, girando
   * media vuelta alrededor del centro de los dos. Si del otro lado no hay lugar, queda como estaba.
   */
  const delLadoDe = (cam: Record<string, unknown>, persona: number[], objeto: number[]): Record<string, unknown> => {
    const d = cam.desde as number[] | undefined
    if (!d) return cam
    if (Math.hypot(d[0] - persona[0], d[1] - persona[1]) <= Math.hypot(d[0] - objeto[0], d[1] - objeto[1])) return cam
    const cx = (persona[0] + objeto[0]) / 2, cy = (persona[1] + objeto[1]) / 2
    const r2 = (v: number) => Math.round(v * 100) / 100
    const girar = (q?: unknown) => { const v = q as number[] | undefined; return v ? [r2(2 * cx - v[0]), r2(2 * cy - v[1]), v[2]] : v }
    const nueva = { ...cam, desde: girar(cam.desde), hasta: girar(cam.hasta ?? cam.desde) }
    const ok = [nueva.desde, nueva.hasta].every((q) => q && adentro(q as number[]) && !OBST.some((o) => dentro(o, (q as number[])[0], (q as number[])[1], 0.25)))
    return ok ? nueva : cam
  }
  /** Algo alto o alguien entre la cámara y la persona (en planta). */
  const tapadoEntre = (c: number[], p: number[], gente: number[][]) => {
    for (let t = 0.15; t <= 0.86; t += 0.1) {
      const x = c[0] + (p[0] - c[0]) * t, y = c[1] + (p[1] - c[1]) * t
      if (OBST.some((o) => ALTOS.includes(o.tipo) && dentro(o, x, y, 0.05))) return true
      if (gente.some((g) => Math.hypot(g[0] - x, g[1] - y) < 0.35)) return true
    }
    return false
  }
  /**
   * Si la persona que la cámara mira le da la espalda (más de 110° entre hacia dónde mira y la cámara) o algo la tapa,
   * la cámara gira alrededor de ella, a la misma distancia, hasta un lugar libre desde donde se le ve la cara. Exportado
   * el resultado en el mundo: Blender recibe la cámara ya corregida.
   */
  const controlDeCara = (cam: Camara3d, dondeEsta: (id: string) => number[], rots: Map<string, number>, camina: (id: string) => boolean) => {
    const c = cam.desde, h = cam.hacia
    if (!c || !h) return
    // La persona enfocada: la más cercana a donde mira la cámara (los planos de dos miran al medio y no se tocan).
    let id = '', p: number[] | undefined, mejor = 0.9
    for (const k of posiciones.keys()) {
      const q = dondeEsta(k)
      const d = Math.hypot(q[0] - h[0], q[1] - h[1])
      if (d < mejor) { mejor = d; id = k; p = q }
    }
    if (!p || camina(id)) return
    const gente = [...[...posiciones.keys()].filter((k) => k !== id).map(dondeEsta), ...extras]
    const r = ((rots.get(id) ?? objetos.find((o) => o.id === id)?.rot ?? 0) * Math.PI) / 180
    const mira = Math.atan2(-Math.cos(r), Math.sin(r))
    const ang = Math.atan2(c[1] - p[1], c[0] - p[0])
    const dif = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
    if (dif(ang, mira) <= (110 * Math.PI) / 180 && !tapadoEntre(c, p, gente)) return
    const dist = Math.max(1.3, Math.hypot(c[0] - p[0], c[1] - p[1]))
    for (const largo of [dist, dist * 0.85, dist * 1.2, 1.6]) {
      for (const giro of [0, 30, -30, 55, -55, 80, -80]) {
        const a = mira + (giro * Math.PI) / 180
        const n = [p[0] + Math.cos(a) * largo, p[1] + Math.sin(a) * largo]
        if (!adentro(n) || OBST.some((o) => dentro(o, n[0], n[1], 0.25)) || gente.some((g) => Math.hypot(g[0] - n[0], g[1] - n[1]) < 0.8) || tapadoEntre(n, p, gente)) continue
        // El recorrido de la cámara gira lo mismo alrededor de la persona.
        const rot = a - ang, cs = Math.cos(rot), sn = Math.sin(rot), esc = largo / Math.hypot(c[0] - p[0], c[1] - p[1])
        const mover = (q: number[]) => {
          const vx = (q[0] - p[0]) * esc, vy = (q[1] - p[1]) * esc
          return [Math.round((p[0] + vx * cs - vy * sn) * 100) / 100, Math.round((p[1] + vx * sn + vy * cs) * 100) / 100, q[2]]
        }
        const hasta = cam.hasta ? mover(cam.hasta) : undefined
        if (hasta && (!adentro(hasta) || OBST.some((o) => dentro(o, hasta[0], hasta[1], 0.25)))) { cam.hasta = [Math.round(n[0] * 100) / 100, Math.round(n[1] * 100) / 100, c[2]] }
        else if (hasta) cam.hasta = hasta
        cam.desde = [Math.round(n[0] * 100) / 100, Math.round(n[1] * 100) / 100, c[2]]
        return
      }
    }
  }
  /**
   * Plano de dos con un mostrador o un escritorio en el medio (06/12/2026: de costado se miraba a lo largo del mostrador
   * y los tapaba): desde el lado de quien llega, en diagonal y un poco más alto, mirando a quien atiende.
   */
  const porEncimaDelMueble = (p0: number[], p1: number[]): Record<string, unknown> | null => {
    const d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    if (d < 0.8) return null
    const entre = OBST.some((o) => ['mostrador', 'escritorio', 'mesa'].includes(o.tipo) &&
      [0.3, 0.5, 0.7].some((t) => dentro(o, p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, 0)))
    if (!entre) return null
    const ux = (p1[0] - p0[0]) / d, uy = (p1[1] - p0[1]) / d, nx = -uy, ny = ux
    const r2 = (v: number) => Math.round(v * 100) / 100
    const mira = [r2(p0[0] + ux * d * 0.7), r2(p0[1] + uy * d * 0.7), 1.3]
    // Quien llega no puede quedar entre la cámara y quien atiende: su nuca tapaba al abogado (06/12/2026, v8).
    const tapaQuienLlega = (c: number[]) => {
      const vx = mira[0] - c[0], vy = mira[1] - c[1], l2 = vx * vx + vy * vy || 1
      const t = Math.max(0, Math.min(1, ((p0[0] - c[0]) * vx + (p0[1] - c[1]) * vy) / l2))
      return Math.hypot(c[0] + t * vx - p0[0], c[1] + t * vy - p0[1]) < 0.7
    }
    for (const [atras, lado] of [[1.4, 2.0], [1.0, 1.6], [0.6, 2.4], [0.2, 2.6], [0.6, 3.0], [-0.2, 2.4]]) {
      for (const s of [1, -1]) {
        const desde = [p0[0] - ux * atras + nx * s * lado, p0[1] - uy * atras + ny * s * lado, 1.75]
        if (!adentro(desde) || OBST.some((o) => dentro(o, desde[0], desde[1], 0.25)) || tapaQuienLlega(desde)) continue
        const hasta = [desde[0] + (mira[0] - desde[0]) * 0.1, desde[1] + (mira[1] - desde[1]) * 0.1, 1.72]
        return { desde: desde.map(r2), hacia: mira, hasta: hasta.map(r2), hacia_final: mira, lente: 30 }
      }
    }
    return null
  }
  const cortesDeToma = (sujeto: Objeto3d, plano: typeof PLANOS_3D[number], acciones: Accion3d[], segs: number, inicio: Map<string, number[]>) => {
    if (segs < 3.6) return []
    // Cada corte encuadra a cada persona donde está en ese momento (06/12/2026: apuntaba adonde terminaba de caminar y
    // el corte mostraba un rincón vacío del estudio mientras el abogado todavía iba para allá).
    const finales = new Map(posiciones)
    const enMomento = (t: number) => { for (const id of finales.keys()) posiciones.set(id, posicionEn(id, t, acciones, inicio)) }
    try {
      return cortesEn(sujeto, plano, acciones, segs, enMomento)
    } finally {
      for (const [id, q] of finales) posiciones.set(id, q)
    }
  }
  const cortesEn = (sujeto: Objeto3d, plano: typeof PLANOS_3D[number], acciones: Accion3d[], segs: number, enMomento: (t: number) => void) => {
    // La reacción es de quien está cerca (a menos de 3,5 m), no de alguien que quedó en otra parte de la historia.
    const otro = (o: Objeto3d) => {
      const q0 = posiciones.get(o.id ?? '') ?? [o.x, o.y]
      return personas.filter((p) => p !== o && p.id).map((p) => {
        const q = posiciones.get(p.id as string) ?? [p.x, p.y]
        return { p, d: Math.hypot(q[0] - q0[0], q[1] - q0[1]) }
      }).filter((x) => x.d < 3.5).sort((a, b) => a.d - b.d)[0]?.p
    }
    const camina = acciones.some((a) => a.accion === 'mover' && a.id === sujeto.id)
    const alterno = (p: typeof PLANOS_3D[number]): typeof PLANOS_3D[number] => (p === 'primer_plano' ? 'medio' : 'primer_plano')
    const planes: { en: number; suj: Objeto3d; plano: typeof PLANOS_3D[number]; lado: typeof LADOS_3D[number] }[] = []
    const gesto = acciones.find((a) => ES_GESTO(a.accion) && a.accion !== 'llevar')
    const actor = gesto ? objetos.find((o) => o.id === gesto.id) : undefined
    const corte1 = Math.min(segs - 1.5, Math.max(1.4, gesto ? gesto.en : segs / 2))
    if (actor && gesto) {
      planes.push({ en: corte1, suj: actor, plano: actor === sujeto ? alterno(plano) : 'primer_plano', lado: 'izquierda' })
      const destino = gesto.a ? objetos.find((o) => o.id === gesto.a) : undefined
      const corte2 = corte1 + Math.max(1.5, (segs - corte1) / 2)
      // El corte a la reacción es a una persona: a un objeto quedaba mirando una pared (la heladera no estaba ahí).
      if (destino && esPersonaO(destino) && segs - corte2 >= 1.4) planes.push({ en: corte2, suj: destino, plano: 'medio', lado: 'derecha' })
    } else {
      // Si el sujeto camina, la cámara se queda con él (otro ángulo); si no, la reacción de quien está cerca.
      const reaccion = camina ? undefined : esPersonaO(sujeto) ? otro(sujeto) : personas[0]
      planes.push({ en: corte1, suj: reaccion ?? sujeto, plano: reaccion ? 'primer_plano' : alterno(plano), lado: reaccion ? 'frente' : 'derecha' })
      const corte2 = corte1 + Math.max(1.6, (segs - corte1) / 2)
      if (segs >= 6.5 && segs - corte2 >= 1.5) planes.push({ en: corte2, suj: sujeto, plano: alterno(plano), lado: 'izquierda' })
    }
    // Mientras alguien camina no se corta a él: la cámara de la caminata ya lo acompaña (los cortes quedaban de espaldas).
    const caminando = (o: Objeto3d, t: number) => acciones.some((a) => a.accion === 'mover' && a.id === o.id && t >= a.en && t < a.en + a.dura)
    return planes.filter((p) => segs - p.en >= 1.3 && !caminando(p.suj, p.en + 0.5)).map((p) => {
      // Medio segundo después del corte: lo que ve el espectador apenas cambia el plano.
      enMomento(p.en + 0.5)
      let cam = encuadrar(p.suj, p.plano, p.lado, p.plano === 'primer_plano' ? 'acercar' : 'lateral')
      // Si desde ningún lado se lo ve sin que el otro le tape la cara, el corte es el plano de dos.
      if (esPersonaO(p.suj) && !despejada(cam, p.suj, ubicar(p.suj))) {
        const pareja = companero(p.suj, '', acciones)
        if (pareja) cam = encuadrar(pareja, 'medio', 'frente', 'acercar', true)
      }
      return { en: Math.round(p.en * 100) / 100, ...camaraAdentro(cam) }
    })
  }
  /**
   * Proxémica (05/12/2026): para hablarle a alguien hay que estar a 1 a 1,6 m, y para darle la mano o entregarle algo, al
   * alcance del brazo. Si en la toma están lejos (o encimados), primero camina quien hace el gesto y después lo hace.
   */
  const acercarParaGestos = (crudas: unknown[], segs: number): Record<string, unknown>[] => {
    const lista = crudas.map((a) => ({ ...((a ?? {}) as Record<string, unknown>) }))
    const bajo = (v: unknown) => String(v ?? '').toLowerCase()
    for (const r of [...lista]) {
      const rango = DISTANCIA_GESTO[bajo(r.accion)]
      const id = bajo(r.id), a = bajo(r.a)
      if (!rango || !a || a === id || !posiciones.has(id) || !posiciones.has(a)) continue
      // Si ya camina antes del gesto y el otro está quieto, la caminata termina a la distancia del gesto (capítulo del
      // alquiler: la empleada caminaba hasta dos metros de Martín y le entregaba el papel desde ahí, de espaldas).
      const previa = lista.filter((x) => x.accion === 'mover' && bajo(x.id) === id && Array.isArray(x.hasta) && num(x.en, 0, 0, segs) <= num(r.en, 0, 0, segs)).pop()
      if (previa && !lista.some((x) => x.accion === 'mover' && bajo(x.id) === a)) {
        const q = previa.hasta as number[], p1 = posiciones.get(a)!
        const d = Math.hypot(q[0] - p1[0], q[1] - p1[1])
        if (d > rango[2] && d > 0.05) {
          previa.hasta = [Math.round((p1[0] + ((q[0] - p1[0]) / d) * rango[1]) * 100) / 100, Math.round((p1[1] + ((q[1] - p1[1]) / d) * rango[1]) * 100) / 100]
          delete previa.ruta
        }
        continue
      }
      if (lista.some((x) => x.accion === 'mover' && (bajo(x.id) === id || bajo(x.id) === a))) continue
      const p0 = posiciones.get(id)!, p1 = posiciones.get(a)!
      const d = Math.hypot(p0[0] - p1[0], p0[1] - p1[1])
      if (d >= rango[0] && d <= rango[2]) continue
      const ux = d > 0.05 ? (p0[0] - p1[0]) / d : 0, uy = d > 0.05 ? (p0[1] - p1[1]) / d : -1
      const hasta = [p1[0] + ux * rango[1], p1[1] + uy * rango[1]]
      const camina = Math.max(0.6, Math.abs(d - rango[1]) / PASO + 0.3)
      const enGesto = num(r.en, 0, 0, segs)
      let enCamina = enGesto - camina
      if (enCamina < 0) {
        enCamina = 0
        if (camina + 0.8 <= segs) r.en = Math.round(camina * 100) / 100
      }
      lista.unshift({ id, accion: 'mover', hasta, en: Math.round(enCamina * 100) / 100, dura: Math.round(camina * 100) / 100, _cerca: { id: a, dist: rango[1] } })
    }
    return lista
  }
  /** Corre la cámara (girándola alrededor de lo que mira, o alejándola) si quedó a menos de un metro de una persona. */
  const fueraDelPaso = (cam: Camara3d, pasos: [number, number][]) => {
    const cerca = (c: number[]) => pasos.some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 1.0)
    const metida = (c: number[]) => OBST.some((o) => dentro(o, c[0], c[1], 0.15))
    // Alguien entre la cámara y lo que mira (06/12/2026: la nuca de Martín ocupaba todo el cuadro al mirar las cuotas).
    const tapa = (c: number[], h: number[]) => {
      const vx = h[0] - c[0], vy = h[1] - c[1], l2 = vx * vx + vy * vy || 1
      return pasos.some((p) => {
        if (Math.hypot(p[0] - h[0], p[1] - h[1]) < 0.6) return false
        const t = ((p[0] - c[0]) * vx + (p[1] - c[1]) * vy) / l2
        return t > 0.05 && t < 0.85 && Math.hypot(c[0] + t * vx - p[0], c[1] + t * vy - p[1]) < 0.5
      })
    }
    for (const [clave, mira] of [['desde', 'hacia'], ['hasta', 'hacia_final']] as const) {
      const c = cam[clave], h = cam[mira]
      if (!c || !h || (!cerca(c) && !tapa(c, h))) continue
      const dx = c[0] - h[0], dy = c[1] - h[1], d = Math.hypot(dx, dy) || 1, a0 = Math.atan2(dy, dx)
      let puesta = false
      for (const largo of [Math.max(d, 2), Math.max(d, 2) * 1.3, Math.max(d, 2) * 1.6, Math.max(d * 0.8, 1.5)]) {
        for (const giro of [0, 20, -20, 40, -40, 60, -60, 90, -90]) {
          const a = a0 + (giro * Math.PI) / 180
          const x = h[0] + Math.cos(a) * largo, y = h[1] + Math.sin(a) * largo
          const nuevo = [x, y, c[2]]
          if (Math.abs(x) > limCam.x || Math.abs(y) > limCam.y || cerca(nuevo) || metida(nuevo) || tapa(nuevo, h)) continue
          cam[clave] = [Math.round(x * 100) / 100, Math.round(y * 100) / 100, c[2]]
          puesta = true
          break
        }
        if (puesta) break
      }
    }
    // Si en su recorrido (de "desde" a "hasta") pasa por donde camina alguien, la cámara casi no se mueve.
    const [d0, d1] = [cam.desde, cam.hasta]
    if ([0.25, 0.5, 0.75].some((k) => cerca([d0[0] + (d1[0] - d0[0]) * k, d0[1] + (d1[1] - d0[1]) * k]))) {
      cam.hasta = [Math.round((d0[0] + (d1[0] - d0[0]) * 0.15) * 100) / 100, Math.round((d0[1] + (d1[1] - d0[1]) * 0.15) * 100) / 100, d1[2]]
    }
  }
  /**
   * Lo que la historia dice que pasa en esta escena y el director no puso (desglose): se agrega en orden, a tiempo de
   * persona. Quien entra camina desde la puerta; quien desembala, abre o mira algo se acerca primero; lo que se rompe
   * echa humo y quien lo ve niega con la cabeza.
   */
  const faltantes = (i: number, crudas: unknown[], segs: number): Record<string, unknown>[] => {
    const e = desglose[i]
    if (!e) return []
    const hay = crudas.map((a) => (a ?? {}) as Record<string, unknown>)
    const tiene = (accion: string, id?: string) => hay.some((a) => a.accion === accion && (!id || String(a.id ?? '').toLowerCase() === id))
    const out: Record<string, unknown>[] = []
    const pos = new Map(posiciones)
    let t = 0.2
    const r2 = (v: number) => Math.round(v * 100) / 100
    // Las caminatas que ya puso el director cuentan: se sale desde donde terminan y cuando terminan (06/12/2026, capítulo
    // del alquiler: se agregaba otra caminata al mismo tiempo, desde el lugar de partida, y Martín quedaba fuera de cuadro).
    const libreDesde = new Map<string, number>()
    for (const a of hay.filter((x) => x.accion === 'mover' && Array.isArray(x.hasta)).sort((x, y) => Number(x.en ?? 0) - Number(y.en ?? 0))) {
      const pid = String(a.id ?? '').toLowerCase()
      pos.set(pid, a.hasta as number[])
      libreDesde.set(pid, Math.max(libreDesde.get(pid) ?? 0, Number(a.en ?? 0) + Number(a.dura ?? 0)))
    }
    const lugarDe = (o: Objeto3d) => (o.id && (pos.get(o.id) ?? movidos.get(o.id))) || [o.x, o.y]
    /** Que quien actúa esté a menos de un metro y medio de lo que toca: si no, camina hasta ahí. */
    const acercar = (pid: string, ob: Objeto3d, dist = 1.0) => {
      const p0 = pos.get(pid), q = lugarDe(ob)
      if (!p0) return
      const d = Math.hypot(p0[0] - q[0], p0[1] - q[1])
      if (d <= dist + 0.6) return
      const hasta = [r2(q[0] + ((p0[0] - q[0]) / d) * dist), r2(q[1] + ((p0[1] - q[1]) / d) * dist)]
      const dura = r2((d - dist) / PASO + 0.3)
      const en = Math.max(t, libreDesde.get(pid) ?? 0)
      if (en + dura > segs - 0.3) return
      out.push({ id: pid, accion: 'mover', hasta, en: r2(en), dura })
      pos.set(pid, hasta)
      t = en + dura
    }
    for (const a of e.acciones) {
      const pid = quienEs.get(a.quien) ?? (a.quien === 'protagonista' ? undefined : a.quien)
      const ob = buscar(a.objeto)
      if (t > segs - 0.6) break
      switch (a.accion) {
        case 'entrar': {
          if (!pid || tiene('mover', pid)) break
          const destino = entradas.get(pid)
          if (destino && i === 0) {
            const p0 = pos.get(pid) ?? destino
            const dura = r2(Math.hypot(destino[0] - p0[0], destino[1] - p0[1]) / PASO + 0.3)
            out.push({ id: pid, accion: 'mover', hasta: destino, en: r2(t), dura })
            pos.set(pid, destino)
            t += dura
          } else if (!afuera) {
            // A mitad de la historia: aparece en la puerta en el corte y camina hacia adentro.
            const [px, py] = puertaDe()
            const adentro = [r2(px + (px < 0 ? 2 : -2)), py]
            out.push({ id: pid, accion: 'mover', hasta: [px, py], en: 0, dura: 0.1, _salto: true })
            out.push({ id: pid, accion: 'mover', hasta: adentro, en: 0.15, dura: r2(2 / PASO + 0.3) })
            pos.set(pid, adentro)
            t = Math.max(t, 0.15 + 2 / PASO)
          }
          break
        }
        case 'llevar': {
          const caja = cajaDe(a.objeto)
          if (!pid || !caja?.id || tiene('llevar', pid)) break
          out.push({ id: pid, accion: 'llevar', objeto: caja.id, en: 0, dura: segs })
          break
        }
        case 'desembalar': {
          const caja = cajaDe(a.objeto)
          if (!caja?.id || tiene('desembalar', caja.id)) break
          if (pid) acercar(pid, caja, 0.6 + (caja.medidas?.[1] ?? 0.6) / 2)
          out.push({ id: caja.id, accion: 'desembalar', objeto: caja.contiene, en: r2(t), dura: 1.6 })
          t += 1.8
          break
        }
        case 'abrir': {
          const o = ob ?? cajaDe(a.objeto)
          if (!o?.id || tiene('abrir', o.id)) break
          if (pid) acercar(pid, o, 0.9)
          out.push({ id: o.id, accion: 'abrir', en: r2(t), dura: 1 })
          t += 1.1
          break
        }
        case 'romper': {
          if (!ob?.id || tiene('romper', ob.id)) break
          out.push({ id: ob.id, accion: 'romper', en: r2(t), dura: 2.5 })
          if (pid && !tiene('negar', pid)) out.push({ id: pid, accion: 'negar', a: ob.id, en: r2(t + 0.8), dura: 2 })
          t += 2.2
          break
        }
        case 'caer': {
          const quien = ob?.id ?? pid
          if (!quien || tiene('caer', quien)) break
          out.push({ id: quien, accion: 'caer', en: r2(t), dura: 0.8 })
          t += 1
          break
        }
        case 'chocar': {
          const autos = objetos.filter((o) => o.tipo === 'auto' && o.id)
          const auto = ob?.tipo === 'auto' ? ob : autos[0]
          const contra = buscar(a.a) ?? objetos.find((o) => o.id === quienEs.get(a.a ?? '')) ?? autos.find((o) => o !== auto)
          if (!auto?.id || !contra?.id || tiene('chocar', auto.id)) break
          out.push({ id: auto.id, accion: 'chocar', a: contra.id, en: r2(t), dura: 1.6 })
          t += 2
          break
        }
        case 'mirar': {
          if (!pid || !ob?.id || tiene('pensar', pid)) break
          acercar(pid, ob, 1.2)
          out.push({ id: pid, accion: 'pensar', a: ob.id, en: r2(t), dura: 1.8 })
          t += 1.8
          break
        }
        default: {
          // Gestos entre personas (entregar, firmar, dar la mano, hablar, gritar, celebrar).
          if (!pid || tiene(a.accion, pid)) break
          const otro = (a.a && (quienEs.get(a.a) ?? buscar(a.a)?.id)) || [...posiciones.keys()].find((k) => k !== pid)
          out.push({ id: pid, accion: a.accion, ...(otro && a.accion !== 'celebrar' && a.accion !== 'firmar' ? { a: otro } : {}), en: r2(t), dura: 1.8 })
          t += 1.8
        }
      }
    }
    return out
  }
  const tomasCrudas = Array.isArray(m.tomas) ? m.tomas : []
  // Dirección: el video lo cuentan las personas. Hasta un tercio de las tomas sobre un objeto, nunca dos seguidas
  // ni la primera; el resto, planos de los personajes (como los explicativos profesionales).
  // El protagonista primero (Martín en la serie): es el sujeto por defecto y el del cierre.
  const personas = objetos.filter((o) => o.tipo === 'persona' || o.tipo === 'persona_sentada')
    .sort((a, b) => Number(b.id === 'martin') - Number(a.id === 'martin'))
  // Ninguna toma solo sobre un objeto (05/12/2026): sin personas en cuadro, Marco las vio como tomas vacías. El objeto
  // se ve igual, al lado de quien lo usa.
  const maxObjetos = 0
  let tomasObjeto = 0
  let objetoAntes = false
  const tomas: Toma3d[] = locuciones.map((locucion, i) => {
    const t0 = (tomasCrudas[i] && typeof tomasCrudas[i] === 'object' ? tomasCrudas[i] : {}) as Record<string, unknown>
    // En orden de tiempo: con dos caminatas en desorden, la posición final quedaba en la primera y la toma siguiente
    // apuntaba a un rincón vacío (06/12/2026, v9).
    const crudas0 = (Array.isArray(t0.acciones) ? [...t0.acciones] : [])
      .sort((a, b) => Number((a as Record<string, unknown>)?.en ?? 0) - Number((b as Record<string, unknown>)?.en ?? 0))
    const t: Record<string, unknown> = { ...t0, acciones: acercarParaGestos([...crudas0, ...faltantes(i, crudas0, segundosDe(locucion))].slice(0, 10), segundosDe(locucion)) }
    let c = (t.camara && typeof t.camara === 'object' ? t.camara : {}) as Record<string, unknown>
    // Planos: la IA elige qué se ve y el sistema calcula dónde va la cámara (más confiable que coordenadas sueltas).
    // Sin plano (la IA dio menos tomas que escenas o coordenadas sueltas), plano medio del protagonista: la última toma
    // quedaba con la cámara por defecto, a 20 m en la calle, mirando una pared (06/12/2026).
    const plano = de(PLANOS_3D, c.plano) ?? (personas.length ? 'medio' : undefined)
    let sujetoToma: Objeto3d | undefined
    /** La cámara acompaña una caminata: ya va de costado al recorrido, no se corrige por quien camina. */
    let camDeCaminata = false
    let planoToma: typeof PLANOS_3D[number] = plano ?? 'medio'
    if (plano) {
      const idSujeto = String(c.sujeto ?? '').toLowerCase()
      let sujeto = objetos.find((o) => o.id === idSujeto && idSujeto) ?? personas[0]
      let planoFinal: typeof PLANOS_3D[number] = plano
      const esPersona = (o?: Objeto3d) => o?.tipo === 'persona' || o?.tipo === 'persona_sentada'
      // Quién actúa en esta toma (06/12/2026: mientras Martín abría la caja, la cámara mostraba al abogado parado).
      const crudasToma = (Array.isArray(t.acciones) ? t.acciones : []).map((a) => (a ?? {}) as Record<string, unknown>)
      const actores = personas.filter((p) => p.id && crudasToma.some((a) => String(a.id ?? '').toLowerCase() === p.id))
      const sobre = (ob: Objeto3d) => actores.find((p) => crudasToma.some((a) => String(a.id ?? '').toLowerCase() === p.id &&
        [a.a, a.objeto].some((v) => String(v ?? '').toLowerCase() === ob.id)))
      if (sujeto && !esPersona(sujeto) && sujeto.tipo !== 'edificio' && personas.length &&
        (i === 0 || i === locuciones.length - 1 || objetoAntes || tomasObjeto >= maxObjetos)) {
        // Se cambia por un personaje: quien hace algo con ese objeto, o quien actúa, o el protagonista.
        // El cierre es del protagonista (el remate de la historia), en plano medio.
        const ultima = i === locuciones.length - 1
        sujeto = (!ultima && (sobre(sujeto) ?? actores[0])) || personas[0]
        planoFinal = i === 0 ? 'general' : ultima || i % 2 ? 'medio' : 'primer_plano'
      } else if (esPersona(sujeto) && actores.length && !actores.includes(sujeto)) {
        // Una persona que no hace nada en la toma no es el sujeto si otro está actuando (salvo que le hablen a ella).
        const leHablan = crudasToma.some((a) => String(a.a ?? '').toLowerCase() === sujeto!.id)
        if (!leHablan) sujeto = actores.find((p) => p.id === 'martin') ?? actores[0]
      }
      sujetoToma = sujeto
      planoToma = planoFinal
      const deObjeto = !!sujeto && !esPersona(sujeto) && sujeto.tipo !== 'edificio'
      if (deObjeto) tomasObjeto++
      objetoAntes = deObjeto
      // Plano de dos: si el sujeto le habla, grita o entrega algo a otro (o la IA pide "con"), en plano medio o general
      // se ven los dos de costado, como en una película; si no, se veía a uno solo hablando y no se entendía con quién.
      const pareja = sujeto && esPersona(sujeto) && planoFinal !== 'primer_plano' && planoFinal !== 'detalle'
        ? companero(sujeto, String(c.con ?? '').toLowerCase(), Array.isArray(t.acciones) ? t.acciones : []) : undefined
      // Si el sujeto camina en esta toma, la cámara acompaña la caminata (06/12/2026: con la caja, el plano de dos con
      // la caja dejaba la cámara pegada a su nuca); si no, plano de dos o el plano pedido.
      const camina = sujeto && esPersona(sujeto) && !sujeto.pared ? crudasToma
        .find((a) => a.accion === 'mover' && String(a.id ?? '').toLowerCase() === sujeto!.id && Array.isArray(a.hasta)) : undefined
      let deCaminata: Record<string, unknown> | null = null
      let llega: number[] | undefined
      const ahora = sujeto ? posiciones.get(sujeto.id ?? '') ?? [sujeto.x, sujeto.y] : [0, 0]
      // Si solo se acerca a otro para un gesto (entregar, dar la mano), va el plano de dos: se entiende mejor.
      if (sujeto && camina && !(pareja && camina._cerca)) {
        llega = sujeto.id && posiciones.has(sujeto.id) ? destinoLibre(sujeto.id, camina.hasta, camina._cerca as { id: string; dist: number } | undefined) : [num((camina.hasta as unknown[])[0], sujeto.x, -limX, limX), num((camina.hasta as unknown[])[1], sujeto.y, -limY, limY)]
        const empuja = crudasToma.some((a) => a.accion === 'llevar' && String(a.id ?? '').toLowerCase() === sujeto!.id &&
          objetos.some((o) => o.id === String(a.objeto ?? '').toLowerCase() && o.tipo === 'caja'))
        deCaminata = camaraDeCaminata(ahora, llega, empuja)
      }
      if (deCaminata) {
        camDeCaminata = true
        c = deCaminata
      } else if (sujeto && pareja) {
        // Desde el lado del protagonista (el que llega al mostrador), no desde atrás de quien atiende.
        const prota = posiciones.get(personas[0]?.id ?? '')
        const conObjeto = parejaConObjeto
        const par = ultimaPareja && prota && ultimaPareja[1][0] === prota[0] && ultimaPareja[1][1] === prota[1]
          ? [ultimaPareja[1], ultimaPareja[0]] : ultimaPareja
        c = (par && porEncimaDelMueble(par[0], par[1])) || { ...encuadrar(pareja, 'medio', 'frente', 'acercar', true) }
        // Con un objeto alto (la heladera, la caja), la cámara del lado de la persona: del otro, el objeto la tapaba.
        if (conObjeto && ultimaPareja) c = delLadoDe(c, ultimaPareja[0], ultimaPareja[1])
      } else if (sujeto) {
        c = { ...encuadrar(sujeto, planoFinal, de(LADOS_3D, c.lado) ?? 'frente', de(MOVIMIENTOS_3D, c.movimiento) ?? 'acercar') }
        if (camina && llega) {
          const dx = llega[0] - ahora[0], dy = llega[1] - ahora[1]
          const final = (q: unknown) => { const v = q as number[]; return [v[0] + dx, v[1] + dy, v[2]] }
          c = { ...c, hasta: final(c.hasta), hacia_final: final(c.hacia_final) }
        }
      }
    }
    const desde = punto(c.desde, [0, -largo / 2 + 1, 1.6], limCam)
    const hacia = punto(c.hacia, [0, largo / 2, 1.4], limMira)
    const hasta = punto(c.hasta, desde, limCam)
    const haciaFinal = punto(c.hacia_final, hacia, limMira)
    // Que el recorrido se note: si la cámara casi no se mueve ni gira, un acercamiento de un metro y medio.
    const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    if (dist(desde, hasta) < 0.3 && dist(hacia, haciaFinal) < 0.5) {
      const dir = [hacia[0] - desde[0], hacia[1] - desde[1], hacia[2] - desde[2]]
      const l = Math.hypot(...dir) || 1
      hasta.splice(0, 3, ...punto(desde.map((v, k) => v + (dir[k] / l) * 1.5), desde, limCam))
    }
    const segs = segundosDe(locucion)
    const inicioToma = new Map(posiciones)
    const rotInicio = new Map(rotaciones)
    const acciones: Accion3d[] = []
    /** Quien empuja una caja grande en esta toma (la de la heladera): camina sin esquivarla. */
    const cajaQueLleva = new Map<string, Objeto3d>()
    for (const a of Array.isArray(t.acciones) ? t.acciones.slice(0, 12) : []) {
      const r = (a ?? {}) as Record<string, unknown>
      const caja = r.accion === 'llevar' ? objetos.find((o) => o.id === String(r.objeto ?? '').toLowerCase() && o.medidas) : undefined
      if (caja) cajaQueLleva.set(String(r.id ?? '').toLowerCase(), caja)
    }
    for (const a of Array.isArray(t.acciones) ? t.acciones.slice(0, 12) : []) {
      const r = (a ?? {}) as Record<string, unknown>
      const accion = de(ACCIONES_3D, r.accion)
      const id = String(r.id ?? '').toLowerCase()
      if (!accion || !ids.has(id) || !accionConSentido(accion, tipos.get(id) ?? '')) continue
      const x: Accion3d = { id, accion, en: num(r.en, 0, 0, Math.max(0, segs - 0.8)), dura: num(r.dura, ES_GESTO(accion) ? 1.8 : 1, 0.3, ES_GESTO(accion) ? 6 : 3) }
      if (r.valor != null && !ES_GESTO(accion)) x.valor = num(r.valor, 1, accion === 'girar' ? -720 : -60, accion === 'girar' ? 720 : 60)
      if (ES_GESTO(accion)) {
        x.dura = Math.min(x.dura, Math.max(0.6, segs - x.en))
        const a = String(r.a ?? '').toLowerCase()
        if (a !== id && posiciones.has(a)) {
          x.a = a
          const p0 = posiciones.get(id), p1 = posiciones.get(a)
          if (p0 && p1) {
            rotaciones.set(id, Math.round((Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1])) * 180) / Math.PI))
            // Quien escucha también se gira hacia quien le habla (antes quedaba mirando a la cámara).
            rotaciones.set(a, Math.round((Math.atan2(p0[0] - p1[0], -(p0[1] - p1[1])) * 180) / Math.PI))
          }
        } else if (a !== id && ids.has(a) && ['pensar', 'negar', 'senalar', 'cabizbajo', 'celebrar'].includes(accion)) {
          // Mira o señala un objeto (la heladera rota): Blender lo gira hacia él. La cámara lo sabe, para tomarlo de
          // frente y no de nuca (06/12/2026, v8).
          x.a = a
          const p0 = posiciones.get(id), ob = objetos.find((o) => o.id === a)
          const p1 = ob ? movidos.get(a) ?? [ob.x, ob.y] : undefined
          if (p0 && p1 && Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.2) rotaciones.set(id, Math.round((Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1])) * 180) / Math.PI))
        }
        const dice = textoGlobo(r.dice)
        if (dice && etiquetaFiel(dice, locucion) && ['gritar', 'hablar', 'negar', 'celebrar', 'senalar'].includes(accion)) x.dice = dice
        const objeto = String(r.objeto ?? '').toLowerCase()
        if (accion === 'llevar') {
          if (!['caja', 'documento', 'papeles'].includes(tipos.get(objeto) ?? '')) continue
          x.objeto = objeto
        }
      }
      if (accion === 'chocar' || accion === 'desembalar') {
        const otro = String((accion === 'chocar' ? r.a : r.objeto) ?? '').toLowerCase()
        if (otro && ids.has(otro) && otro !== id) { if (accion === 'chocar') x.a = otro; else x.objeto = otro }
        else if (accion === 'chocar') continue
      }
      if (accion === 'mover' && r._salto && posiciones.has(id)) {
        // Aparece en la puerta en el corte (sin caminar ni buscar camino).
        x.hasta = [num((r.hasta as unknown[])?.[0], 0, -limX, limX), num((r.hasta as unknown[])?.[1], 0, -limY, limY)]
        x.salto = true
        x.dura = 0.1
        posiciones.set(id, x.hasta)
      } else if (accion === 'mover') {
        if (posiciones.has(id)) {
          // Una persona camina de a una caminata: la que arranca antes de que termine la anterior espera (si dos se
          // superponen, Blender mezcla los recorridos y la persona sale del cuadro).
          const finAnterior = Math.max(0, ...acciones.filter((a) => a.accion === 'mover' && a.id === id).map((a) => a.en + a.dura))
          if (x.en < finAnterior - 0.05) {
            if (finAnterior > segs - 0.6) continue
            x.en = Math.round(finAnterior * 100) / 100
          }
          const cerca = r._cerca as { id: string; dist: number } | undefined
          x.hasta = destinoLibre(id, r.hasta, cerca)
          // Caminar hasta donde ya está no es caminar: Blender lo giraba hacia cualquier lado (capítulo del alquiler,
          // Martín quedaba de espaldas al mirar el celular).
          const yaEsta = posiciones.get(id)!
          if (Math.hypot((x.hasta as number[])[0] - yaEsta[0], (x.hasta as number[])[1] - yaEsta[1]) < 0.2) continue
          // Camina esquivando muebles y personas, a paso de persona (si la toma no alcanza, más rápido).
          const empuja = cajaQueLleva.get(id)
          const ruta = rutaDe(id, x.hasta as [number, number], cerca?.id, empuja ? [empuja.id!, ...(empuja.contiene ? [empuja.contiene] : [])] : [])
          const largoCamino = largoDe((posiciones.get(id) ?? x.hasta) as [number, number], ruta ?? [x.hasta as [number, number]])
          if (ruta) x.ruta = ruta
          if (cerca) x.mira = cerca.id
          x.dura = Math.round(Math.min(Math.max(x.dura, largoCamino / PASO), Math.max(x.dura, segs - x.en)) * 100) / 100
          // La caminata termina dentro de la toma (06/12/2026: seguía en la siguiente y la cámara de esa toma apuntaba
          // adonde todavía no había llegado): si no entra, arranca antes y, si hace falta, camina más rápido.
          if (x.en + x.dura > segs) {
            x.en = Math.round(Math.max(0, segs - x.dura) * 100) / 100
            x.dura = Math.round(Math.max(0.6, Math.min(x.dura, segs - x.en)) * 100) / 100
          }
          // Al llegar mira hacia donde caminaba (o a quien vino a ver): la cámara del corte siguiente lo toma de frente.
          const tramo = [(posiciones.get(id) ?? x.hasta) as number[], ...((x.ruta ?? []) as number[][])]
          const previo = tramo.length > 1 ? tramo[tramo.length - 2] : tramo[0]
          const vista = (cerca && posiciones.get(cerca.id)) || previo
          const vx = (cerca ? vista[0] - x.hasta[0] : x.hasta[0] - previo[0]), vy = (cerca ? vista[1] - x.hasta[1] : x.hasta[1] - previo[1])
          if (Math.hypot(vx, vy) > 0.1) rotaciones.set(id, Math.round((Math.atan2(vx, -vy) * 180) / Math.PI))
          posiciones.set(id, x.hasta)
        } else x.hasta = [num((r.hasta as unknown[])?.[0], 0, -limX, limX), num((r.hasta as unknown[])?.[1], 0, -limY, limY)]
      }
      acciones.push(x)
    }
    // Lo embalado no se abre ni se rompe antes de sacarlo de la caja (06/12/2026, v8: la heladera se abría adentro de
    // la caja): pasa a después de desembalar o, si todavía no se desembaló, se saca.
    for (let k = acciones.length - 1; k >= 0; k--) {
      const a = acciones[k]
      const caja = objetos.find((o) => o.tipo === 'caja' && o.contiene === a.id)
      if (!caja || desembalados.has(a.id) || !['abrir', 'romper', 'caer', 'mover'].includes(a.accion)) continue
      const des = acciones.find((b) => b.accion === 'desembalar' && b.id === caja.id)
      const fin = des ? des.en + des.dura : Infinity
      if (a.en >= fin) continue
      if (fin + 0.4 < segs) { a.en = Math.round(fin * 100) / 100; a.dura = Math.min(a.dura, Math.round((segs - fin) * 100) / 100) }
      else acciones.splice(k, 1)
    }
    for (const b of acciones) if (b.accion === 'desembalar') { const c = objetos.find((o) => o.id === b.id); if (c?.contiene) desembalados.add(c.contiene) }
    // Un giro de quien en la misma toma mira o le habla a algo lo dejaba de espaldas (06/12/2026, v8: «Ahí lo ve» con
    // Martín de nuca): Blender ya lo gira hacia lo que mira, así que el giro se saca.
    for (let k = acciones.length - 1; k >= 0; k--) {
      const g = acciones[k]
      // También quien escucha: alguien le habla y se gira hacia él.
      if (g.accion === 'girar' && acciones.some((b) => (b.id === g.id || b.a === g.id) && b.a && ES_GESTO(b.accion))) acciones.splice(k, 1)
    }
    // Quien lleva algo en brazos lo lleva mientras camina (se iba con los brazos estirados y la caja quedaba atrás).
    for (const l of acciones.filter((a) => a.accion === 'llevar')) {
      const camina = acciones.filter((a) => a.accion === 'mover' && a.id === l.id && !a.salto).pop()
      if (camina) {
        l.en = Math.min(l.en, camina.en)
        l.dura = Math.max(l.dura, Math.min(segs - l.en, camina.en + camina.dura - l.en + 0.4))
        // Donde queda lo que llevaba: delante de quien lo trajo (Blender lo apoya ahí, LLEVA_FIN).
        const ruta = (camina.ruta ?? [camina.hasta!]) as number[][]
        const fin = ruta[ruta.length - 1], previo = ruta.length > 1 ? ruta[ruta.length - 2] : (inicioToma.get(l.id) ?? fin)
        const d = Math.hypot(fin[0] - previo[0], fin[1] - previo[1]) || 1
        const caja = objetos.find((o) => o.id === l.objeto)
        const delante = 0.45 + (caja?.medidas?.[1] ?? 0) / 2
        if (l.objeto) movidos.set(l.objeto, [Math.round((fin[0] + ((fin[0] - previo[0]) / d) * delante) * 100) / 100, Math.round((fin[1] + ((fin[1] - previo[1]) / d) * delante) * 100) / 100])
        if (caja?.contiene && l.objeto) movidos.set(caja.contiene, movidos.get(l.objeto)!)
        // Los muebles que se mueven tapan donde quedan, no donde estaban (06/12/2026, v9: la heladera desembalada quedó
        // entre la cámara del corte y Martín, y Blender acercó la cámara hasta su cabeza).
        for (const id of [l.objeto, caja?.contiene]) {
          const q = id ? movidos.get(id) : undefined
          if (q) for (const o of OBST) if (o.id === id) { o.x = q[0]; o.y = q[1] }
        }
      }
    }
    // Primero los gestos (giran al personaje y le dan lo que lleva), después lo que se mueve; pero el gesto que se hace
    // al llegar va después de la caminata (Blender lo gira hacia el otro desde donde está en ese momento).
    const alLlegar = (g: Accion3d) => acciones.some((m) => m.accion === 'mover' && (m.id === g.id || m.id === g.a) && g.en >= m.en + m.dura - 0.05)
    const orden = (a: Accion3d) => (ES_GESTO(a.accion) ? (alLlegar(a) ? 2 : 0) : 1)
    acciones.sort((p, q) => orden(p) - orden(q))
    const etiquetas: Etiqueta3d[] = []
    for (const e of Array.isArray(t.etiquetas) ? t.etiquetas.slice(0, 4) : []) {
      const r = (e ?? {}) as Record<string, unknown>
      const texto = textoSeguro(r.texto, 26)
      if (!texto || !etiquetaFiel(texto, locucion) || !etiquetaDicha(texto, locucion) || etiquetas.length >= 1) continue
      const id = String(r.id ?? '').toLowerCase()
      const et: Etiqueta3d = { texto, en: num(r.en, 0.4, 0, Math.max(0, segs - 1)) }
      if (ids.has(id)) et.id = id
      else et.pos = punto(r.pos, [0, 0, 2], { ...limCam, zMin: 0.3 })
      etiquetas.push(et)
    }
    const toma: Toma3d = { camara: { desde, hacia, hasta, hacia_final: haciaFinal, lente: num(c.lente, 28, 16, 85) }, acciones, etiquetas }
    if (sujetoToma && plano) {
      const cortes = cortesDeToma(sujetoToma, planoToma, acciones, segs, inicioToma)
      // Más de una caminata en la toma (06/12/2026, v11: cruzaba al mostrador y entregaba el reclamo de espaldas, con
      // la cámara de la primera caminata): un corte que acompaña cada caminata siguiente y otro al gesto que hace al
      // llegar, que el control de caras deja de frente.
      const r2 = (v: number) => Math.round(v * 100) / 100
      const caminatas = acciones.filter((a) => a.accion === 'mover' && !a.salto && a.hasta && posiciones.has(a.id))
      for (const [n, w] of caminatas.entries()) {
        if (n === 0 && camDeCaminata) continue
        const p0 = posicionEn(w.id, w.en, acciones, inicioToma), p1 = w.hasta as number[]
        const cam = camaraDeCaminata(p0, p1, !!cajaQueLleva.get(w.id))
        if (cam && !cortes.some((k) => Math.abs(k.en - w.en) < 0.8)) cortes.push({ ...(cam as unknown as Camara3d), en: r2(Math.max(0.3, w.en)), _caminata: true } as Camara3d & { en: number })
        const gesto = acciones.find((g) => g.id === w.id && ES_GESTO(g.accion) && g.accion !== 'llevar' && g.en >= w.en + w.dura - 0.3)
        if (!gesto || cortes.some((k) => k.en > w.en + w.dura - 0.3 && k.en <= gesto.en + 0.6)) continue
        const otro = gesto.a ? posicionEn(gesto.a, gesto.en, acciones, inicioToma) : undefined
        const dir = otro ? Math.atan2(otro[1] - p1[1], otro[0] - p1[0]) : Math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        let desde: number[], mira: number[]
        if (otro) {
          // Plano de dos (06/12/2026, capítulo del alquiler: la cámara a 50° del que entregaba dejaba al otro fuera del
          // cuadro vertical): de costado a la línea entre los dos, mirando al medio y lo bastante lejos para que entren
          // los dos; del lado más cerca del centro del cuarto, girado 20° hacia quien hace el gesto (se le ve la cara).
          const d = Math.hypot(otro[0] - p1[0], otro[1] - p1[1])
          const medio = [(p1[0] + otro[0]) / 2, (p1[1] + otro[1]) / 2]
          const largo = Math.max(2.3, d * 1.3 + 1.2)
          const lados = [1, -1].map((sg) => {
            const a = dir + sg * ((90 - 20) * Math.PI) / 180
            return [medio[0] + Math.cos(a) * largo, medio[1] + Math.sin(a) * largo]
          })
          const c = lados.sort((x, y) => Math.hypot(x[0], x[1]) - Math.hypot(y[0], y[1]))[0]
          desde = [r2(c[0]), r2(c[1]), 1.55]
          mira = [r2(medio[0]), r2(medio[1]), 1.35]
        } else {
          const a = dir + (50 * Math.PI) / 180
          desde = [r2(p1[0] + Math.cos(a) * 2.2), r2(p1[1] + Math.sin(a) * 2.2), 1.6]
          mira = [r2(p1[0]), r2(p1[1]), 1.45]
        }
        if (gesto.en < segs - 0.6) cortes.push({ desde, hacia: mira, hasta: desde, hacia_final: mira, lente: 32, en: r2(gesto.en) } as Camara3d & { en: number })
      }
      cortes.sort((x, y) => x.en - y.en)
      if (cortes.length) toma.camara.cortes = cortes
    }
    // Lo que nombra la voz se ve en su momento (06/12/2026, capítulo del alquiler): el celular en la mano con la cámara
    // cerca cuando llega el mensaje, y un plano detalle del papel cuando se lo nombra. Después, vuelve al plano de antes.
    const r2m = (v: number) => Math.round(v * 100) / 100
    const momentos: { en: number; cam: Camara3d; detalle?: boolean; dura: number }[] = []
    let mensajeToma: Grafico3d['mensaje']
    const tCel = momentoDe(locucion, VOZ_CELULAR, segs)
    const personaToma = sujetoToma && (sujetoToma.tipo === 'persona' || sujetoToma.tipo === 'persona_sentada') && sujetoToma.id
      ? sujetoToma.id : objetos.find((o) => o.id === 'martin' || o.id === 'protagonista')?.id
    if (tCel != null && personaToma && !acciones.some((a) => a.accion === 'celular')) {
      const en = r2m(Math.max(0, tCel - 0.3))
      const dura = r2m(Math.min(3.5, segs - en))
      const caminando = acciones.some((a) => a.id === personaToma && a.accion === 'mover' && a.en < en + dura && a.en + a.dura > en)
      if (dura >= 1.2 && !caminando) {
        // Mientras mira el celular no hace otro gesto.
        for (let k = acciones.length - 1; k >= 0; k--) {
          const a = acciones[k]
          if (a.id === personaToma && ES_GESTO(a.accion) && a.en < en + dura && a.en + a.dura > en) acciones.splice(k, 1)
        }
        acciones.push({ id: personaToma, accion: 'celular', en, dura })
        const p = posicionEn(personaToma, en, acciones, inicioToma)
        momentos.push({ en, dura, cam: camaraCelular(p, rotaciones.get(personaToma) ?? rotInicio.get(personaToma) ?? 0) as unknown as Camara3d })
        const msg = mensajeDeLaVoz(locucion)
        if (msg) mensajeToma = { ...msg, en: r2m(en + 0.4) }
      }
    }
    const tPap = momentoDe(locucion, VOZ_PAPEL, segs)
    if (tPap != null) {
      const llevado = (id?: string) => !!id && acciones.some((a) => a.accion === 'llevar' && a.objeto === id && a.en <= tPap + 0.5)
      const papel = objetos.find((o) => (o.tipo === 'documento' || o.tipo === 'papeles') && !llevado(o.id) && mesaDebajo(objetos, o.x, o.y))
      const mesa = papel ? mesaDebajo(objetos, papel.x, papel.y) : null
      const en = r2m(Math.max(0.2, tPap - 0.2))
      const libre = !momentos.some((x) => Math.abs(x.en - tPap) < x.dura + 0.3)
      // Si en ese momento alguien entrega, firma o se da la mano, eso es lo que se ve (el papel pasa de mano en mano).
      const pasaAlgo = acciones.some((a) => ['entregar', 'firmar', 'dar_la_mano', 'llevar'].includes(a.accion) && a.en < en + 1.8 && a.en + a.dura > en)
      // Del lado donde no hay nadie, mirando dónde está cada persona mientras dura el plano.
      const ids = objetos.filter((o) => o.tipo === 'persona' || o.tipo === 'persona_sentada')
      const gente = ids.flatMap((o) => [en, en + 0.9, en + 1.8].map((t) => o.id ? posicionEn(o.id, t, acciones, inicioToma) : [o.x, o.y]))
      const lado = papel ? ladoLibre([papel.x, papel.y], gente) : null
      if (papel && mesa && libre && !pasaAlgo && lado != null && tPap < segs - 1.2) {
        momentos.push({ en, dura: 1.8, detalle: true, cam: camaraDetalle([papel.x, papel.y], ALTO_TAPA[mesa.tipo], lado) as unknown as Camara3d })
      }
    }
    if (momentos.length) {
      const cortesM = [...(toma.camara.cortes ?? [])] as (Camara3d & { en: number; _momento?: boolean; _caminata?: boolean })[]
      for (const mo of momentos) {
        const fin = mo.en + mo.dura
        // La cámara que estaba antes del momento, para volver a ella al terminar.
        const antes = [...cortesM].filter((k) => k.en <= mo.en).pop() ?? toma.camara
        const vuelta = { ...antes, en: r2m(fin) } as Camara3d & { en: number }
        delete (vuelta as { cortes?: unknown }).cortes
        // Los cortes que caían adentro del momento se corren al final (o se sacan si quedan pegados).
        for (let k = cortesM.length - 1; k >= 0; k--) if (cortesM[k].en >= mo.en - 0.3 && cortesM[k].en < fin) cortesM.splice(k, 1)
        cortesM.push({ ...(mo.cam as Camara3d), en: mo.en, ...(mo.detalle ? { _momento: true } : {}) } as Camara3d & { en: number; _momento?: boolean })
        if (fin < segs - 0.6 && !cortesM.some((k) => k.en > fin - 0.2 && k.en < fin + 0.8)) cortesM.push(vuelta)
      }
      cortesM.sort((x, y) => x.en - y.en)
      toma.camara.cortes = cortesM
    }
    // La cámara nunca queda donde pasa o está una persona en esta toma (se metía adentro del que caminaba hacia ella).
    const pasos: [number, number][] = [...inicioToma.values(), ...posiciones.values(), ...extras] as [number, number][]
    for (const a of acciones) {
      if (a.accion !== 'mover') continue
      let p = (inicioToma.get(a.id) ?? a.hasta) as [number, number]
      for (const q of (a.ruta ?? [a.hasta!]) as [number, number][]) {
        const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.25))
        for (let k = 1; k <= n; k++) pasos.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n])
        p = q
      }
    }
    // La cámara de una caminata ya va de costado al recorrido: el paso del propio caminante la sacaba de ahí y la dejaba
    // en el camino de la caja (06/12/2026, v8).
    const deCaminar = (k: Camara3d) => !!(k as Camara3d & { _caminata?: boolean; _momento?: boolean })._caminata || !!(k as Camara3d & { _momento?: boolean })._momento
    for (const cam of [...(camDeCaminata ? [] : [toma.camara]), ...(toma.camara.cortes ?? []).filter((k) => !deCaminar(k))]) fueraDelPaso(cam, pasos)
    for (const k of toma.camara.cortes ?? []) delete (k as Camara3d & { _caminata?: boolean })._caminata
    // Un corte a la misma cámara no es un corte: se saca.
    if (toma.camara.cortes) {
      const igual = (p: Camara3d, q: Camara3d) => JSON.stringify([p.desde, p.hacia]) === JSON.stringify([q.desde, q.hacia])
      const quedan = toma.camara.cortes.filter((c, k, todos) => !igual(c, k ? todos[k - 1] : toma.camara))
      if (quedan.length) toma.camara.cortes = quedan
      else delete toma.camara.cortes
    }
    // Control final de caras (06/12/2026, pedido de Marco: en cada corrida aparecían nucas y heladeras tapando, según
    // el mundo que armaba la IA): en cada plano, si la persona enfocada da la espalda a la cámara o algo alto queda en el
    // medio, la cámara gira alrededor de ella hasta verle la cara. La cámara de una caminata ya va bien y no se toca.
    for (const [k, cam] of [toma.camara, ...(toma.camara.cortes ?? [])].entries()) {
      if (k === 0 && camDeCaminata) continue
      // El plano detalle de un papel mira el papel, no una cara.
      if ((cam as Camara3d & { _momento?: boolean })._momento) { delete (cam as Camara3d & { _momento?: boolean })._momento; continue }
      const en = k === 0 ? 0 : (cam as Camara3d & { en?: number }).en ?? 0
      controlDeCara(cam, (id) => posicionEn(id, en + 0.4, acciones, inicioToma), k === 0 ? rotInicio : rotaciones,
        (id) => acciones.some((a) => a.id === id && a.accion === 'mover' && a.en <= en + 0.4 && a.en + a.dura >= en + 0.4))
    }
    const grafico = validarGrafico(t.grafico, locucion, fuentes, locuciones.slice(0, i).join(' '))
    // Con un gráfico en pantalla, ninguna etiqueta: se amontonaban dos textos.
    if (grafico) { toma.grafico = grafico; toma.etiquetas = [] }
    if (mensajeToma) toma.grafico = { ...(toma.grafico ?? {}), mensaje: mensajeToma }
    const historia = String(t.historia ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    if (historia) toma.historia = historia
    return toma
  })

  racionarEtiquetas(tomas)
  const mundo: Mundo3d = { lugar, ancho, largo, alto, objetos, tomas }
  const cielo = de(COLORES_3D, m.cielo)
  if (afuera && cielo) mundo.cielo = cielo
  const pared = de(COLORES_3D, m.color)
  if (!afuera && pared) mundo.color = pared
  return mundo
}

/**
 * El video en varios lugares, como una historia: el despido en la oficina, la consulta en el estudio. Cada lugar se
 * valida como un mundo aparte con sus escenas; las tomas se reparten en orden hasta cubrir todas las escenas. Los
 * personajes que vuelven mantienen la ropa, el pelo y la piel del primer lugar donde aparecen.
 */
export function validarEscenario3d(crudo: unknown, locuciones: string[], fuentes: string[] = [], desglose: EscenaDesglose[] = []): Mundo3d | null {
  if (!crudo || typeof crudo !== 'object') return null
  const m = crudo as Record<string, unknown>
  const crudas = (Array.isArray(m.partes) ? m.partes : []).filter((x) => x && typeof x === 'object').slice(0, 4) as Record<string, unknown>[]
  if (crudas.length < 2) return validarMundo3d(crudas[0] ?? m, locuciones, fuentes, desglose)
  const partesCrudas = crudas.slice(0, Math.max(1, locuciones.length))
  const cuantas = partesCrudas.map((x) => Math.max(1, Array.isArray(x.tomas) ? x.tomas.length : 1))
  // Las tomas tienen que sumar las escenas: se recorta del lugar con más tomas o se suma al último.
  while (cuantas.reduce((a, b) => a + b, 0) > locuciones.length) {
    const i = cuantas.indexOf(Math.max(...cuantas))
    cuantas[i]--
  }
  cuantas[cuantas.length - 1] += locuciones.length - cuantas.reduce((a, b) => a + b, 0)
  const aspecto = new Map<string, Pick<Objeto3d, 'color' | 'pelo' | 'piel'>>()
  const partes: Mundo3d[] = []
  let desde = 0
  for (const [i, x] of partesCrudas.entries()) {
    const objetos = (Array.isArray(x.objetos) ? x.objetos : []).map((o) => {
      const r = (o ?? {}) as Record<string, unknown>
      const previo = aspecto.get(String(r.id ?? '').toLowerCase())
      return previo && (r.tipo === 'persona' || r.tipo === 'persona_sentada') ? { ...r, ...previo } : r
    })
    const tomas = (Array.isArray(x.tomas) ? x.tomas : []).slice(0, cuantas[i])
    const parte = validarMundo3d({ ...x, objetos, tomas }, locuciones.slice(desde, desde + cuantas[i]), fuentes, desglose.slice(desde, desde + cuantas[i]))
    if (!parte) return null
    for (const o of parte.objetos) {
      if (o.id && (o.tipo === 'persona' || o.tipo === 'persona_sentada') && !aspecto.has(o.id)) {
        aspecto.set(o.id, { color: o.color, pelo: o.pelo, piel: o.piel })
      }
    }
    partes.push(parte)
    desde += cuantas[i]
  }
  const todas = partes.flatMap((x) => x.tomas)
  racionarEtiquetas(todas)
  return { ...partes[0], tomas: todas, partes }
}

/**
 * En un capítulo de la serie, el protagonista es «martin» aunque el director lo llame de otra forma (06/12/2026: lo
 * llamó «protagonista» y salió con otra ropa). Renombra la primera persona que no es el abogado en todo el mundo.
 */
export function protagonistaEsMartin(mundo: unknown): void {
  const partes = ((mundo as { partes?: unknown[] })?.partes ?? [mundo]) as Record<string, unknown>[]
  const personas = partes.flatMap((p) => (Array.isArray(p?.objetos) ? p.objetos : []) as Record<string, unknown>[])
    .filter((o) => o && (o.tipo === 'persona' || o.tipo === 'persona_sentada'))
  if (personas.some((o) => String(o.id ?? '').toLowerCase() === 'martin')) return
  const viejo = String((personas.find((o) => String(o.id ?? '').toLowerCase() === 'protagonista') ??
    personas.find((o) => o.id && String(o.id).toLowerCase() !== 'abogado'))?.id ?? '')
  if (!viejo) return
  const CLAVES = new Set(['id', 'a', 'sujeto', 'con', 'objeto', 'mira'])
  const cambiar = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(cambiar); return }
    if (!v || typeof v !== 'object') return
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (CLAVES.has(k) && typeof x === 'string' && x.toLowerCase() === viejo.toLowerCase()) (v as Record<string, unknown>)[k] = 'martin'
      else cambiar(x)
    }
  }
  cambiar(mundo)
}

/** La respuesta entera de la IA (JSON con el mundo). */
export function leerMundo3d(crudo: string | null, locuciones: string[], fuentes: string[] = [], desglose: EscenaDesglose[] = []): Mundo3d | null {
  if (!crudo) return null
  try {
    const j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, ''))
    const mundo = (j as { mundo?: unknown })?.mundo ?? j
    if (esCapituloMartin(locuciones)) protagonistaEsMartin(mundo)
    return validarEscenario3d(mundo, locuciones, fuentes, desglose)
  } catch {
    return null
  }
}

export const ESCENARIO_SYSTEM = `Sos director de animación. Para un video corto de un estudio jurídico armás el mundo 3D
low-poly (como una maqueta animada, con personajes y muebles simples) y una toma por escena del guion. El video tiene que
entenderse SIN SONIDO: quien mira tiene que saber dónde están, quién es quién y qué le pasa al protagonista.

LUGARES. La historia cambia de lugar cuando cambia el momento: dos o tres lugares, en el orden del guion (ej. "oficina"
para el despido, "estudio" para la consulta, la "oficina" otra vez o la "calle" para el final). Cada lugar es una
parte con sus objetos y sus tomas; las tomas de todas las partes suman una por escena, en orden. Los personajes que
vuelven usan el mismo "id" y la misma ropa en cada parte (el protagonista está en todas). Dentro de un lugar el mundo es
continuo: lo que cambia en una toma queda así en las siguientes. Cada lugar se tiene que reconocer en el primer plano
general: la oficina con escritorios, computadoras y cajas; el estudio con el escritorio del abogado, estantes con libros
y el cartel ESTUDIO JURÍDICO; el tribunal con estrado y bancos.
Cada toma tiene que MOSTRAR lo que dice la voz: alguien hace algo, no solo un lugar.

HISTORIA ANTES QUE NADA. Pensá el video como una escena de película con un elenco fijo: la persona del caso (el
protagonista: quien fue despedido, la clienta, el inquilino) y, si hace falta, quien la ayuda (el abogado) o la otra
parte (el empleador). Cada toma lleva "historia": una oración con lo que ve el público, que ilustra literalmente lo que
dice la voz en esa escena (ej. «El abogado le muestra a Laura el recibo de sueldo sobre el escritorio», «Laura cuenta
con los dedos y aparecen tres monedas», «El empleador le entrega a Martín una carta»). Después, las acciones y la
cámara hacen exactamente eso. Nada simbólico sin explicación: no hay cosas que se parten, saltan o giran porque sí.
Saltar es solo de una persona contenta (una buena noticia); partir, solo un edificio o una caja cuando la voz habla de
dividir; inclinar, solo la balanza cuando la voz habla de justicia o de equilibrio. Lo colgado en la pared no se mueve.
Lo que aparece (monedas, documento, papeles, caja) es lo que nombra la voz, al lado del personaje y a la vista.
La cámara mira a quien hace la acción de esa toma.

ACCIONES QUE SE RECONOCEN SIN AUDIO. Cada toma con personas lleva al menos un gesto de cuerpo que cuente la escena,
como en una película muda: gritar (enojado, inclinado y señalando; un despido es el jefe que le grita al empleado),
senalar, cabizbajo (triste, cabeza baja: quien recibe una mala noticia), entregar (estira el brazo: una carta, un
recibo, un sobre), dar_la_mano (un acuerdo, recibir a alguien), celebrar (brazos arriba: ganó, cobró), golpear_mesa
(bronca, reclamo), pensar (mano al mentón: una duda), firmar (inclinado sobre la mesa: un contrato, un telegrama),
negar y asentir (con la cabeza), hablar, llevar (en brazos una caja, documento o papeles; con "objeto": su id; si en la
misma toma se mueve, se va cargándolo: el despedido que se va con su caja). Gestos: { "id": quien lo hace, "accion",
"a": id de a quién se dirige (se gira hacia él), "dice": globo de diálogo de hasta 30 letras solo para gritar, hablar,
negar, celebrar o senalar (ej. «¡Estás despedido!», «¿Y mi indemnización?»), "en", "dura" (1,5 a 4 s) }. Un globo
por video o dos, en el momento más fuerte. El sistema corta la cámara: al que hace el gesto y a quien lo recibe.

EL ABOGADO DEL ESTUDIO: cuando la historia llega a la consulta, aparece el abogado del estudio con id "abogado" (siempre
el mismo: traje navy y pelo rubio; no lo cambies; nadie más es rubio). Es quien explica y resuelve; la persona del caso es otra.

LA SERIE «LOS CASOS DE MARTÍN»: si el protagonista es Martín, su id es "martin" en todos los lugares y tomas. Siempre
se ve igual (camisa celeste, pelo castaño): no le pongas "color" ni "pelo", el sistema se los fija.

Coordenadas en metros: x de izquierda a derecha (0 al centro), y en profundidad (el fondo, "norte", está en y = largo/2;
la entrada en y = -largo/2), z hacia arriba (0 es el piso). Todo se apoya solo en el piso; "rot" gira en grados (0 = de
frente a la cámara que está en el sur).

Lugares: tribunal, oficina, estudio, biblioteca, sala (la casa del protagonista: living o cocina), espera (adentro, con
paredes norte, oeste y este) o calle, obra (afuera, con cielo).
Objetos adentro: mesa, escritorio, silla, banco, estrado, estante, cuadro, ventana, puerta, cartel_pared (con "texto"),
columna, lampara, planta, computadora (va sobre un escritorio o una mesa: las mismas x e y; el escritorio ya trae
una pantalla y papeles), impresora, archivero, sofa, pizarra (rotafolio), mostrador (atención al público); de una casa:
heladera, cocina, lavarropas, televisor, cama, sillon, notebook (sobre una mesa).
LO QUE NO ESTÁ EN LA LISTA SE FABRICA: {"tipo":"libre","id","nombre","x","y","rot","piezas":[...]} con 3 a 16 piezas
{ "forma": caja | cil | bola, "x", "y", "z" (centro, z desde el piso), "an", "pr", "al" (metros), "color" } a escala
real, frente hacia -y (un microondas, una bicicleta, una moto, una silla de ruedas, un andamio). Si recibís el
desglose con piezas, usalas tal cual.
EMBALADO: lo que llega en su caja va con una "caja" en el mismo lugar con "contiene": id del objeto (se arma a su
medida y lo tapa hasta que la desembalan). Lo que la historia nombra (la heladera
que se rompió, el lavarropas, la tele) tiene que estar en el lugar, cerca del protagonista y a la vista: con su "id"
igual al tipo ("heladera"), para que la cámara y las acciones lo encuentren. Los de pared llevan "pared": norte | oeste | este; en la pared norte "x" es la posición a lo
largo; en oeste y este "x" es la posición en profundidad.
Objetos afuera: calle (rot 90 la pone de izquierda a derecha), edificio ("pisos", "frente" y un "texto" corto en el
cartel de la planta baja), grua, auto, arbol, cartel (con "texto").
En los dos: persona y persona_sentada (muñeco de bloques sin rasgos; "color" de la ropa, "pelo": oscuro | gris |
castano | rubio), papeles, documento, balanza, moneda, martillo, caja.
"color" de la lista: navy, azul, celeste, mostaza, naranja, rojo, bordo, verde, oliva, gris, gris_claro, blanco, crema,
arena, madera, madera_oscura, negro, dorado, violeta, rosa. "escala" de 0.4 a 3. Poné "id" (minúsculas, sin espacios) a
lo que actúa o lleva etiqueta.

Cada toma: "camara" como un plano de cine: { "plano": general | medio | primer_plano | detalle, "sujeto": id de lo que
se ve, "con": id de la otra persona de la charla (opcional), "lado": frente | izquierda | derecha, "movimiento": acercar
| alejar | lateral | subir | orbitar }. El sistema calcula la cámara; cuando dos personas hablan, gritan o se entregan
algo, en plano medio o general se ven las dos juntas de costado (plano de dos): preferilo para las charlas. Dirigí como un video profesional: la primera toma, plano general del lugar con el protagonista
(sujeto: el protagonista o el edificio principal); después, sobre todo planos medios y primeros planos del protagonista
y de quien habla con él, y detalles de los objetos que importan (la caja, el documento, la balanza, las monedas).
Nunca dos tomas seguidas con el mismo plano y el mismo lado.
CUERPOS: personas y muebles son sólidos. Nadie atraviesa una mesa, una heladera ni a otra persona: el sistema hace
caminar rodeando lo que está en el medio y a paso de persona (1,3 m por segundo), así que dale a "mover" el tiempo que
pide la distancia. Para hablarle a alguien se está a 1 a 1,6 m; para darle la mano o entregarle algo, al alcance del
brazo (menos de un metro): si están lejos, primero camina quien hace el gesto y después lo hace. Quien escucha mira a
quien le habla. Nadie queda parado adentro de un mueble: el sentado, en su silla, con la mesa adelante. Los personajes miran a la cámara si "rot" es 0; para una
charla, ponelos frente a frente y cerca (1,2 a 1,8 m): el de la izquierda con rot 35, el de la derecha con rot -35.
"acciones" (hasta 8): { "id", "accion": aparecer | desaparecer | subir | bajar | mover (con "hasta": [x, y]) | girar |
saltar | inclinar (la balanza se inclina; "valor" en grados, + o -) | partir (un edificio o una caja se separa en partes)
| abrir (la heladera, el lavarropas, la caja) | desembalar (la caja se desarma y deja ver lo que tiene; "objeto": su
contenido) | romper (lo que está roto o se rompe: tiembla, echa humo y chispas, gotea) | caer (la persona o la cosa se
cae) | chocar (un auto contra "a": otro auto o una persona, que se cae),
"en": segundo de la toma en que empieza, "dura": segundos, "valor" opcional }. Lo que aparece en una toma tiene que
estar en "objetos" desde el principio (antes de aparecer no se ve).
"etiquetas" (hasta 2): { "texto" de hasta 26 letras, "en": segundo } (se muestran como carteles gráficos en pantalla,
cuando la voz lo dice). Solo palabras o cifras que dice la voz en esa escena, completas («Art. 245», «Preaviso: 1 mes»):
nada de números, nombres ni marcas que no estén en el guion.
"grafico" (en 3 a 5 tomas, las más importantes; es lo que da el aspecto profesional): { "titular": frase de hasta 42
letras que resume la escena, "destacar": la palabra clave del titular (va en color), "cifra": el número que importa,
de hasta 16 letras ("30 días", "1 mes por año", "50%"), "detalle": aclaración corta de la cifra, "fuente": una de las
fuentes recibidas, copiada igual, solo si la escena se apoya en ella, "visual": cómo se ve la cifra: billetes (dinero:
aparecen de a uno, "cantidad" de 1 a 12, ej. un sueldo por año con 5 años = 5) | calendarios (plazos, meses o años: de a
uno, "cantidad" de 1 a 12) | contador (el número sube hasta la cifra) | plata (un monto en pesos del ejemplo: la cifra
sale enorme y sube, llueven billetes y suena la caja; con "cuenta": una o dos líneas cortas con la cuenta que da el
monto) }. Cada vez que la voz da un número, la toma lleva gráfico con su "visual". Cifras y cantidades solo si las dice
la voz (los montos, en cifras: «un millón» es "$1.000.000"); la cuenta puede usar montos de escenas anteriores.
Ejemplo con plata: la voz dice «si cobraba un millón por mes, seis años son seis millones» → {"titular":"Indemnización",
"cifra":"$6.000.000","visual":"plata","cuenta":["$1.000.000 x 6 años"]}; la escena siguiente dice «más dos meses de
preaviso: dos millones más, ocho millones» → {"cifra":"$8.000.000","visual":"plata","cuenta":["$6.000.000",
"+ $1.000.000 x 2 meses"]}.
La primera toma lleva titular (es el gancho). Sin fuentes recibidas, sin "fuente".

Reglas: de 10 a 40 objetos, ordenados con sentido (bancos en filas frente al estrado, estantes contra las paredes,
edificios en fila detrás de la vereda); nada tapando la cámara; textos de carteles cortos y genéricos (MESA DE ENTRADAS,
TRIBUNALES, ESTUDIO JURÍDICO), sin logos ni nombres de empresas o personas reales.
Personajes: siempre al menos un protagonista (persona con id, por ejemplo "trabajador" o "clienta") que aparece en
casi todas las tomas y hace lo que cuenta la voz (camina hacia alguien, se sienta, recibe algo); la cámara lo sigue. Sumá uno o dos
secundarios cuando la historia los pide (empleador, abogado, juez), siempre con la misma ropa de toma a toma.

Respondé SOLO JSON: {"partes":[ un objeto por lugar, cada uno como este ejemplo, con sus "tomas" ]}. Un lugar:
{"lugar":"calle","ancho":40,"largo":60,"cielo":"celeste","objetos":[{"tipo":"calle","x":0,"y":0,
"rot":90},{"id":"tribunales","tipo":"edificio","x":0,"y":9,"pisos":5,"frente":12,"texto":"Tribunales"},{"id":"martin",
"tipo":"persona","x":-1.5,"y":4.6,"color":"azul"},{"id":"balanza","tipo":"balanza","x":-4,"y":4.5,"escala":1.4}],
"tomas":[{"historia":"Martín llega a Tribunales con su carta de despido","camara":{"plano":"general","sujeto":"martin","lado":"frente","movimiento":"acercar"},
"acciones":[{"id":"balanza","accion":"inclinar","valor":15,"en":1,"dura":1.2}],"etiquetas":[{"texto":"Tribunales",
"id":"tribunales","en":0.5}]}]}
Una toma con gráfico: {"camara":{...},"acciones":[],"etiquetas":[],"grafico":{"titular":"Te despidieron sin causa",
"destacar":"sin causa","cifra":"1 mes por año","detalle":"de indemnización","fuente":"Ley 20.744 art. 245",
"visual":"billetes","cantidad":5}}.
Una toma de despido: {"historia":"El jefe le grita a Martín que está despedido y Martín baja la cabeza","camara":{"plano":
"medio","sujeto":"jefe","lado":"izquierda","movimiento":"acercar"},"acciones":[{"id":"jefe","accion":"gritar","a":"martin",
"dice":"¡Estás despedido!","en":0.4,"dura":2.2},{"id":"martin","accion":"cabizbajo","en":1.5,"dura":3}]}.
Una toma por escena, en el mismo orden (contando todas las partes).

LO QUE TIENE QUE VERSE: si recibís «Lo que tiene que verse», es obligatorio. Cada objeto está en el lugar de su escena
(con el id igual a su nombre) y cada acción pasa en su toma: quien entra arranca en la puerta y camina hacia adentro,
quien lleva la caja la trae consigo, lo que se desembala se ve salir de su caja, lo que está roto se ve roto (romper)
y el protagonista lo mira. El sistema agrega lo que falte, pero en su toma y con la cámara mirándolo queda mejor:
poné de "sujeto" lo que pasa en esa escena.`

// ── Dirección de cada toma (mandato fase 2, IV): lo que el manifiesto guarda además de qué se ve ──────────────────
/** Lo que expresa cada gesto: el estado del personaje y la intención del plano (protocolo P01/P02). */
const EMOCION_GESTO: Record<string, { emocion: string; intencion: string }> = {
  gritar: { emocion: 'enojo', intencion: 'conflicto' },
  cabizbajo: { emocion: 'abatimiento', intencion: 'vulnerabilidad' },
  pensar: { emocion: 'duda', intencion: 'incertidumbre' },
  negar: { emocion: 'rechazo', intencion: 'conflicto' },
  asentir: { emocion: 'acuerdo', intencion: 'escucha' },
  hablar: { emocion: 'atención', intencion: 'explicación' },
  senalar: { emocion: 'seguridad', intencion: 'autoridad' },
  entregar: { emocion: 'presión', intencion: 'tensión' },
  firmar: { emocion: 'decisión', intencion: 'resolución' },
  dar_la_mano: { emocion: 'confianza', intencion: 'resolución' },
  celebrar: { emocion: 'alivio', intencion: 'resolución' },
  golpear_mesa: { emocion: 'enojo', intencion: 'conflicto' },
  llevar: { emocion: 'cansancio', intencion: 'desplazamiento' },
}

export interface DireccionToma {
  intencion: string
  /** Quién o qué tiene que mirar el espectador. */
  foco: string | null
  emociones: Record<string, string>
  acciones: { principal: string | null; secundarias: string[] }
  miradas: { quien: string; a: string }[]
  interacciones: string[]
  recurso: string
  criterios: string[]
  validadores: string[]
}

/** Criterios de aceptación de toda toma del Escenario (Quality Gate 2, protocolo P06). */
export const CRITERIOS_TOMA = [
  'La acción principal se entiende sin sonido ni subtítulos',
  'El foco se ve entero: la cámara no queda tapada ni dentro de un objeto',
  'Nada flota ni atraviesa a otro objeto',
  'Hay luz con dirección: contraste suficiente, nada lavado',
]
export const VALIDADORES_TOMA = ['camara_libre', 'sujeto_visible', 'flotantes', 'exposicion']

export function direccionDeToma(t: Toma3d): DireccionToma {
  const gestos = t.acciones.filter((a) => EMOCION_GESTO[a.accion])
  const principal = gestos[0] ?? t.acciones[0] ?? null
  const emociones: Record<string, string> = {}
  for (const a of gestos) emociones[a.id] ??= EMOCION_GESTO[a.accion].emocion
  const intencion = principal ? EMOCION_GESTO[principal.accion]?.intencion ?? 'mostrar el lugar' : 'mostrar el lugar'
  const plano = t.camara.lente >= 40 ? 'primer plano' : t.camara.lente >= 28 ? 'plano medio' : 'plano general'
  const dos = t.acciones.some((a) => a.a)
  return {
    intencion,
    foco: principal?.id ?? null,
    emociones,
    acciones: {
      principal: principal ? `${principal.id} ${principal.accion}${principal.a ? ` a ${principal.a}` : ''}` : null,
      secundarias: t.acciones.slice(1).map((a) => `${a.id} ${a.accion}`),
    },
    miradas: t.acciones.filter((a) => a.a).map((a) => ({ quien: a.id, a: a.a! })),
    interacciones: t.acciones.filter((a) => a.accion === 'entregar' || a.accion === 'dar_la_mano' || a.accion === 'llevar')
      .map((a) => `${a.id} ${a.accion}${a.a ? ` a ${a.a}` : ''}${a.objeto ? ` (${a.objeto})` : ''}`),
    recurso: `${plano}${dos ? ' de dos' : ''}: ${{
      conflicto: 'los dos en cuadro, quien grita domina el encuadre',
      vulnerabilidad: 'más cerrado y descentrado, con aire alrededor del personaje',
      incertidumbre: 'descentrado, el personaje mira fuera del cuadro',
      autoridad: 'simétrico, cámara a la altura del pecho',
      resolucion: 'plano sostenido, los dos a la misma altura',
      resolución: 'plano sostenido, los dos a la misma altura',
      tensión: 'plano de dos, el objeto entre los dos',
      escucha: 'el que escucha también en cuadro',
      explicación: 'el que explica de frente y el otro de espaldas o de costado',
    }[intencion] ?? 'acercamiento lento'}`,
    criterios: CRITERIOS_TOMA,
    validadores: VALIDADORES_TOMA,
  }
}
