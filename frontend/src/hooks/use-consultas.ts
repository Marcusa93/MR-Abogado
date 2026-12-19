import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useAuthStore } from '@/stores/auth-store'
import { enviarOEncolar, registrarEjecutor } from '@/lib/cola-envios'

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type ConsultaEstado = 'pendiente' | 'en_proceso' | 'presupuestada' | 'con_claudio' | 'requiere_info' | 'redactando' | 'convertida' | 'resuelta' | 'descartada'
export type ConsultaCanal = 'presencial' | 'telefono' | 'turno' | 'web' | 'referido'
/** Cómo nos conoció (consultas.origen): sirve para saber qué consultas trae cada red. */
export type ConsultaOrigen =
  | 'instagram' | 'facebook' | 'tiktok' | 'youtube' | 'linkedin' | 'google' | 'ia' | 'sitio' | 'whatsapp'
  | 'recomendacion' | 'cliente' | 'otro'
export type ConsultaTipoAsunto =
  | 'laboral_trabajador' | 'laboral_empleador'
  | 'civil' | 'familia' | 'previsional' | 'penal' | 'otro'

export type TipoHonorario = 'cuota_litis' | 'arancel_verbal' | 'arancel_escrito' | 'honorario_fijo' | 'mixto'

export interface DiagnosticoModulo {
  area: string
  fuero: string
  pretension: string
  chances_estimadas: 'alta' | 'media' | 'baja' | 'sin_datos'
  acciones_recomendadas: string[]
  riesgos: string[]
  observaciones: string
  checklist_cliente?: string[]
  tipo_honorario_sugerido: TipoHonorario
  descripcion_honorarios: string
  /** false = no figura en el documento (se conserva en la consulta) */
  incluir?: boolean
}

export interface DiagnosticoIA {
  // Nueva estructura multi-fuero (nuevos diagnósticos)
  modulos?: DiagnosticoModulo[]
  // Campos legacy (diagnósticos anteriores al refactor)
  fuero?: string
  pretension?: string
  chances_estimadas?: 'alta' | 'media' | 'baja' | 'sin_datos'
  acciones_recomendadas?: string[]
  riesgos?: string[]
  observaciones?: string
  checklist_cliente?: string[]
  tipo_honorario_sugerido?: TipoHonorario
  descripcion_honorarios?: string
}

export interface IntimacionDoc {
  tipo: 'carta_documento' | 'telegrama_ley'
  destinatario_nombre: string
  destinatario_domicilio: string
  remitente_nombre: string
  remitente_domicilio: string
  remitente_dni?: string
  cuerpo: string
  generado_at?: string
}

/** De dónde llegó la persona al sitio web (lo carga ingesta-web). */
export interface OrigenWeb {
  fuente?: string
  referrer?: string
  entrada?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  boton?: string
}

export interface Consulta {
  id: string
  nombre: string
  apellido: string | null
  telefono: string | null
  email: string | null
  canal: ConsultaCanal
  tipo_asunto: ConsultaTipoAsunto
  notas_libres: string | null
  notas_abogado: string | null
  diagnostico_ia: DiagnosticoIA | null
  diagnostico_at: string | null
  intimacion: IntimacionDoc | null
  areas_derecho: string[]
  estado: ConsultaEstado
  estado_notas: string | null
  convertida_expediente_id: string | null
  assigned_to: string | null
  hechos_ordenados: string | null
  preguntas_sugeridas: string[]
  hechos_ordenados_at: string | null
  estado_changed_at: string | null
  recordatorio_enviado_at: string | null
  fecha_turno?: string | null
  origen_web?: OrigenWeb | null
  origen?: ConsultaOrigen | null
  seguimiento_web_enviado_at?: string | null
  resena_pedida_at?: string | null
  /** Por qué no siguió (solo descartadas). */
  motivo_descarte?: MotivoDescarte | null
  /** Cuándo volver a contactar: el recordatorio diario no avisa antes y avisa ese día. */
  seguimiento_el?: string | null
  resultado_at?: string | null
  created_by: string
  created_at: string
  updated_at: string
  assigned_profile?: { nombre: string | null; apellido: string | null } | null
  created_profile?: { nombre: string | null; apellido: string | null } | null
}

