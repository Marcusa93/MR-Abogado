import { avisoConDeshacer } from '@/stores/toast-store'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

const supabase = createClient()

export interface PlazoProcesalInline {
  tipo_acto: string
  dias: number
  es_habiles: boolean
  base_legal: string | null
  fecha_actuacion: string   // 'YYYY-MM-DD'
  fecha_vencimiento: string // 'YYYY-MM-DD'
  confianza: 'alta' | 'media' | 'baja'
  estado: 'pendiente' | 'confirmado' | 'descartado'
}

export interface SaeNotificacion {
  id: string
  profile_id: string
  sae_notif_id: string
  expediente_id: string | null
  numero_expediente: string | null
  caratula: string | null
  oficina: string | null
  tipo: string | null
  titulo: string | null
  // fecha_emision = fecha que aparece en el casillero electrónico = inicio del plazo procesal
  fecha_emision: string | null
  // fecha_captura = cuándo el scraper detectó la notificación (puede diferir horas de fecha_emision)
  fecha_captura: string
  leida: boolean
  leida_at: string | null
  notified_push_at: string | null
  notified_email_at: string | null
  // confirmación explícita de que el abogado fue al portal SAE y lo verificó allí
  confirmado_visto_en_sae_at: string | null
  confirmado_visto_por: string | null
  created_at: string
  raw_payload?: { fuero?: string; ver_url?: string; leido_portal?: boolean; destinatario?: string } | null
  // Clasificación IA de prioridad (migración 050)
  prioridad?: 'urgente' | 'normal' | 'info' | null
  plazo_estimado_dias?: number | null
  ia_resumen?: string | null
  ia_analyzed_at?: string | null
  // Plazo procesal calculado por IA (migración 20260714)
  plazo_sugerido?: PlazoProcesalInline | null
  // Join con expediente local (si está vinculado)
  expediente?: { id: string; caratula: string | null; numero: string | null } | null
}

export interface SaeNotifPreferences {
  sae_notif_enabled: boolean
  sae_notif_push: boolean
  sae_notif_email: boolean
  sae_notif_email_addresses: string[]
  sae_notif_push_quiet: boolean
  sae_notif_weekend: boolean
  sae_fueros_seleccionados: string[]
}

// ── Lista ──────────────────────────────────────────────────────

