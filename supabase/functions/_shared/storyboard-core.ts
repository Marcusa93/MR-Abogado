// Storyboard de un video del Escenario antes de producirlo (06/12/2026, pedido de Marco: «antes de hacer el video
// mandame con el guion el storyboard»; su modelo: Escena, Plano, Duración, cuadro, Acción, Diálogo y Audio, seis
// cuadros por página). Puro (sin Deno): lo testea vitest (frontend/src/test/storyboard-core.test.ts).
//
// Circuito: el director escribe el mundo (escribirMundo3d) → `cuadrosStoryboard` arma un cuadro por plano con los
// mismos cortes que usa construir.py → la fábrica de contenidos saca un cuadro real del medio de cada plano (Eevee a
// mitad de resolución, gratis en la VPS), descarta los planos que Blender no usa y arma las páginas → Marco aprueba,
// corrige o descarta. Aprobado, se produce ese mismo mundo (sin volver a escribirlo).

import type { Accion3d, Mundo3d, Toma3d } from './escenas3d-core.ts'

export const FPS_3D = 24
/** Cuadros por página, como la hoja de Marco. */
export const CUADROS_POR_PAGINA = 6

/** Lo que dura una toma antes de tener la voz: Marco lee a unas 2,5 palabras por segundo, más el respiro de la VPS. */
export function segundosDeLocucion(texto: string): number {
  const palabras = texto.trim().split(/\s+/).filter(Boolean).length
  return Math.max(2.5, Math.round((palabras / 2.5 + 0.7) * 10) / 10)
}

export interface CuadroStoryboard {
  /** Número de escena (una toma por escena del guion) y de plano dentro de la escena (el índice de construir.py). */
  escena: number
  plano: number
  /** Segundos dentro de la escena. */
  desde: number
  hasta: number
  accion: string
  dialogo: string
  audio: string
}

/**
 * Planos de una toma con la misma regla que construir.py: el principal desde el cuadro 0 y hasta 3 cortes, cada uno
 * al menos un segundo después del anterior y un segundo antes del final.
 */
export function planosDeToma(t: Toma3d, segundos: number): { plano: number; desde: number; hasta: number; lente: number; desdeCam: number[]; hastaCam: number[]; hacia: number[] }[] {
  const n = Math.max(FPS_3D, Math.ceil(segundos * FPS_3D))
  const fin = n - 1
  const c = t.camara
  const lista: { f0: number; cam: { lente?: number; desde?: number[]; hasta?: number[]; hacia?: number[] } }[] = [{ f0: 0, cam: c }]
  for (const corte of (c.cortes ?? []).slice(0, 3)) {
    const f = Math.trunc(Number(corte.en || 0) * FPS_3D)
    if (lista[lista.length - 1].f0 + FPS_3D <= f && f <= fin - FPS_3D) lista.push({ f0: f, cam: corte })
  }
  return lista.map((p, j) => {
    const f1 = j + 1 < lista.length ? lista[j + 1].f0 - 1 : fin
    return {
      plano: j + 1, desde: r1(p.f0 / FPS_3D), hasta: r1((f1 + 1) / FPS_3D), lente: Number(p.cam.lente ?? 28),
      desdeCam: p.cam.desde ?? [0, 0, 0], hastaCam: p.cam.hasta ?? p.cam.desde ?? [0, 0, 0], hacia: p.cam.hacia ?? [0, 0, 0],
    }
  })
}

const r1 = (n: number) => Math.round(n * 10) / 10

/** Tipo de plano por la lente (igual que direccionDeToma). */
export function tipoDePlano(lente: number): string {
  return lente >= 40 ? 'Primer plano' : lente >= 28 ? 'Plano medio' : 'Plano general'
}

function distancia(a: number[], b: number[]): number {
  return Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0))
}

/** Movimiento de la cámara en el plano, en palabras. */
export function movimientoDeCamara(p: { desdeCam: number[]; hastaCam: number[]; hacia: number[] }): string {
  const recorrido = distancia(p.desdeCam, p.hastaCam)
  if (recorrido < 0.3) return 'cámara quieta'
  const antes = distancia(p.desdeCam, p.hacia)
  const despues = distancia(p.hastaCam, p.hacia)
  if (despues < antes - 0.3) return 'la cámara se acerca'
  if (despues > antes + 0.3) return 'la cámara se aleja'
  return 'la cámara acompaña'
}