export interface SolicitudDoc {
  id: string
  consulta_id: string
  descripcion: string
  responsable_id: string | null
  estado: 'pendiente' | 'recibido' | 'cancelado'
  notas: string | null
  fecha_limite: string | null
  created_by: string
  created_at: string
  updated_at: string
  responsable_profile?: { nombre: string | null; apellido: string | null } | null
}

export interface Presupuesto {
  id: string
  consulta_id: string | null
  expediente_id: string | null
  tipo_honorario: TipoHonorario
  monto_base: number | null
  multiplicador: number
  honorarios_calculados: number
  descripcion_ia: string | null
  estado: 'borrador' | 'presentado' | 'aceptado' | 'rechazado'
  notas: string | null
  /** Área del conflicto (clave de tipo_asunto) */
  area: string | null
  /** Juicio, actuación administrativa o gestión que se cotiza */
  proceso: string | null
  tipo_actuacion: 'judicial' | 'administrativa' | 'extrajudicial' | 'consulta' | 'otra'
  /** Alcance: qué incluye y qué no */
  detalle: string | null
  /** Parte fija del honorario mixto */
  monto_fijo: number | null
  orden: number
  /** Figura en el documento y en los totales */
  incluido: boolean
  created_by: string
  created_at: string
  updated_at: string
}

export type PresupuestoInput = Omit<Presupuesto, 'id' | 'created_at' | 'updated_at' | 'created_by'> & { id?: string }

export interface ConsultaActividad {
  id: string
  consulta_id: string
  tipo: 'nota' | 'llamada' | 'email' | 'reunion' | 'cambio_estado'
  descripcion: string
  created_by: string
  created_at: string
  created_profile?: { nombre: string | null; apellido: string | null } | null
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const TIPO_ASUNTO_LABEL: Record<ConsultaTipoAsunto, string> = {
  laboral_trabajador: 'Laboral (trabajador)',
  laboral_empleador: 'Laboral (empleador)',
  civil: 'Civil',
  familia: 'Familia',
  previsional: 'Previsional',
  penal: 'Penal',
  otro: 'Otro',
}

export const ORIGEN_LABEL: Record<ConsultaOrigen, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  google: 'Google u otro buscador',
  ia: 'ChatGPT u otra IA',
  sitio: 'Entró directo a la web',
  whatsapp: 'WhatsApp',
  recomendacion: 'Recomendación',
  cliente: 'Ya era cliente',
  otro: 'Otro',
}

export const CANAL_LABEL: Record<ConsultaCanal, string> = {
  presencial: 'Presencial',
  telefono: 'Teléfono',
  turno: 'Turno',
  web: 'Web',
  referido: 'Referido',
}

export type MotivoDescarte =
  | 'sin_caso' | 'honorarios' | 'no_responde' | 'plazo_vencido' | 'fuera_de_area' | 'derivada' | 'otro_abogado' | 'conflicto' | 'otro'

export const MOTIVO_DESCARTE_LABEL: Record<MotivoDescarte, string> = {
  sin_caso: 'No tiene caso',
  honorarios: 'No aceptó los honorarios',
  no_responde: 'No volvió o no responde',
  plazo_vencido: 'Prescripto o plazo vencido',
  fuera_de_area: 'No es de nuestras áreas',
  derivada: 'La derivamos a un colega',
  otro_abogado: 'Eligió otro abogado',
  conflicto: 'Conflicto de intereses',
  otro: 'Otro motivo',
}

export const ESTADO_LABEL: Record<ConsultaEstado, string> = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  presupuestada: 'Presupuestada',
  con_claudio: 'Con Claudio',
  requiere_info: 'Requiere info',
  redactando: 'Redactando',
  convertida: 'Expediente',
  resuelta: 'Resuelta',
  descartada: 'Descartada',
}