export function useSaeNotificaciones(opts: { unreadOnly?: boolean; limit?: number } = {}) {
  return useQuery<SaeNotificacion[]>({
    queryKey: ['sae-notificaciones', opts.unreadOnly ?? false, opts.limit ?? 50],
    queryFn: async () => {
      const nowIso = new Date().toISOString()
      let q = supabase
        .from('sae_notificaciones' as never)
        .select('*, raw_payload, expediente:expedientes(id, caratula, numero)')
        // Excluir items snoozed cuyo timeout aún no expiró
        .or(`snoozed_until.is.null,snoozed_until.lt.${nowIso}`)
        // Más reciente primero: por fecha del portal, con fallback al created_at local
        .order('fecha_emision', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(opts.limit ?? 50)
      if (opts.unreadOnly) q = q.eq('leida', false)
      const { data, error } = await q
      if (error) throw error
      return ((data ?? []) as unknown as (SaeNotificacion & { expediente: SaeNotificacion['expediente'] | SaeNotificacion['expediente'][] })[])
        .map(r => ({
          ...r,
          expediente: Array.isArray(r.expediente) ? r.expediente[0] ?? null : r.expediente,
        })) as SaeNotificacion[]
    },
    refetchInterval: 60_000, // refresca cada minuto por si el cron metió cosas nuevas
  })
}

export function useSaeNotifUnreadCount() {
  return useQuery<number>({
    queryKey: ['sae-notificaciones-unread-count'],
    queryFn: async () => {
      const nowIso = new Date().toISOString()
      const { count, error } = await supabase
        .from('sae_notificaciones' as never)
        .select('id', { count: 'exact', head: true })
        .eq('leida', false)
        .or(`snoozed_until.is.null,snoozed_until.lt.${nowIso}`)
      if (error) throw error
      return count ?? 0
    },
    refetchInterval: 60_000,
  })
}

/** Notificaciones del SAE sin leer de un expediente. */
export function useSaeNotificacionesExpediente(expedienteId: string) {
  return useQuery<SaeNotificacion[]>({
    queryKey: ['sae-notificaciones', 'expediente', expedienteId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sae_notificaciones' as never)
        .select('*')
        .eq('expediente_id', expedienteId)
        .eq('leida', false)
        .order('fecha_emision', { ascending: false, nullsFirst: false })
        .limit(20)
      if (error) throw error
      return (data ?? []) as unknown as SaeNotificacion[]
    },
    enabled: !!expedienteId,
    staleTime: 30_000,
  })
}

/** Novedades del SAE sin leer, contadas por expediente (para listas y fichas). */
export function useSaeNovedadesPorExpediente() {
  return useQuery<Map<string, number>>({
    queryKey: ['sae-notificaciones', 'por-expediente'],
    queryFn: async () => {
      const nowIso = new Date().toISOString()
      const { data, error } = await supabase
        .from('sae_notificaciones' as never)
        .select('expediente_id')
        .eq('leida', false)
        .not('expediente_id', 'is', null)
        .or(`snoozed_until.is.null,snoozed_until.lt.${nowIso}`)
      if (error) throw error
      const map = new Map<string, number>()
      for (const r of (data ?? []) as { expediente_id: string }[]) map.set(r.expediente_id, (map.get(r.expediente_id) ?? 0) + 1)
      return map
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  })
}

// ── Mark as read ──────────────────────────────────────────────

export function useMarkSaeNotifAsRead() {
  const qc = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      // Vamos por la edge function para que capture IP/UA y registre la
      // constancia legal de visualización (migración 00049). Si falla,
      // hacemos fallback al update directo para no bloquear al usuario.
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      const { error } = await supabase.functions.invoke('record-sae-notif-view', {
        body: { notif_id: id, timezone: tz },
      })
      if (error) {
        console.warn('record-sae-notif-view failed, fallback to direct update', error)
        const { error: fbErr } = await supabase
          .from('sae_notificaciones' as never)
          .update({ leida: true, leida_at: new Date().toISOString() } as never)
          .eq('id', id)
        if (fbErr) throw fbErr
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sae-notificaciones'] })
      qc.invalidateQueries({ queryKey: ['sae-notificaciones-unread-count'] })
      qc.invalidateQueries({ queryKey: ['sidebar-badges'] })
    },
  })
}

export function useMarkAllSaeNotifAsRead() {
  const qc = useQueryClient()
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['sae-notificaciones'] })
    qc.invalidateQueries({ queryKey: ['sae-notificaciones-unread-count'] })
    qc.invalidateQueries({ queryKey: ['sidebar-badges'] })
  }
  return useMutation<string[], Error, void>({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from('sae_notificaciones' as never)
        .update({ leida: true, leida_at: new Date().toISOString() } as never)
        .eq('leida', false)
        .select('id')
      if (error) throw error
      return ((data ?? []) as { id: string }[]).map((r) => r.id)
    },
    // Sin «¿Seguro?»: se marcan en el acto y el aviso trae «Deshacer», que las vuelve a dejar sin leer.
    onSuccess: (ids) => {
      refrescar()
      if (!ids.length) return
      avisoConDeshacer(ids.length === 1 ? '1 novedad marcada como leída' : `${ids.length} novedades marcadas como leídas`, async () => {
        const { error } = await supabase
          .from('sae_notificaciones' as never)
          .update({ leida: false, leida_at: null } as never)
          .in('id', ids)
        if (error) throw error
        refrescar()
      })
    },
  })
}

// ── Preferencias ───────────────────────────────────────────────

export function useSaeNotifPreferences() {
  return useQuery<SaeNotifPreferences | null>({
    queryKey: ['sae-notif-preferences'],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return null
      const { data, error } = await supabase
        .from('profiles')
        .select('sae_notif_enabled, sae_notif_push, sae_notif_email, sae_notif_email_addresses, sae_notif_push_quiet, sae_notif_weekend, sae_fueros_seleccionados' as never)
        .eq('id', user.id)
        .single()
      if (error) throw error
      return data as unknown as SaeNotifPreferences
    },
  })
}

// ── Trigger manual del poll (usuario aprieta "Sincronizar ahora") ─────────

