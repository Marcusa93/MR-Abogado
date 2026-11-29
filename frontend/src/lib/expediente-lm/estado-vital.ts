// Estado vital del expediente y preguntas sugeridas para Expediente LM.
// Lógica pura y conservadora (docs/expediente-conversacional-principios.md, principios 4 y 5):
// "sin movimiento" solo con datos frescos; ante la duda, el expediente se trata como activo.

export type EstadoVital = 'concluido' | 'pausado' | 'con_pendientes' | 'sin_movimiento' | 'en_tramite'

export interface EntradaEstadoVital {
  estadoInterno: string | null | undefined
  fechaCierre: string | null | undefined
  tieneSae: boolean
  ultimaSync: string | null | undefined
  ultimaActuacion: string | null | undefined
  tareas: { estado: string; fecha_vencimiento: string | null }[]
  audiencias: { estado: string; fecha: string }[]
  hoy?: Date
}

export interface ResultadoEstadoVital {
  estado: EstadoVital
  etiqueta: string
  detalle: string | null
  /** La última sincronización con SAE tiene más de un día. */
  datosViejos: boolean
}

const DIA = 86_400_000
const dias = (desde: string, hoy: Date) => Math.floor((hoy.getTime() - new Date(desde).getTime()) / DIA)
const abierta = (e: string) => e === 'PENDIENTE' || e === 'EN_PROGRESO'

export function estadoVital(x: EntradaEstadoVital): ResultadoEstadoVital {
  const hoy = x.hoy ?? new Date()
  const datosViejos = x.tieneSae && (!x.ultimaSync || dias(x.ultimaSync, hoy) >= 1)

  if (x.estadoInterno === 'FINALIZADO' || x.estadoInterno === 'NO_VIABLE_RECHAZADO' || x.fechaCierre) {
    return { estado: 'concluido', etiqueta: 'Concluido', detalle: x.fechaCierre ? `desde el ${fmt(x.fechaCierre)}` : null, datosViejos }
  }
  if (x.estadoInterno === 'PAUSADO') return { estado: 'pausado', etiqueta: 'En pausa', detalle: null, datosViejos }

  const pendientes = x.tareas.filter((t) => abierta(t.estado))
  const vencidas = pendientes.filter((t) => t.fecha_vencimiento && dias(t.fecha_vencimiento, hoy) > 0).length
  const proximas = pendientes.filter((t) => t.fecha_vencimiento && dias(t.fecha_vencimiento, hoy) <= 0 && dias(t.fecha_vencimiento, hoy) >= -7).length
  const audiencias = x.audiencias.filter((a) => (a.estado === 'PENDIENTE' || a.estado === 'CONFIRMADA') && dias(a.fecha, hoy) <= 0 && dias(a.fecha, hoy) >= -14).length
  if (vencidas || proximas || audiencias) {
    const partes = [
      vencidas ? `${vencidas} ${vencidas === 1 ? 'tarea vencida' : 'tareas vencidas'}` : '',
      proximas ? `${proximas} esta semana` : '',
      audiencias ? `${audiencias === 1 ? 'audiencia' : `${audiencias} audiencias`} en dos semanas` : '',
    ].filter(Boolean)
    return { estado: 'con_pendientes', etiqueta: 'Con pendientes', detalle: partes.join(' · '), datosViejos }
  }

  if (x.tieneSae && !datosViejos && x.ultimaActuacion && dias(x.ultimaActuacion, hoy) > 60) {
    return { estado: 'sin_movimiento', etiqueta: 'Sin movimiento', detalle: `última actuación hace ${dias(x.ultimaActuacion, hoy)} días`, datosViejos }
  }
  return { estado: 'en_tramite', etiqueta: 'En trámite', detalle: null, datosViejos }
}

function fmt(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

export function preguntasSugeridas(e: EstadoVital, x: { notifSinLeer: number; tareasAbiertas: number; tienePrueba: boolean }): string[] {
  const out: string[] = []
  if (e === 'concluido') {
    out.push('¿Cómo terminó el proceso?', '¿Qué quedó abierto: honorarios, ejecución, costas?')
  } else {
    out.push('¿En qué etapa está y qué viene ahora?')
    if (x.notifSinLeer) out.push('¿Qué dice la última notificación?')
    out.push('Resumime las últimas actuaciones')
    if (x.tareasAbiertas) out.push('¿Qué tenemos pendiente?')
    if (x.tienePrueba) out.push('¿Cómo viene la prueba?')
    if (e === 'sin_movimiento') out.push('¿Hay riesgo de caducidad de instancia?')
  }
  return out.slice(0, 4)
}