export const HONORARIO_LABEL: Record<TipoHonorario, string> = {
  cuota_litis: 'Cuota litis',
  arancel_verbal: 'Consulta verbal Colegio',
  arancel_escrito: 'Consulta escrita Colegio',
  honorario_fijo: 'Honorario fijo',
  mixto: 'Fijo + porcentaje',
}

// Consultas del estudio. Actualizado el 29/11/2026 (antes: $ 365.000 y $ 730.000).
export const ARANCEL_VERBAL = 400000
export const ARANCEL_ESCRITO = 800000

export function calcularHonorarios(
  tipo: TipoHonorario,
  montoBase: number,
  multiplicador: number,
): number {
  switch (tipo) {
    case 'cuota_litis': return montoBase * (multiplicador / 100)
    case 'arancel_verbal': return ARANCEL_VERBAL * multiplicador
    case 'arancel_escrito': return ARANCEL_ESCRITO * multiplicador
    case 'honorario_fijo': return montoBase
    // Solo la parte variable: para el total del mixto usar honorarioEstimado (lib/consultas/cotizacion)
    case 'mixto': return montoBase * (multiplicador / 100)
    default: return 0
  }
}

// ---------------------------------------------------------------------------
// Lista de consultas
// ---------------------------------------------------------------------------

export interface ConsultasFilters {
  estado?: ConsultaEstado | ''
  search?: string
}

export function useConsultas(filters: ConsultasFilters = {}) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['consultas', filters],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any
      let q = db
        .from('consultas')
        .select(`
          id, nombre, apellido, telefono, email, canal, tipo_asunto,
          estado, diagnostico_at, created_at, assigned_to, estado_changed_at, estado_notas,
          motivo_descarte, seguimiento_el, fecha_turno, notas_libres, origen, resena_pedida_at,
          assigned_profile:profiles!consultas_assigned_to_fkey(nombre, apellido)
        `)
        .order('created_at', { ascending: false })
        .limit(100)

      if (filters.estado) q = q.eq('estado', filters.estado)
      if (filters.search?.trim()) {
        const term = `%${filters.search.trim().replace(/[%_\\]/g, '')}%`
        q = q.or(`nombre.ilike.${term},apellido.ilike.${term},telefono.ilike.${term}`)
      }

      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as Consulta[]
    },
  })
}

// ---------------------------------------------------------------------------
// Detalle de consulta
// ---------------------------------------------------------------------------

export function useConsulta(id: string | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['consulta', id],
    queryFn: async () => {
      if (!id) return null
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('consultas')
        .select(`
          *,
          assigned_profile:profiles!consultas_assigned_to_fkey(nombre, apellido),
          created_profile:profiles!consultas_created_by_fkey(nombre, apellido)
        `)
        .eq('id', id)
        .single()
      if (error) throw error
      return data as Consulta
    },
    enabled: !!id,
  })
}

// ---------------------------------------------------------------------------
// CRUD consultas
// ---------------------------------------------------------------------------

export function useCreateConsulta() {
  const supabase = createClient()
  const qc = useQueryClient()
  const profile = useAuthStore(s => s.profile)
  return useMutation({
    mutationFn: async (payload: Partial<Consulta> & { nombre: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('consultas')
        .insert({ ...payload, created_by: profile?.id ?? '' })
        .select('id')
        .single()
      if (error) throw error
      return data as { id: string }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['consultas'] }),
  })
}

export function useUpdateConsulta() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...payload }: Partial<Consulta> & { id: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('consultas')
        .update({ ...payload, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['consulta', vars.id] })
      qc.invalidateQueries({ queryKey: ['consultas'] })
    },
  })
}