const VERBO: Record<string, string> = {
  aparecer: 'aparece', desaparecer: 'desaparece', subir: 'sube', bajar: 'baja', mover: 'camina', girar: 'gira',
  saltar: 'salta', inclinar: 'se inclina', partir: 'se parte', abrir: 'abre', desembalar: 'desembala', romper: 'se rompe',
  caer: 'cae', chocar: 'choca', gritar: 'grita', senalar: 'señala', cabizbajo: 'baja la cabeza', entregar: 'entrega',
  dar_la_mano: 'da la mano', celebrar: 'celebra', golpear_mesa: 'golpea la mesa', pensar: 'piensa', firmar: 'firma',
  negar: 'niega con la cabeza', asentir: 'asiente', llevar: 'lleva', hablar: 'habla', celular: 'mira el celular',
}

/** Cómo se llama en la hoja quien hace la acción. */
export function nombreDe(id: string): string {
  const limpio = id.replace(/[_-]+/g, ' ').replace(/\d+$/, '').trim()
  if (/^martin$/i.test(limpio)) return 'Martín'
  if (/^(abogado|marco)$/i.test(limpio)) return 'el abogado'
  if (/^protagonista$/i.test(limpio)) return 'el protagonista'
  return limpio ? limpio.charAt(0).toUpperCase() + limpio.slice(1) : 'alguien'
}

/** Un objeto dicho en castellano: «caja_heladera» → «la caja de la heladera». */
export function cosa(id: string): string {
  const t = id.replace(/[_-]+/g, ' ').replace(/\d+$/, '').trim().toLowerCase()
  if (!t) return 'algo'
  const caja = t.match(/^caja (.+)$/)
  if (caja) return `la caja de ${cosa(caja[1])}`
  const ultima = t.split(' ')[0]
  const art = /as$/.test(ultima) ? 'las' : /s$/.test(ultima) ? 'los' : /a$|ión$|d$/.test(ultima) ? 'la' : 'el'
  return `${art} ${t}`
}

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** Ids de lo que no es persona (una cosa que se rompe o se cae es sujeto, pero no «alguien»). */
function idsDeCosas(m: Mundo3d): Set<string> {
  const ids = new Set<string>()
  for (const parte of [m, ...(m.partes ?? [])]) {
    for (const o of parte.objetos) if (o.id && o.tipo !== 'persona') ids.add(o.id)
  }
  return ids
}

function textoAccion(a: Accion3d, cosas: Set<string> = new Set()): string {
  const verbo = VERBO[a.accion] ?? a.accion.replace(/_/g, ' ')
  const esCosa = cosas.has(a.id) || /^caja[_ -]/i.test(a.id)
  if (esCosa) {
    // Una caja que se «desembala» es que la abren; lo demás (romper, caer, partir) le pasa a la cosa.
    if (a.accion === 'desembalar' || a.accion === 'abrir') return `Se abre ${cosa(a.id)}${a.objeto && !/^caja/i.test(a.objeto) ? ` y aparece ${cosa(a.objeto)}` : ''}`
    return `${mayuscula(cosa(a.id))} ${verbo}`
  }
  const quien = mayuscula(nombreDe(a.id))
  const a_ = a.a
    ? a.accion === 'entregar' || a.accion === 'hablar' || a.accion === 'gritar' || a.accion === 'dar_la_mano' ? ` a ${nombreDe(a.a)}`
      : a.accion === 'mover' ? ` hacia ${cosas.has(a.a) ? cosa(a.a) : nombreDe(a.a)}`
      : ` mirando ${cosas.has(a.a) ? cosa(a.a) : `a ${nombreDe(a.a)}`}`
    : ''
  const obj = a.objeto ? ` ${cosa(a.objeto)}` : ''
  return `${quien} ${verbo}${obj}${a_}`
}

/** Acciones que pasan durante el plano (empiezan en él, o vienen de antes y siguen). */
export function accionesDelPlano(t: Toma3d, desde: number, hasta: number): Accion3d[] {
  return t.acciones
    .filter((a) => (a.en >= desde && a.en < hasta) || (a.en < desde && a.en + (a.dura || 0) > desde + 0.3))
    .filter((a) => a.accion !== 'aparecer' || a.en >= desde)
}

/** El pedazo de la locución que cae en el plano (por proporción de tiempo, cortado en palabras enteras). */
export function dialogoDelPlano(locucion: string, desde: number, hasta: number, total: number): string {
  const palabras = locucion.trim().split(/\s+/).filter(Boolean)
  if (!palabras.length || total <= 0) return ''
  const voz = Math.max(0.5, total - 0.7)
  const i0 = Math.round((Math.min(desde, voz) / voz) * palabras.length)
  const i1 = hasta >= total - 0.05 ? palabras.length : Math.round((Math.min(hasta, voz) / voz) * palabras.length)
  return palabras.slice(i0, Math.max(i0, i1)).join(' ')
}

