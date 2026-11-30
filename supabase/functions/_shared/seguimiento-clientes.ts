// Reglas de los mails automáticos a consultantes (seguimiento-web y
// pedido-resena): ventanas de tiempo, estados que cuentan y cuándo NO mandar.
// Las functions filtran primero en la base; esto decide con lo que trajeron.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/web-clientes.test.ts.

const HORA = 60 * 60 * 1000
const DIA = 24 * HORA
const TZ = 'America/Argentina/Buenos_Aires'

export const ESTADOS_CERRADOS = ['convertida', 'resuelta', 'descartada']

/**
 * Estados que indican que la reunión se hizo: la consulta avanzó en el
 * pipeline. Quedan afuera 'pendiente' (nadie la movió: puede que no haya
 * venido) y 'descartada' (cancelada o sin interés). No hay estado "no asistió".
 */
export const ESTADOS_REUNION_HECHA = [
  'en_proceso', 'presupuestada', 'con_claudio', 'requiere_info', 'redactando', 'convertida', 'resuelta',
]

/** Tipos de consulta_actividad que muestran que alguien del estudio ya habló con la persona. */
export const ACTIVIDAD_CONTACTO = ['llamada', 'email', 'reunion']

/** Seguimiento: mensajes del formulario con entre 24 y 72 h. */
export const SEGUIMIENTO_DESDE_H = 24
export const SEGUIMIENTO_HASTA_H = 72
/** Reseña: reuniones de hace entre 48 y 72 h. */
export const RESENA_DESDE_H = 48
export const RESENA_HASTA_H = 72
/** Un turno (pasado) de hace menos de esto cuenta como "tiene turno". */
export const TURNO_RECIENTE_DIAS = 60
/** Horario de envío, hora de Argentina: [desde, hasta). */
export const HORARIO_ENVIO = { desde: 9, hasta: 21 }
/** Tope de mails por corrida (el cron es horario) y de consultas que se revisan. */
export const MAX_POR_CORRIDA = 25
export const MAX_CANDIDATAS = 100

export function emailValido(v: unknown): string {
  const e = typeof v === 'string' ? v.trim().toLowerCase().slice(0, 200) : ''
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : ''
}

/** Rango [hace `hastaH` horas, hace `desdeH` horas] en ISO. */
export function ventana(ahora: Date, desdeH: number, hastaH: number): { desde: string; hasta: string } {
  return {
    desde: new Date(ahora.getTime() - hastaH * HORA).toISOString(),
    hasta: new Date(ahora.getTime() - desdeH * HORA).toISOString(),
  }
}

export function enHorarioDeEnvio(ahora: Date): boolean {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(ahora))
  return h >= HORARIO_ENVIO.desde && h < HORARIO_ENVIO.hasta
}

export interface OtraConsulta {
  id: string
  estado: string
  fecha_turno: string | null
  resena_pedida_at?: string | null
}

/**
 * Por qué no corresponde el mail de seguimiento, o null si corresponde.
 * `otras`: las demás consultas con el mismo email. `contactos`: tipos de
 * actividad ya registrados en la consulta.
 */
export function motivoSinSeguimiento(
  otras: OtraConsulta[],
  contactos: string[],
  ahora: Date,
): string | null {
  if (contactos.some((t) => ACTIVIDAD_CONTACTO.includes(t))) return 'el estudio ya la contactó'
  const limiteTurno = ahora.getTime() - TURNO_RECIENTE_DIAS * DIA
  for (const o of otras) {
    if (!ESTADOS_CERRADOS.includes(o.estado)) return 'tiene otra consulta abierta'
    if (o.estado === 'convertida') return 'ya es cliente'
    if (o.fecha_turno && new Date(o.fecha_turno).getTime() >= limiteTurno) return 'tiene un turno'
  }
  return null
}

/** Por qué no corresponde pedir la reseña, o null si corresponde. */
export function motivoSinResena(otras: OtraConsulta[]): string | null {
  if (otras.some((o) => o.resena_pedida_at)) return 'ya se le pidió por otra consulta'
  return null
}

/** Escapa un email para usarlo como patrón exacto en ilike. */
export function patronIlike(email: string): string {
  return email.replace(/[\\%_]/g, (c) => `\\${c}`)
}