/** Marca la consulta con «opinión pedida» (consultas.resena_pedida_at) al tocar «Pedir opinión» por WhatsApp. Es la
 *  misma marca del mail de pedido-resena: con ella ya no sale el mail y la ficha muestra cuándo se pidió. Solo la primera vez. */
export function useMarcarOpinionPedida() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('consultas')
        .update({ resena_pedida_at: new Date().toISOString() })
        .eq('id', id)
        .is('resena_pedida_at', null)
      if (error) throw error
    },
    onSuccess: (_d, id) => {
      qc.invalidateQueries({ queryKey: ['consulta', id] })
      qc.invalidateQueries({ queryKey: ['consultas'] })
    },
  })
}

export function useDeleteConsulta() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from('consultas').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['consultas'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Presupuesto
// ---------------------------------------------------------------------------

export function usePresupuesto(consultaId: string | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['presupuesto', consultaId],
    queryFn: async () => {
      if (!consultaId) return null
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('presupuestos')
        .select('*')
        .eq('consulta_id', consultaId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data as Presupuesto | null
    },
    enabled: !!consultaId,
  })
}

export function usePresupuestos(consultaId: string | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['presupuestos', consultaId],
    queryFn: async () => {
      if (!consultaId) return []
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('presupuestos')
        .select('*')
        .eq('consulta_id', consultaId)
        .order('orden', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as Presupuesto[]
    },
    enabled: !!consultaId,
  })
}

export function useDeletePresupuesto() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, consulta_id }: { id: string; consulta_id: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from('presupuestos').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['presupuesto', vars.consulta_id] })
      qc.invalidateQueries({ queryKey: ['presupuestos', vars.consulta_id] })
    },
  })
}

export function useUpsertPresupuesto() {
  const supabase = createClient()
  const qc = useQueryClient()
  const profile = useAuthStore(s => s.profile)
  return useMutation({
    mutationFn: async (payload: PresupuestoInput) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any
      const now = new Date().toISOString()
      if (payload.id) {
        const { error } = await db.from('presupuestos').update({ ...payload, updated_at: now }).eq('id', payload.id)
        if (error) throw error
      } else {
        const { error } = await db.from('presupuestos').insert({ ...payload, created_by: profile?.id ?? '', created_at: now, updated_at: now })
        if (error) throw error
      }
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['presupuesto', vars.consulta_id] })
      qc.invalidateQueries({ queryKey: ['presupuestos', vars.consulta_id] })
      qc.invalidateQueries({ queryKey: ['consulta', vars.consulta_id] })
      qc.invalidateQueries({ queryKey: ['consultas'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Actividad
// ---------------------------------------------------------------------------

export function useConsultaActividad(consultaId: string | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['consulta-actividad', consultaId],
    queryFn: async () => {
      if (!consultaId) return []
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('consulta_actividad')
        .select('*, created_profile:profiles!consulta_actividad_created_by_fkey(nombre, apellido)')
        .eq('consulta_id', consultaId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as ConsultaActividad[]
    },
    enabled: !!consultaId,
  })
}

export function useAddConsultaActividad() {
  const supabase = createClient()
  const qc = useQueryClient()
  const profile = useAuthStore(s => s.profile)
  return useMutation({
    mutationFn: async (payload: { consulta_id: string; tipo: ConsultaActividad['tipo']; descripcion: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('consulta_actividad')
        .insert({ ...payload, created_by: profile?.id ?? '' })
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['consulta-actividad', vars.consulta_id] })
    },
  })
}

// ---------------------------------------------------------------------------
// Pedido de reseña en Google (edge function pedido-resena, solo DIRECTOR)
// ---------------------------------------------------------------------------

export function usePedirResena() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (consultaId: string) => {
      const { data, error } = await supabase.functions.invoke('pedido-resena', { body: { consulta_id: consultaId } })
      if (error) {
        const ctx = (error as { context?: Response }).context
        if (ctx instanceof Response) {
          const body = await ctx.json().catch(() => null)
          if (body?.error) throw new Error(body.error)
        }
        throw new Error(error.message || 'No se pudo pedir la reseña')
      }
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as { ok: true; resena_pedida_at: string }
    },
    onSuccess: (_d, consultaId) => {
      qc.invalidateQueries({ queryKey: ['consulta', consultaId] })
      qc.invalidateQueries({ queryKey: ['consulta-actividad', consultaId] })
    },
  })
}