/** Lo que suena en el plano: la voz, la música al empezar y los efectos de los gráficos. */
export function audioDelPlano(t: Toma3d, plano: { desde: number; hasta: number }, o: { primero: boolean; musica?: string | null; hayVoz: boolean }): string {
  const partes: string[] = []
  if (o.hayVoz) partes.push('Voz de Marco')
  if (o.primero && o.musica) partes.push(`música: ${o.musica}`)
  const g = t.grafico
  if (g?.visual === 'plata' && plano.desde === 0) partes.push('caja registradora')
  if (g?.mensaje && g.mensaje.en >= plano.desde && g.mensaje.en < plano.hasta) partes.push('notificación')
  return partes.join(' · ')
}

/** En pantalla durante el plano (gráfico de la toma, en el primer plano). */
function enPantalla(t: Toma3d, desde: number, hasta: number): string {
  const g = t.grafico
  if (!g) return ''
  if (g.mensaje && g.mensaje.en >= desde && g.mensaje.en < hasta) return `En pantalla: mensaje de ${g.mensaje.de} («${g.mensaje.texto}»).`
  if (desde > 0) return ''
  const cifra = g.cifra ? `${g.cifra}${g.detalle ? ` ${g.detalle}` : ''}` : ''
  const texto = [g.titular, cifra].filter(Boolean).join(' · ')
  return texto ? `En pantalla: ${texto}.` : ''
}

/**
 * Un cuadro por plano de cada toma, con su acción (plano, cámara y lo que pasa), el pedazo de la locución y el audio.
 * `locuciones` y `segundos` van en el orden de las tomas (una por escena).
 */
export function cuadrosStoryboard(mundo: Mundo3d, locuciones: string[], segundos: number[], musica?: string | null): CuadroStoryboard[] {
  const cuadros: CuadroStoryboard[] = []
  const cosas = idsDeCosas(mundo)
  mundo.tomas.forEach((t, k) => {
    const total = segundos[k] ?? segundosDeLocucion(locuciones[k] ?? '')
    const planos = planosDeToma(t, total)
    planos.forEach((p, j) => {
      const acciones = accionesDelPlano(t, p.desde, p.hasta)
      const historia = j === 0 && t.historia ? `${t.historia.trim().replace(/\.$/, '')}. ` : ''
      const hechos = acciones.length ? `${acciones.slice(0, 3).map((a) => textoAccion(a, cosas)).join('; ')}.` : ''
      const accion = `${tipoDePlano(p.lente)}, ${movimientoDeCamara(p)}. ${historia}${hechos} ${enPantalla(t, p.desde, p.hasta)}`
        .replace(/\s+/g, ' ').replace(/\.\./g, '.').replace(/(\. )([a-záéíóú])/g, (_, p, l) => p + l.toUpperCase()).replace(/; El /g, '; el ').replace(/\ba el\b/g, 'al').replace(/\bde el\b/g, 'del').trim()
      const dialogo = dialogoDelPlano(locuciones[k] ?? '', p.desde, p.hasta, total)
      cuadros.push({
        escena: k + 1, plano: p.plano, desde: p.desde, hasta: p.hasta,
        accion: recortar(accion, 260),
        dialogo: recortar(dialogo, 260),
        audio: audioDelPlano(t, p, { primero: k === 0 && j === 0, musica, hayVoz: !!dialogo }),
      })
    })
  })
  return cuadros
}

function recortar(t: string, max: number): string {
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, '')}…`
}

/** Los planos que Blender usó de verdad (PLANOS_3D): los demás se sacan y el anterior se alarga hasta el siguiente. */
export function ajustarAPlanosReales(cuadros: CuadroStoryboard[], reales: { toma: number; plano: number; desde: number; hasta: number }[]): CuadroStoryboard[] {
  if (!reales.length) return cuadros
  const clave = (e: number, p: number) => `${e}.${p}`
  const mapa = new Map(reales.map((r) => [clave(r.toma, r.plano), r]))
  const salida: CuadroStoryboard[] = []
  for (const c of cuadros) {
    const r = mapa.get(clave(c.escena, c.plano))
    if (r) { salida.push({ ...c, desde: r.desde, hasta: r.hasta }); continue }
    // Plano descartado: su diálogo pasa al anterior de la misma escena.
    const previo = salida[salida.length - 1]
    if (previo && previo.escena === c.escena) previo.dialogo = `${previo.dialogo} ${c.dialogo}`.trim()
  }
  return salida
}

/** Duración en la hoja: «3 s». */
export const duracionTexto = (c: { desde: number; hasta: number }) => `${Math.max(1, Math.round(c.hasta - c.desde))} s`

/** Resumen para el aviso: cantidad de planos, escenas y segundos. */
export function resumenStoryboard(cuadros: CuadroStoryboard[], segundos: number[]): string {
  const escenas = new Set(cuadros.map((c) => c.escena)).size
  const total = Math.round(segundos.reduce((a, b) => a + b, 0))
  return `${cuadros.length} planos en ${escenas} escenas · unos ${total} s`
}
