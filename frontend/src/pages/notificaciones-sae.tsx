// Notificaciones SAE — bandeja del casillero electrónico.
//
// Arriba, el estado del rastreador (sae_notif_corridas): si el último control falló o es viejo,
// se ve. Debajo, los plazos que sugirió la IA (sin verificar; los vencidos aparte) y la bandeja,
// agrupada por fecha de depósito: una línea por notificación, el detalle al tocarla.
// Un solo formato de fecha en toda la pantalla: dd/mm/aaaa (y hh:mm cuando importa la hora).

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle, BellOff, Check, CheckCheck, ChevronDown, Clock, ExternalLink, FileCheck2, FileText, Loader2,
  RefreshCw, Search, ShieldCheck, TriangleAlert, X,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { PageHeader } from '@/components/shared/page-header'
import { EmptyState } from '@/components/shared/empty-state'
import { ConstanciaModal } from '@/components/sae/constancia-modal'
import {
  useCorridasSae, useConfirmarVistaSae, useMarkAllSaeNotifAsRead, useMarkSaeNotifAsRead,
  useSaeNotifPreferences, useSaeNotificaciones, useTriggerSaePoll,
  type CorridaSae, type PollResult, type SaeNotificacion,
} from '@/hooks/use-sae-notificaciones'
import { useConfirmarPlazo, useDescartarPlazo, usePlazoPropuestos, type PlazoPropuesto } from '@/hooks/use-plazos-propuestos'
import { getFueroLabel } from '@/lib/sae-fueros'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

const PORTAL_URL = 'https://portaldelsae.justucuman.gov.ar/inicializando?module=notificaciones-digitales'

// ── Fechas: un solo formato ──────────────────────────────────────────────────

/** Día de una fecha "de calendario" (depósito, vencimiento): se toma tal cual, sin zona horaria. */
function dia(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-')
  return d && m && a ? `${d}/${m}/${a}` : '—'
}

/** Momento (detección, control, confirmación): en hora local. */
function momento(iso: string | null | undefined): string {
  if (!iso) return '—'
  try { return format(parseISO(iso), 'dd/MM/yyyy HH:mm') } catch { return '—' }
}

function hoyIso(): string {
  return format(new Date(), 'yyyy-MM-dd')
}

function ayerIso(): string {
  return format(new Date(Date.now() - 86_400_000), 'yyyy-MM-dd')
}