// ---------------------------------------------------------------------------
// Ordenar hechos con IA
// ---------------------------------------------------------------------------

export function useOrdenarHechos() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (consulta_id: string) => {
      const { data: { session } } = await supabase.auth.getSession()
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
      const res = await fetch(`${supabaseUrl}/functions/v1/consulta-ordenar-hechos`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
          apikey: anonKey,
        },
        body: JSON.stringify({ consulta_id }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'Error al ordenar hechos')
      return data as { ok: boolean; hechos_ordenados: string; preguntas_sugeridas: string[]; assigned_to: string | null }
    },
    onSuccess: (_d, consulta_id) => {
      qc.invalidateQueries({ queryKey: ['consulta', consulta_id] })
      qc.invalidateQueries({ queryKey: ['consultas'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Solicitudes de documentación
// ---------------------------------------------------------------------------

export function useSolicitudesDocs(consultaId: string | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['consulta-solicitud-docs', consultaId],
    queryFn: async () => {
      if (!consultaId) return []
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('consulta_solicitud_docs')
        .select('*, responsable_profile:profiles!consulta_solicitud_docs_responsable_id_fkey(nombre, apellido)')
        .eq('consulta_id', consultaId)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as SolicitudDoc[]
    },
    enabled: !!consultaId,
  })
}

export function useCreateSolicitudDoc() {
  const supabase = createClient()
  const qc = useQueryClient()
  const profile = useAuthStore(s => s.profile)
  return useMutation({
    mutationFn: async (payload: {
      consulta_id: string
      descripcion: string
      responsable_id?: string | null
      notas?: string | null
      fecha_limite?: string | null
    }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('consulta_solicitud_docs')
        .insert({ ...payload, created_by: profile?.id ?? '', updated_at: new Date().toISOString() })
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['consulta-solicitud-docs', vars.consulta_id] })
    },
  })
}

export function useUpdateSolicitudDoc() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload: Partial<SolicitudDoc> & { id: string; consulta_id: string }) => {
      const { id, consulta_id: _cid, ...rest } = payload
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('consulta_solicitud_docs')
        .update({ ...rest, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['consulta-solicitud-docs', vars.consulta_id] })
    },
  })
}

export function useDeleteSolicitudDoc() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }: { id: string; consulta_id: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from('consulta_solicitud_docs').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['consulta-solicitud-docs', vars.consulta_id] })
    },
  })
}

// ---------------------------------------------------------------------------
// Perfiles activos (para asignación de tareas)
// ---------------------------------------------------------------------------

export function useActiveProfiles() {
  const supabase = createClient()
  return useQuery<Array<{ id: string; nombre: string | null; apellido: string | null; rol: string | null }>>({
    queryKey: ['profiles-activos'],
    queryFn: async () => {
      const { data } = await supabase
        .from('profiles')
        .select('id, nombre, apellido, rol')
        .eq('activo', true)
        .order('apellido', { ascending: true })
      return data ?? []
    },
    staleTime: 5 * 60 * 1000,
  })
}

// ---------------------------------------------------------------------------
// Perfil CRITERIO
// ---------------------------------------------------------------------------

export function useCriterioProfile() {
  const supabase = createClient()
  return useQuery<{ id: string; nombre: string | null; apellido: string | null } | null>({
    queryKey: ['criterio-profile'],
    queryFn: async () => {
      const { data } = await supabase
        .from('profiles')
        .select('id, nombre, apellido')
        .eq('rol', 'CRITERIO')
        .eq('activo', true)
        .limit(1)
        .maybeSingle()
      return data ?? null
    },
    staleTime: 10 * 60 * 1000,
  })
}