export interface PollResult {
  ok: boolean
  profiles_checked: number
  notifs_nuevas: number
  push_enviados: number
  push_diferidos: number
  emails_enviados: number
  fueros_iterados?: string[]
  fueros_con_novedades_detectadas?: string[] | null
  discovery_mode?: 'auto' | 'manual'
  errores: { profile_id: string; error: string }[]
  skip_reasons?: { profile_id: string; reason: string }[]
  profiles_skipped?: number
  debug?: {
    discovery?: {
      status: number
      finalUrl: string
      hops: number
      htmlLen: number
      anchorsFound: number
      log: string[]
    }
    fueros: { slug: string; pages: number; items: number; firstStatus: number; htmlLen: number; error?: string }[]
  } | null
}

export function useTriggerSaePoll() {
  return useMutation<PollResult, Error, void>({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('sae-poll-notificaciones', {
        body: {},
      })
      if (error) {
        // intentar extraer mensaje del body si vino
        const ctx = (error as { context?: Response }).context
        if (ctx instanceof Response) {
          const errBody = await ctx.json().catch(() => null) as { error?: string } | null
          if (errBody?.error) throw new Error(errBody.error)
        }
        throw error
      }
      return data as PollResult
    },
  })
}

export function useUpdateSaeNotifPreferences() {
  const qc = useQueryClient()
  return useMutation<void, Error, Partial<SaeNotifPreferences>>({
    mutationFn: async (patch) => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('No autenticado')
      const { error } = await supabase
        .from('profiles')
        .update(patch as never)
        .eq('id', user.id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sae-notif-preferences'] }),
  })
}

// ── Constancia legal de visualización ──────────────────────────

export interface SaeNotifConstancia {
  view_id: string
  viewed_at: string
  ip: string | null
  user_agent: string | null
  timezone: string | null
  notif_snapshot: Record<string, unknown>
  total_views: number
}

export function useSaeNotifConstancia(notifId: string | null) {
  return useQuery<SaeNotifConstancia | null>({
    queryKey: ['sae-notif-constancia', notifId],
    enabled: !!notifId,
    queryFn: async () => {
      if (!notifId) return null
      const { data, error } = await (supabase.rpc as any)('get_sae_notif_constancia', {
        p_notif_id: notifId,
      })
      if (error) throw error
      const row = Array.isArray(data) ? data[0] : data
      return row ?? null
    },
  })
}

// ── Snooze ─────────────────────────────────────────────────────

export function useSnoozeSaeNotif() {
  const qc = useQueryClient()
  return useMutation<void, Error, { id: string; until: Date }>({
    mutationFn: async ({ id, until }) => {
      const { error } = await (supabase.rpc as any)('snooze_sae_notif', {
        p_notif_id: id,
        p_until: until.toISOString(),
      })
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sae-notificaciones'] })
      qc.invalidateQueries({ queryKey: ['sae-notificaciones-unread-count'] })
      qc.invalidateQueries({ queryKey: ['sidebar-badges'] })
    },
  })
}

// ── Confirmar vista en portal SAE ─────────────────────────────
// Distinto de "marcar como leída en la app": esto registra que el abogado
// fue al portal SAE y verificó la notificación allí (relevante para plazos).

export function useConfirmarVistaSae() {
  const qc = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('No autenticado')
      const { error } = await supabase
        .from('sae_notificaciones' as never)
        .update({
          confirmado_visto_en_sae_at: new Date().toISOString(),
          confirmado_visto_por: user.id,
        } as never)
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sae-notificaciones'] }),
  })
}

// ── Estado del rastreador ───────────────────────────────────────
// Cada control del casillero queda en sae_notif_corridas (lo escribe sae-poll-notificaciones).
// El cron solo encola el pedido: esta tabla es la que dice si el control funcionó.

export interface CorridaSae {
  id: number
  origen: 'cron' | 'manual'
  inicio: string
  fin: string
  ok: boolean
  perfiles: number
  nuevas: number
  revinculadas: number
  clasificadas: number
  errores: { error?: string }[]
  salteados: { reason?: string }[]
  nota: string | null
}

export function useCorridasSae() {
  return useQuery<CorridaSae[]>({
    queryKey: ['sae-notif-corridas'],
    queryFn: async () => {
      // La tabla es nueva y todavía no está en database.types.ts
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from('sae_notif_corridas')
        .select('id, origen, inicio, fin, ok, perfiles, nuevas, revinculadas, clasificadas, errores, salteados, nota')
        .order('fin', { ascending: false }).limit(10)
      if (error) throw error
      return (data ?? []) as CorridaSae[]
    },
    refetchInterval: 5 * 60_000,
  })
}
