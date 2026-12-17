// Opiniones sobre el estudio que llegan desde marcorossi.com.ar/opinar (ingesta-web).
//   tipo «opinion»: alta (queda «nueva» hasta que Marco la publique u oculte en Contenidos › Resultados).
//   tipo «opiniones_publicadas»: lo que la web muestra (solo publicadas y autorizadas, nombre de pila + inicial).
// Lo puro (leerOpinion, nombrePublico) se prueba en frontend/src/test/opiniones-estudio.test.ts.

export const ORIGENES_OPINION = ['web', 'presencial', 'herramienta', 'consulta', 'curso', 'otro'] as const
export type OrigenOpinion = typeof ORIGENES_OPINION[number]

export interface OpinionEntrante {
  estrellas: number
  texto: string | null
  nombre: string
  contacto: string | null
  autoriza_publicar: boolean
  origen: OrigenOpinion
}

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** Valida lo que manda la web. Devuelve el error en texto si algo no sirve. */
export function leerOpinion(b: Record<string, unknown>): OpinionEntrante | string {
  const estrellas = Number(b.estrellas)
  if (!Number.isInteger(estrellas) || estrellas < 1 || estrellas > 5) return 'Elegí de 1 a 5 estrellas.'
  const nombre = texto(b.nombre, 120)
  if (nombre.length < 2) return 'Falta tu nombre.'
  const cuerpo = typeof b.texto === 'string' ? b.texto.trim().slice(0, 2000) : ''
  const origen = (ORIGENES_OPINION as readonly string[]).includes(String(b.origen)) ? (b.origen as OrigenOpinion) : 'web'
  return {
    estrellas,
    texto: cuerpo || null,
    nombre,
    contacto: texto(b.contacto, 200) || null,
    autoriza_publicar: b.autoriza_publicar === true,
    origen,
  }
}

/** «María Laura Gómez» → «María Laura G.»; «juan» → «Juan». Nunca el apellido completo. */
export function nombrePublico(nombre: string): string {
  const partes = nombre.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
    .map((p) => p.charAt(0).toLocaleUpperCase('es-AR') + p.slice(1))
  if (partes.length <= 1) return partes[0] ?? ''
  const apellido = partes.pop()!
  return `${partes.join(' ')} ${apellido.charAt(0)}.`
}

export const ETIQUETA_ORIGEN: Record<OrigenOpinion, string> = {
  web: 'la web',
  presencial: 'la oficina',
  herramienta: 'una herramienta gratis de la web',
  consulta: 'una consulta',
  curso: 'un curso',
  otro: 'otro lado',
}