// ---------------------------------------------------------------------------
// Cambiar estado (pipeline)
// ---------------------------------------------------------------------------

interface CambiarEstadoInput {
  consultaId: string
  estado: ConsultaEstado
  estadoNotas?: string
  assignedTo?: string | null
  alertaDestinatarioId?: string
  alertaTitulo?: string
  alertaMensaje?: string
  nombreCliente?: string
  // Si se provee, crea una tarea real en la tabla tareas para el destinatario
  crearTarea?: {
    titulo: string
    descripcion?: string
  }
}

export function useCambiarEstadoConsulta() {
  const supabase = createClient()
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)

  return useMutation({
    mutationFn: async ({
      consultaId, estado, estadoNotas, assignedTo,
      alertaDestinatarioId, alertaTitulo, alertaMensaje,
      crearTarea,
    }: CambiarEstadoInput) => {
      const updatePayload: Record<string, unknown> = {
        estado,
        estado_changed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      if (estadoNotas !== undefined) updatePayload.estado_notas = estadoNotas
      if (assignedTo !== undefined) updatePayload.assigned_to = assignedTo

      const { error: upErr } = await (supabase as any)
        .from('consultas').update(updatePayload).eq('id', consultaId)
      if (upErr) throw upErr

      await (supabase as any).from('consulta_actividad').insert({
        consulta_id: consultaId,
        tipo: 'cambio_estado',
        descripcion: `Estado: ${ESTADO_LABEL[estado]}${estadoNotas ? ` — ${estadoNotas}` : ''}`,
        created_by: userId,
      })

      // Crear tarea en la tabla tareas para que aparezca en el tablero del destinatario
      if (crearTarea && assignedTo && userId) {
        await (supabase as any).from('tareas').insert({
          titulo: crearTarea.titulo,
          descripcion: crearTarea.descripcion ?? null,
          asignado_a: assignedTo,
          asignados: [assignedTo],
          prioridad: 'ALTA',
          estado: 'PENDIENTE',
          created_by: userId,
          consulta_id: consultaId,
          expediente_id: null,
          fecha_vencimiento: null,
        })
      }

      if (alertaDestinatarioId && alertaTitulo) {
        await (supabase as any).from('alertas').insert({
          tipo: 'TAREA_ASIGNADA',
          titulo: alertaTitulo,
          mensaje: alertaMensaje ?? '',
          destinatario_id: alertaDestinatarioId,
          prioridad: 'ALTA',
          payload: { consulta_id: consultaId },
        })

        const { data: { session } } = await supabase.auth.getSession()
        fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/dispatch-alert-notification`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token}`,
            apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            tipo: 'TAREA_ASIGNADA',
            usuario_id: alertaDestinatarioId,
            titulo: alertaTitulo,
            mensaje: alertaMensaje ?? '',
            url: `/consultas/${consultaId}`,
          }),
        }).catch(e => console.error('[cambiarEstado] dispatch error', e))
      }
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['consulta', vars.consultaId] })
      qc.invalidateQueries({ queryKey: ['consultas'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Asignar tarea a cualquier perfil desde una consulta (sin cambiar estado)
// ---------------------------------------------------------------------------

export function useAsignarTareaConsulta() {
  const supabase = createClient()
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)

  return useMutation({
    mutationFn: async ({
      consultaId,
      destinatarioId,
      titulo,
      descripcion,
    }: {
      consultaId: string
      destinatarioId: string
      titulo: string
      descripcion?: string
    }) => {
      if (userId) {
        const { error: tareaErr } = await (supabase as any).from('tareas').insert({
          titulo,
          descripcion: descripcion ?? null,
          asignado_a: destinatarioId,
          asignados: [destinatarioId],
          prioridad: 'ALTA',
          estado: 'PENDIENTE',
          created_by: userId,
          consulta_id: consultaId,
          expediente_id: null,
          fecha_vencimiento: null,
        })
        if (tareaErr) throw tareaErr
      }

      await (supabase as any).from('alertas').insert({
        tipo: 'TAREA_ASIGNADA',
        titulo,
        mensaje: descripcion ?? titulo,
        destinatario_id: destinatarioId,
        prioridad: 'ALTA',
        payload: { consulta_id: consultaId },
      })

      const { data: { session } } = await supabase.auth.getSession()
      fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/dispatch-alert-notification`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          tipo: 'TAREA_ASIGNADA',
          usuario_id: destinatarioId,
          titulo,
          mensaje: descripcion ?? titulo,
          url: `/consultas/${consultaId}`,
        }),
      }).catch(e => console.error('[asignarTarea] dispatch error', e))
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tareas'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Convertir consulta en expediente
// ---------------------------------------------------------------------------

export function useConvertirConsultaAExpediente() {
  const supabase = createClient()
  const qc = useQueryClient()

  return useMutation({
    mutationFn: async ({
      consulta_id,
      cliente_id,
      fuero,
      observaciones,
    }: {
      consulta_id: string
      cliente_id: string
      fuero?: string | null
      observaciones?: string | null
    }): Promise<string> => {
      const { data, error } = await supabase.rpc('create_expediente', {
        p_cliente_id: cliente_id,
        p_tipo_tramite_id: null as unknown as string,
        p_prioridad: 'MEDIA',
        p_es_propio: true,
        p_observaciones: observaciones ?? undefined,
      })
      if (error) throw error

      const expId =
        typeof data === 'object' && data !== null && 'id' in data
          ? (data as { id: string }).id
          : (data as string)

      if (fuero) {
        await (supabase as any).from('expedientes').update({ fuero }).eq('id', expId)
      }

      const { error: updErr } = await (supabase as any)
        .from('consultas')
        .update({
          estado: 'convertida',
          convertida_expediente_id: expId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', consulta_id)
      if (updErr) throw updErr

      // Migrar adjuntos de la consulta al expediente recién creado
      await (supabase as any)
        .from('adjuntos')
        .update({ expediente_id: expId, consulta_id: null })
        .eq('consulta_id', consulta_id)
        .is('deleted_at', null)

      return expId
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['consultas'] })
      qc.invalidateQueries({ queryKey: ['expedientes'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Conteo por estado (dashboard widget)
// ---------------------------------------------------------------------------

export function useConsultasConteo() {
  const supabase = createClient()
  return useQuery<Record<ConsultaEstado, number>>({
    queryKey: ['consultas-conteo'],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from('consultas')
        .select('estado')
        .not('estado', 'in', '(convertida,resuelta,descartada)')
      const conteo: Record<string, number> = {}
      for (const row of (data ?? [])) {
        conteo[row.estado] = (conteo[row.estado] ?? 0) + 1
      }
      return conteo as Record<ConsultaEstado, number>
    },
    staleTime: 60_000,
  })
}

export interface ConsultasFunnelData {
  activas: Record<string, number>
  totalActivas: number
  convertidas30d: number
  resueltasDescartadas30d: number
  tasaConversion: number | null
}

export function useConsultasFunnel() {
  const supabase = createClient()
  return useQuery<ConsultasFunnelData>({
    queryKey: ['consultas-funnel'],
    queryFn: async () => {
      const thirtyDaysAgo = new Date()
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

      const [activeRes, terminalRes] = await Promise.all([
        (supabase as any)
          .from('consultas')
          .select('estado')
          .not('estado', 'in', '(convertida,resuelta,descartada)'),
        (supabase as any)
          .from('consultas')
          .select('estado')
          .in('estado', ['convertida', 'resuelta', 'descartada'])
          .gte('updated_at', thirtyDaysAgo.toISOString()),
      ])

      const activas: Record<string, number> = {}
      for (const row of (activeRes.data ?? [])) {
        activas[row.estado] = (activas[row.estado] ?? 0) + 1
      }

      let convertidas30d = 0
      let resueltasDescartadas30d = 0
      for (const row of (terminalRes.data ?? [])) {
        if (row.estado === 'convertida') convertidas30d++
        else resueltasDescartadas30d++
      }

      const totalTerminal = convertidas30d + resueltasDescartadas30d
      const tasaConversion = totalTerminal > 0
        ? Math.round((convertidas30d / totalTerminal) * 100)
        : null

      return {
        activas,
        totalActivas: Object.values(activas).reduce((a, b) => a + b, 0),
        convertidas30d,
        resueltasDescartadas30d,
        tasaConversion,
      }
    },
    staleTime: 60_000,
  })
}


// ---------------------------------------------------------------------------
// Qué pasó con la consulta (panel «¿Qué pasó?»): el resultado en un solo paso, con el motivo si no sigue y la fecha
// para volver a contactar si queda abierta. Al cerrarla (descartada o resuelta) se cierran sus tareas pendientes.
// ---------------------------------------------------------------------------

export interface ResultadoConsultaInput {
  consultaId: string
  estado: ConsultaEstado
  motivo?: MotivoDescarte | null
  nota?: string | null
  seguimientoEl?: string | null
}

/** Escrituras del resultado de una consulta: con señal y al enviar lo que quedó pendiente (lib/cola-envios). */
async function guardarResultadoConsulta({ input, userId, ahora }: { input: ResultadoConsultaInput; userId: string | undefined; ahora: string }) {
  const { consultaId, estado, motivo, nota, seguimientoEl } = input
  const cierra = estado === 'descartada' || estado === 'resuelta'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createClient() as any
  const { error } = await db.from('consultas').update({
    estado,
    estado_changed_at: ahora,
    updated_at: ahora,
    resultado_at: ahora,
    estado_notas: nota?.trim() || null,
    motivo_descarte: estado === 'descartada' ? (motivo ?? 'otro') : null,
    seguimiento_el: cierra ? null : (seguimientoEl || null),
    ...(cierra ? { assigned_to: null } : {}),
  }).eq('id', consultaId)
  if (error) throw error
  const partes = [
    `Resultado: ${ESTADO_LABEL[estado]}`,
    estado === 'descartada' ? MOTIVO_DESCARTE_LABEL[motivo ?? 'otro'] : null,
    !cierra && seguimientoEl ? `volver a contactar el ${seguimientoEl.split('-').reverse().join('/')}` : null,
    nota?.trim() || null,
  ].filter(Boolean)
  await db.from('consulta_actividad').insert({
    consulta_id: consultaId, tipo: 'cambio_estado', descripcion: partes.join(' — '), created_by: userId,
  })
  // Cerrada, sus tareas pendientes ya no tienen sentido.
  if (cierra) {
    await db.from('tareas').update({ estado: 'CANCELADA', updated_at: ahora })
      .eq('consulta_id', consultaId).in('estado', ['PENDIENTE', 'EN_PROGRESO'])
  }
}

registrarEjecutor('resultado-consulta', (p) => guardarResultadoConsulta(p as Parameters<typeof guardarResultadoConsulta>[0]))

export function useResultadoConsulta() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  return useMutation({
    networkMode: 'always',
    mutationFn: async (input: ResultadoConsultaInput) => {
      const payload = { input, userId, ahora: new Date().toISOString() }
      return enviarOEncolar('resultado-consulta', `Resultado de la consulta: ${ESTADO_LABEL[input.estado]}`, payload,
        () => guardarResultadoConsulta(payload))
    },
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: ['consultas'] })
      qc.invalidateQueries({ queryKey: ['consultas-conteo'] })
      qc.invalidateQueries({ queryKey: ['consulta', v.consultaId] })
      qc.invalidateQueries({ queryKey: ['consulta-actividad', v.consultaId] })
      qc.invalidateQueries({ queryKey: ['tareas'] })
    },
  })
}