const TIPO_ACTO = (s: string) => {
  const t = s.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// ── Estado del rastreador ────────────────────────────────────────────────────

function EstadoRastreador({ corridas }: { corridas: CorridaSae[] }) {
  const ultima = corridas[0]
  const ultimaOk = corridas.find((c) => c.ok)
  if (!ultima) {
    return (
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-sm text-zinc-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-300">
        <span className="h-2 w-2 rounded-full bg-zinc-400" />
        Todavía no hay controles registrados. El próximo queda anotado acá.
      </div>
    )
  }
  const horas = (Date.now() - new Date(ultimaOk?.fin ?? 0).getTime()) / 3_600_000
  const fallo = !ultima.ok
  const viejo = !fallo && horas > 30
  const detalleError = [...(ultima.errores ?? []).map((e) => e.error), ...(ultima.salteados ?? []).map((s) => s.reason)]
    .filter(Boolean).slice(0, 2).join(' · ')

  return (
    <div className={cn(
      'mb-4 flex items-start gap-3 rounded-xl border px-4 py-2.5 text-sm',
      fallo ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
        : viejo ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
          : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/[0.07] dark:text-emerald-200',
    )}>
      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', fallo ? 'bg-rose-500' : viejo ? 'bg-amber-500' : 'bg-emerald-500')} />
      <div className="min-w-0 flex-1">
        {fallo ? (
          <>
            <p className="font-semibold">Falló el control del casillero del {momento(ultima.fin)}</p>
            <p className="mt-0.5 text-xs opacity-90">
              {detalleError || ultima.nota || 'Error sin detalle.'}
              {ultimaOk ? ` · Último control correcto: ${momento(ultimaOk.fin)}.` : ''}
            </p>
          </>
        ) : (
          <p>
            <span className="font-semibold">Último control del casillero: {momento(ultima.fin)}</span>
            {' · '}
            {ultima.nota ?? (ultima.nuevas ? `${ultima.nuevas} ${ultima.nuevas === 1 ? 'notificación nueva' : 'notificaciones nuevas'}` : 'sin novedades')}
            {viejo && ' · hace más de 30 horas que no se controla'}
          </p>
        )}
      </div>
      <span className="hidden shrink-0 text-xs opacity-70 sm:inline">Se controla a las 00:15 y 08:30</span>
    </div>
  )
}

// ── Plazos sugeridos por la IA ───────────────────────────────────────────────

function FilaPlazo({ p, vencido }: { p: PlazoPropuesto; vencido: boolean }) {
  const confirmar = useConfirmarPlazo()
  const descartar = useDescartarPlazo()
  const plazo = p.plazo_sugerido
  const caratula = p.expediente?.caratula ?? p.caratula ?? (p.numero_expediente ? `Exp. ${p.numero_expediente}` : 'Sin carátula')
  const tituloTarea = `${TIPO_ACTO(plazo.tipo_acto)} — ${caratula}`
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          {TIPO_ACTO(plazo.tipo_acto)}
          <span className="font-normal text-zinc-500 dark:text-zinc-400"> · {plazo.dias} días {plazo.es_habiles ? 'hábiles' : 'corridos'} desde {dia(plazo.fecha_actuacion)}</span>
        </p>
        <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400" title={caratula}>
          {caratula}{plazo.base_legal ? ` · ${plazo.base_legal}` : ''}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className={cn('text-sm font-semibold tabular-nums', vencido ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300')}>
          {vencido ? 'Venció' : 'Vence'} {dia(plazo.fecha_vencimiento)}
        </span>
        {!vencido && (
          <button
            type="button"
            onClick={() => confirmar.mutate(
              { notifId: p.id, plazo, expedienteId: p.expediente_id, tituloTarea },
              { onSuccess: () => toast.success('Tarea creada con ese vencimiento'), onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo crear la tarea') },
            )}
            disabled={confirmar.isPending}
            className="btn btn-primary btn-sm"
          >
            {confirmar.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            Crear tarea
          </button>
        )}
        {p.expediente_id && (
          <Link to={`/expedientes/${p.expediente_id}?vista=lm&nid=${p.id}`} className="btn btn-ghost btn-sm" title="Abrir en el expediente">
            <FileText className="h-3 w-3" />
          </Link>
        )}
        <button
          type="button"
          onClick={() => descartar.mutate({ notifId: p.id, plazo })}
          disabled={descartar.isPending}
          className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40 dark:hover:bg-white/5 dark:hover:text-zinc-200"
          title={vencido ? 'Descartar (ya se atendió o no correspondía)' : 'Descartar la sugerencia'}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  )
}

function PlazosSugeridos() {
  const { data: plazos = [] } = usePlazoPropuestos()
  const [verVencidos, setVerVencidos] = useState(false)
  const hoy = hoyIso()
  const vigentes = plazos.filter((p) => p.plazo_sugerido.fecha_vencimiento >= hoy)
  const vencidos = plazos.filter((p) => p.plazo_sugerido.fecha_vencimiento < hoy)
  if (!plazos.length) return null
  return (
    <section className="mb-5 overflow-hidden rounded-xl border border-amber-200 bg-white dark:border-amber-500/20 dark:bg-white/[0.02]">
      <header className="flex items-center gap-2 border-b border-amber-100 bg-amber-50/70 px-4 py-2.5 dark:border-amber-500/10 dark:bg-amber-500/[0.06]">
        <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Plazos sugeridos</h2>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">la IA identifica el acto; días y artículo salen de la tabla validada. Revisá que el acto sea el correcto.</span>
      </header>
      {vigentes.length > 0 && (
        <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
          {vigentes.map((p) => <FilaPlazo key={p.id} p={p} vencido={false} />)}
        </ul>
      )}
      {vencidos.length > 0 && (
        <div className={cn(vigentes.length > 0 && 'border-t border-zinc-100 dark:border-white/[0.06]')}>
          <button
            type="button"
            onClick={() => setVerVencidos((v) => !v)}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-medium text-rose-700 hover:bg-rose-50/60 dark:text-rose-300 dark:hover:bg-rose-500/5"
          >
            <TriangleAlert className="h-3.5 w-3.5" />
            {vencidos.length === 1 ? '1 sugerencia vencida sin confirmar' : `${vencidos.length} sugerencias vencidas sin confirmar`}
            <span className="font-normal text-zinc-500 dark:text-zinc-400">— si se atendieron o no correspondían, descartalas</span>
            <ChevronDown className={cn('ml-auto h-3.5 w-3.5 transition-transform', verVencidos && 'rotate-180')} />
          </button>
          {verVencidos && (
            <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {vencidos.map((p) => <FilaPlazo key={p.id} p={p} vencido />)}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

// ── Una notificación ─────────────────────────────────────────────────────────

function Notificacion({ n, abierta, onAlternar }: { n: SaeNotificacion; abierta: boolean; onAlternar: () => void }) {
  const marcar = useMarkSaeNotifAsRead()
  const confirmarVista = useConfirmarVistaSae()
  const [constancia, setConstancia] = useState(false)
  const nueva = !n.leida
  const urgente = n.prioridad === 'urgente'
  const caratula = n.expediente?.caratula ?? n.caratula ?? (n.raw_payload?.destinatario ? `Destinatario: ${n.raw_payload.destinatario}` : null)
  const fuero = getFueroLabel(n.raw_payload?.fuero)
  const plazo = n.plazo_sugerido && n.plazo_sugerido.estado === 'pendiente' ? n.plazo_sugerido : null
  const deposito = n.fecha_emision?.slice(0, 10) ?? null
  const atrasoDias = deposito
    ? Math.max(0, Math.round((new Date(n.fecha_captura.slice(0, 10)).getTime() - new Date(deposito).getTime()) / 86_400_000))
    : null

  return (
    <li className="relative">
      {(nueva || urgente) && (
        <span className={cn('absolute inset-y-2 left-0 w-[3px] rounded-full', urgente ? 'bg-rose-500' : 'bg-[var(--brand-accent)]')} />
      )}
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={abierta}
        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/[0.03]"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            {urgente && <span className="text-rose-600 dark:text-rose-400">Urgente{n.plazo_estimado_dias != null ? ` · ${n.plazo_estimado_dias} días` : ''}</span>}
            <span className="truncate">{n.tipo ?? 'Notificación'}</span>
            {plazo && <span className="normal-case tracking-normal text-amber-700 dark:text-amber-300">· plazo sugerido</span>}
          </div>
          <p className={cn('mt-0.5 line-clamp-2 text-sm leading-snug text-zinc-900 dark:text-zinc-50', nueva ? 'font-semibold' : 'font-medium')}>
            {n.titulo ?? n.ia_resumen ?? 'Sin título'}
          </p>
          {caratula && <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400" title={caratula}>{caratula}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
          {n.numero_expediente && <span className="text-xs font-medium tabular-nums text-zinc-600 dark:text-zinc-300">Exp. {n.numero_expediente}</span>}
          <ChevronDown className={cn('h-4 w-4 text-zinc-400 transition-transform', abierta && 'rotate-180')} />
        </div>
      </button>

      {abierta && (
        <div className="space-y-3 px-4 pb-4">
          {n.ia_resumen && n.ia_resumen !== n.titulo && (
            <p className="rounded-lg bg-zinc-50 px-3 py-2 text-sm leading-relaxed text-zinc-700 dark:bg-white/[0.04] dark:text-zinc-200">{n.ia_resumen}</p>
          )}

          <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
            <div className="flex gap-2">
              <dt className="text-zinc-500 dark:text-zinc-400">Depositada en el casillero</dt>
              <dd className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">{deposito ? dia(deposito) : 'sin fecha en el portal'}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-zinc-500 dark:text-zinc-400">Detectada por la app</dt>
              <dd className="tabular-nums text-zinc-700 dark:text-zinc-200">
                {momento(n.fecha_captura)}
                {atrasoDias ? <span className="ml-1 text-amber-700 dark:text-amber-400">({atrasoDias} {atrasoDias === 1 ? 'día' : 'días'} después)</span> : null}
              </dd>
            </div>
            {n.oficina && (
              <div className="flex gap-2 sm:col-span-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Oficina</dt>
                <dd className="text-zinc-700 dark:text-zinc-200">{n.oficina}{fuero ? ` · ${fuero}` : ''}</dd>
              </div>
            )}
          </dl>

          {plazo && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/[0.06] dark:text-amber-200">
              <span className="font-semibold">Plazo sugerido (acto identificado por la IA):</span>{' '}
              {TIPO_ACTO(plazo.tipo_acto)}, {plazo.dias} días {plazo.es_habiles ? 'hábiles' : 'corridos'} desde {dia(plazo.fecha_actuacion)} → vence {dia(plazo.fecha_vencimiento)}
              {plazo.base_legal ? ` · ${plazo.base_legal}` : ''}.
              {!deposito && ' Calculado desde la detección: no hay fecha de depósito.'}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {n.expediente_id ? (
              <Link to={`/expedientes/${n.expediente_id}?vista=lm&nid=${n.id}`} className="btn btn-secondary btn-sm">
                <FileText className="h-3.5 w-3.5" /> Abrir en el expediente
              </Link>
            ) : (
              <span className="text-xs text-zinc-500 dark:text-zinc-400">La causa no está cargada en el sistema.</span>
            )}
            <a href={n.raw_payload?.ver_url || PORTAL_URL} target="_blank" rel="noreferrer noopener" className="btn btn-ghost btn-sm">
              <ExternalLink className="h-3.5 w-3.5" /> Ver en el portal
            </a>
            {n.confirmado_visto_en_sae_at ? (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300" title="Registrado que se verificó en el portal del SAE">
                <ShieldCheck className="h-3.5 w-3.5" /> Revisada en el SAE el {momento(n.confirmado_visto_en_sae_at)}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => confirmarVista.mutate(n.id, {
                  onSuccess: () => toast.success('Queda registrado que la revisaste en el portal del SAE'),
                  onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo registrar'),
                })}
                disabled={confirmarVista.isPending}
                className="btn btn-ghost btn-sm"
                title="Marcalo cuando hayas ido al portal del SAE y verificado la notificación allí"
              >
                {confirmarVista.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                Revisé en el SAE
              </button>
            )}
            {!nueva && (
              <button type="button" onClick={() => setConstancia(true)} className="btn btn-ghost btn-sm" title="Constancia de toma de conocimiento en la app">
                <FileCheck2 className="h-3.5 w-3.5" /> Constancia
              </button>
            )}
            <div className="flex-1" />
            {nueva && (
              <button type="button" onClick={() => marcar.mutate(n.id)} disabled={marcar.isPending} className="btn btn-ghost btn-sm">
                {marcar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Marcar como leída
              </button>
            )}
          </div>
        </div>
      )}
      {constancia && <ConstanciaModal notifId={n.id} onClose={() => setConstancia(false)} />}
    </li>
  )
}

// ── Página ───────────────────────────────────────────────────────────────────

const PRIO: Record<string, number> = { urgente: 0, normal: 1, info: 2 }

export default function NotificacionesSaePage() {
  const [filtro, setFiltro] = useState<'unread' | 'all'>('unread')
  const [busqueda, setBusqueda] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)
  const { data: notifs = [], isLoading } = useSaeNotificaciones({ unreadOnly: filtro === 'unread', limit: filtro === 'all' ? 300 : 100 })
  const { data: prefs } = useSaeNotifPreferences()
  const { data: corridas = [] } = useCorridasSae()
  const marcarTodo = useMarkAllSaeNotifAsRead()
  const sincronizar = useTriggerSaePoll()
  const qc = useQueryClient()
  const [ultimoResultado, setUltimoResultado] = useState<PollResult | null>(null)

  // Agrupadas por día de depósito (lo que inicia el plazo); dentro del día, las urgentes primero.
  const grupos = useMemo(() => {
    const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    const q = norm(busqueda.trim())
    const visibles = q
      ? notifs.filter((n) => [n.tipo, n.titulo, n.numero_expediente, n.oficina, n.caratula, n.expediente?.caratula, n.ia_resumen, n.raw_payload?.destinatario]
        .some((v) => norm(v).includes(q)))
      : notifs
    const porDia = new Map<string, SaeNotificacion[]>()
    for (const n of visibles) {
      const d = (n.fecha_emision ?? n.fecha_captura).slice(0, 10)
      porDia.set(d, [...(porDia.get(d) ?? []), n])
    }
    return [...porDia.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([d, items]) => ({
        dia: d,
        items: items.sort((a, b) => (PRIO[a.prioridad ?? 'normal'] ?? 1) - (PRIO[b.prioridad ?? 'normal'] ?? 1)),
      }))
  }, [notifs, busqueda])

  const total = grupos.reduce((s, g) => s + g.items.length, 0)
  const hoy = hoyIso()
  const ayer = ayerIso()

  const sincronizarAhora = () => sincronizar.mutate(undefined, {
    onSuccess: (r) => {
      setUltimoResultado(r)
      toast.success(r.notifs_nuevas
        ? `${r.notifs_nuevas} ${r.notifs_nuevas === 1 ? 'notificación nueva' : 'notificaciones nuevas'}`
        : 'Casillero controlado: no hay novedades')
      if (r.errores?.length) toast.error(`Hubo ${r.errores.length === 1 ? 'un error' : `${r.errores.length} errores`} en el control`)
      qc.invalidateQueries({ queryKey: ['sae-notificaciones'] })
      qc.invalidateQueries({ queryKey: ['sae-notificaciones-unread-count'] })
      qc.invalidateQueries({ queryKey: ['sidebar-badges', 'sae-notif-unread'] })
      qc.invalidateQueries({ queryKey: ['sae-notif-corridas'] })
      qc.invalidateQueries({ queryKey: ['plazos-propuestos'] })
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        className="mb-4"
        eyebrow="Casillero electrónico"
        title="Notificaciones SAE"
        subtitle="La fecha de depósito en el casillero es la que inicia el plazo procesal."
        actions={
          <>
            <a href={PORTAL_URL} target="_blank" rel="noreferrer noopener" className="btn btn-ghost">
              <ExternalLink className="h-4 w-4" /> Portal SAE
            </a>
            <button type="button" onClick={sincronizarAhora} disabled={sincronizar.isPending} className="btn btn-primary" title="Controlar el casillero ahora">
              {sincronizar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {sincronizar.isPending ? 'Controlando…' : 'Controlar ahora'}
            </button>
          </>
        }
      />

      <EstadoRastreador corridas={corridas} />

      {ultimoResultado && ultimoResultado.errores.length > 0 && (
        <div className="mb-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
          {ultimoResultado.errores.map((e, i) => <p key={i}>{e.error}</p>)}
        </div>
      )}

      {prefs && !prefs.sae_notif_enabled && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <BellOff className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            El control automático está desactivado para tu usuario. Activalo en{' '}
            <Link to="/configuracion" className="font-semibold underline">Configuración → Notificaciones SAE</Link>.
          </p>
        </div>
      )}

      <PlazosSugeridos />

      {/* Barra de herramientas */}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por expediente, carátula, tipo u oficina"
            className="field h-10 w-full pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="segmented" role="group" aria-label="Qué mostrar">
            <button type="button" onClick={() => setFiltro('unread')} aria-pressed={filtro === 'unread'} className="px-3 text-xs font-semibold">Sin leer</button>
            <button type="button" onClick={() => setFiltro('all')} aria-pressed={filtro === 'all'} className="px-3 text-xs font-semibold">Todas</button>
          </div>
          <button
            type="button"
            onClick={() => marcarTodo.mutate(undefined, { onSuccess: () => toast.success('Todas marcadas como leídas'), onError: (e) => toast.error(e.message) })}
            disabled={marcarTodo.isPending || !notifs.some((n) => !n.leida)}
            className="btn btn-ghost btn-sm"
          >
            {marcarTodo.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />}
            Marcar todo leído
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>
      ) : notifs.length === 0 ? (
        <EmptyState
          icon={CheckCheck}
          title={filtro === 'unread' ? 'Nada sin leer' : 'Todavía no hay notificaciones'}
          description={filtro === 'unread' ? 'Cuando entre una nueva va a aparecer acá. En "Todas" está el historial.' : 'Aparecen acá apenas el control del casillero las encuentra.'}
        />
      ) : total === 0 ? (
        <p className="rounded-xl border border-zinc-200 px-4 py-8 text-center text-sm text-zinc-500 dark:border-white/10">
          Ninguna coincide con «{busqueda}». <button type="button" onClick={() => setBusqueda('')} className="font-semibold text-[var(--brand-accent)] hover:underline">Limpiar</button>
        </p>
      ) : (
        <div className="space-y-4">
          {grupos.map((g) => (
            <section key={g.dia} className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-white/[0.02]">
              <h3 className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/80 px-4 py-2 text-xs font-semibold text-zinc-600 dark:border-white/[0.06] dark:bg-white/[0.03] dark:text-zinc-300">
                <span>{g.dia === hoy ? 'Hoy — ' : g.dia === ayer ? 'Ayer — ' : ''}<span className="tabular-nums">{dia(g.dia)}</span></span>
                <span className="font-normal text-zinc-500 dark:text-zinc-400">{g.items.length}</span>
              </h3>
              <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                {g.items.map((n) => (
                  <Notificacion key={n.id} n={n} abierta={abierta === n.id} onAlternar={() => setAbierta((a) => (a === n.id ? null : n.id))} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          El casillero se controla a las 00:15 y a las 08:30; cada control queda registrado arriba y, si falla, llega un aviso por Telegram.
          «Revisé en el SAE» deja constancia de que la verificaste en el portal; es distinto de marcarla como leída en la app.
        </span>
      </p>
    </div>
  )
}
