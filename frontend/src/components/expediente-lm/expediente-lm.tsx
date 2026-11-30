// Expediente LM: el expediente como conversación con el proceso, con sus fuentes al costado
// y el estado operativo siempre a la vista. Diseño: docs/expediente-lm-entrega-1.md.
//
// Escritorio ancho: Fuentes | Conversación | Operativo.
// Laptop: [Fuentes u Operativo] | Conversación.
// Celular: tres pestañas, se abre en la conversación.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ArrowLeft, Download, FileCog, LayoutList, MessageSquare, MoreHorizontal, PanelLeft, Pencil, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useVistaInmersiva } from '@/stores/vista-inmersiva-store'
import { useAutoSaeSync, useSaeMovements } from '@/hooks/use-sae'
import { useRegistrarAcceso } from '@/hooks/use-audit-log'
import { useFicha } from '@/hooks/use-ficha'
import { useFocoFuentes, useFuentesLm, type FuenteCitada } from '@/hooks/use-expediente-lm'
import { contarIncluidas, focoParaEnviar } from '@/lib/expediente-lm/foco'
import { estadoVital, preguntasSugeridas } from '@/lib/expediente-lm/estado-vital'
import { EditarExpedienteDialog } from '@/components/expedientes/editar-expediente-dialog'
import { CambiarEstadoDialog } from '@/components/expedientes/cambiar-estado-dialog'
import { DescargarExpedienteDialog } from '@/components/expedientes/descargar-expediente-dialog'
import { toast } from '@/stores/toast-store'
import type { ExpedienteDetail } from '@/hooks/use-expedientes'
import { LmFuentes } from './lm-fuentes'
import { LmConversacion, type Apertura } from './lm-conversacion'
import { LmOperativo } from './lm-operativo'

type TabMovil = 'chat' | 'fuentes' | 'operativo'

interface Props {
  expediente: ExpedienteDetail
  onVistaClasica: () => void
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

export function ExpedienteLm({ expediente, onVistaClasica }: Props) {
  const e = expediente as Any
  const id: string = e.id
  const location = useLocation()
  const setInmersiva = useVistaInmersiva((s) => s.setActiva)
  useEffect(() => { setInmersiva(true); return () => setInmersiva(false) }, [setInmersiva])

  useRegistrarAcceso('expedientes', id)
  useAutoSaeSync(id, e.numero_sae, e.ultima_sincronizacion_sae, (n) =>
    toast.info(`${n} ${n === 1 ? 'actuación nueva' : 'actuaciones nuevas'} desde el SAE`))

  const { data: movimientos = [] } = useSaeMovements(id)
  const { data: fuentes } = useFuentesLm(id)
  const { data: ficha } = useFicha(id)

  const [tabMovil, setTabMovil] = useState<TabMovil>('chat')
  const [panel, setPanel] = useState<'fuentes' | 'operativo'>('fuentes')
  const [lectorAbierto, setLectorAbierto] = useState(false)
  const [activa, setActiva] = useState<{ ref: string | null; fuente: FuenteCitada } | null>(null)
  const [foco, setFoco, usarTodas] = useFocoFuentes(id)
  const [menu, setMenu] = useState(false)
  const [dialogo, setDialogo] = useState<'editar' | 'estado' | 'descargar' | null>(null)

  // Enlace a una actuación (?mid=): se abre resaltada.
  const mid = new URLSearchParams(location.search).get('mid')
  useEffect(() => { if (mid) irAFuente(null, { tipo: 'actuacion', id: mid }) }, [mid]) // eslint-disable-line react-hooks/exhaustive-deps
  // Desde la bandeja de notificaciones (?nid=): se abre esa notificación en el lector.
  const nid = new URLSearchParams(location.search).get('nid')
  useEffect(() => { if (nid) irAFuente(null, { tipo: 'notificacion', id: nid }) }, [nid]) // eslint-disable-line react-hooks/exhaustive-deps

  const tareas = (e.tareas ?? []) as Any[]
  const audiencias = (e.audiencias ?? []) as Any[]

  const vital = useMemo(() => estadoVital({
    estadoInterno: e.estado_interno, fechaCierre: e.fecha_cierre, tieneSae: !!e.numero_sae,
    ultimaSync: e.ultima_sincronizacion_sae, ultimaActuacion: movimientos[0]?.fecha ?? null,
    tareas, audiencias,
  }), [e.estado_interno, e.fecha_cierre, e.numero_sae, e.ultima_sincronizacion_sae, movimientos, tareas, audiencias])

  const notifs = fuentes?.notificaciones ?? []

  // Todas las fuentes que se pueden tildar (lo mismo que lista la columna Fuentes).
  const universo = useMemo(() => [
    ...movimientos.map((m) => m.id),
    ...(fuentes?.notificaciones ?? []).map((n) => n.id),
    ...(fuentes?.escritos ?? []).map((x) => x.id),
    ...(fuentes?.documentos ?? []).map((d) => d.id),
  ], [movimientos, fuentes])
  const incluidas = contarIncluidas(foco, universo)
  const sugeridas = preguntasSugeridas(vital.estado, {
    notifSinLeer: notifs.filter((n) => !n.leida).length,
    tareasAbiertas: tareas.filter((t) => t.estado === 'PENDIENTE' || t.estado === 'EN_PROGRESO').length,
    tienePrueba: (ficha?.prueba.length ?? 0) > 0,
  })

  const apertura = useMemo<Apertura>(() => {
    const m = movimientos[0]
    const n = notifs[0]
    const hoy = new Date().toISOString().slice(0, 10)
    const tarea = tareas
      .filter((t) => (t.estado === 'PENDIENTE' || t.estado === 'EN_PROGRESO') && t.fecha_vencimiento)
      .sort((a, b) => String(a.fecha_vencimiento).localeCompare(String(b.fecha_vencimiento)))[0]
    const aud = audiencias
      .filter((a) => (a.estado === 'PENDIENTE' || a.estado === 'CONFIRMADA') && a.fecha >= hoy)
      .sort((a, b) => a.fecha.localeCompare(b.fecha))[0]
    let proximo: Apertura['proximo'] = null
    if (aud && (!tarea || aud.fecha <= tarea.fecha_vencimiento)) proximo = { texto: `Audiencia${aud.notas ? `: ${aud.notas}` : ''}`, fecha: aud.fecha }
    else if (tarea) proximo = { texto: tarea.titulo, fecha: tarea.fecha_vencimiento }
    else if (ficha?.proximo_paso) proximo = { texto: ficha.proximo_paso, fecha: null }
    return {
      ultimaActuacion: m ? { id: m.id, fecha: m.fecha, titulo: m.titulo, resumen: m.ai_summary ?? null } : null,
      ultimaNotificacion: n ? { id: n.id, fecha: n.fecha_emision?.slice(0, 10) ?? null, titulo: n.titulo ?? n.tipo ?? 'Notificación', leida: n.leida } : null,
      proximo,
    }
  }, [movimientos, notifs, tareas, audiencias, ficha?.proximo_paso])

  function irAFuente(ref: string | null, fuente: FuenteCitada) {
    // Objeto nuevo en cada toque: tocar dos veces la misma cita la vuelve a abrir.
    setActiva({ ref, fuente: { ...fuente } })
    const operativa = fuente.tipo === 'ficha' || fuente.tipo === 'tarea' || fuente.tipo === 'audiencia'
    setPanel(operativa ? 'operativo' : 'fuentes')
    if (window.matchMedia('(max-width: 1023px)').matches) setTabMovil(operativa ? 'operativo' : 'fuentes')
  }

  // Cerrar el menú al tocar afuera.
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const f = (ev: MouseEvent) => { if (!menuRef.current?.contains(ev.target as Node)) setMenu(false) }
    document.addEventListener('mousedown', f)
    return () => document.removeEventListener('mousedown', f)
  }, [menu])

  const cliente = [e.clientes?.nombre, e.clientes?.apellido].filter(Boolean).join(' ')
  const TONO = { concluido: 'bg-zinc-400', pausado: 'bg-zinc-400', con_pendientes: 'bg-amber-500', sin_movimiento: 'bg-sky-400', en_tramite: 'bg-emerald-500' } as const

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Cabecera mínima */}
      <header className="flex items-center gap-2 border-b border-zinc-200/70 px-3 py-2.5 dark:border-white/5 sm:px-4">
        <button type="button" onClick={onVistaClasica} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/5 dark:hover:text-white" aria-label="Volver al expediente (vista SAE)" title="Volver al expediente (vista SAE)">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="line-clamp-1 text-[0.95rem] font-bold leading-tight text-zinc-900 dark:text-zinc-50 sm:text-base" title={e.caratula ?? e.numero}>
            {e.caratula ?? e.numero}
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[0.7rem] text-zinc-500 dark:text-zinc-400">
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', TONO[vital.estado])} />
            <span className="font-semibold text-zinc-600 dark:text-zinc-300">{vital.etiqueta}</span>
            <span className="tabular-nums">· {e.numero}{e.numero_sae ? ` · SAE ${e.numero_sae}` : ''}</span>
            {cliente && <span className="hidden sm:inline">· {cliente}</span>}
            {e.organismo?.nombre && <span className="hidden truncate md:inline">· {e.organismo.nombre}</span>}
          </p>
        </div>

        {/* Laptop: alternar la columna izquierda */}
        <div className="hidden rounded-lg bg-zinc-100 p-0.5 lg:flex xl:hidden dark:bg-white/5">
          {(['fuentes', 'operativo'] as const).map((p) => (
            <button key={p} type="button" onClick={() => setPanel(p)}
              className={cn('rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors', panel === p ? 'bg-white text-zinc-900 shadow-sm dark:bg-white/10 dark:text-white' : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400')}>
              {p}
            </button>
          ))}
        </div>

        <button type="button" onClick={onVistaClasica}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/5 dark:hover:text-white"
          title="Ver el expediente con las pestañas del SAE">
          <LayoutList className="h-3.5 w-3.5" /><span className="hidden sm:inline">Vista SAE</span>
        </button>

        <div ref={menuRef} className="relative">
          <button type="button" onClick={() => setMenu((v) => !v)} className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/5 dark:hover:text-white" aria-label="Más opciones" aria-expanded={menu}>
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {menu && (
            <div className="absolute right-0 top-9 z-30 w-56 overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-[var(--card)]">
              <ItemMenu icono={Pencil} onClick={() => { setDialogo('editar'); setMenu(false) }}>Editar datos</ItemMenu>
              <ItemMenu icono={RefreshCw} onClick={() => { setDialogo('estado'); setMenu(false) }}>Cambiar estado</ItemMenu>
              <ItemMenu icono={Download} onClick={() => { setDialogo('descargar'); setMenu(false) }}>Descargar expediente</ItemMenu>
              <div className="my-1 border-t border-zinc-100 dark:border-white/5" />
              <ItemMenu icono={LayoutList} onClick={() => { setMenu(false); onVistaClasica() }}>Vista SAE (clásica)</ItemMenu>
            </div>
          )}
        </div>
      </header>

      {/* Celular: pestañas */}
      <nav className="grid grid-cols-3 border-b border-zinc-200/70 lg:hidden dark:border-white/5">
        {([['chat', 'Conversación', MessageSquare], ['fuentes', 'Fuentes', PanelLeft], ['operativo', 'Operativo', FileCog]] as const).map(([t, label, Icono]) => (
          <button key={t} type="button" onClick={() => setTabMovil(t)}
            className={cn('relative flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-colors', tabMovil === t ? 'text-[var(--brand-navy)] dark:text-white' : 'text-zinc-500')}>
            <Icono className="h-3.5 w-3.5" /> {label}
            {tabMovil === t && <span className="absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-[var(--brand-accent)]" />}
          </button>
        ))}
      </nav>

      <div className={cn(
        'grid min-h-0 flex-1 transition-[grid-template-columns] duration-200',
        lectorAbierto && panel === 'fuentes'
          ? 'lg:grid-cols-[420px_minmax(0,1fr)] xl:grid-cols-[460px_minmax(0,1fr)_300px]'
          : 'lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)_320px]',
      )}>
        <aside className={cn(
          'min-h-0 border-zinc-200/70 dark:border-white/5 lg:col-start-1 lg:row-start-1 lg:border-r',
          tabMovil === 'fuentes' ? 'flex flex-col' : 'hidden',
          panel === 'fuentes' ? 'lg:flex lg:flex-col' : 'lg:hidden xl:flex xl:flex-col',
        )}>
          <LmFuentes
            expedienteId={id}
            tieneSae={!!e.numero_sae}
            ultimaSync={e.ultima_sincronizacion_sae ?? null}
            activa={activa?.fuente ?? null}
            foco={foco}
            onFoco={setFoco}
            universo={universo}
            onLector={setLectorAbierto}
          />
        </aside>

        <section className={cn('min-h-0 flex-col lg:col-start-2 lg:row-start-1 lg:flex', tabMovil === 'chat' ? 'flex' : 'hidden')}>
          <LmConversacion
            expedienteId={id}
            apertura={apertura}
            sugeridas={sugeridas}
            foco={focoParaEnviar(foco, universo)}
            incluidas={incluidas}
            total={universo.length}
            onUsarTodas={usarTodas}
            onVerFuentes={() => { setPanel('fuentes'); setTabMovil('fuentes') }}
            activaRef={activa?.ref ?? null}
            onCita={irAFuente}
          />
        </section>

        <aside className={cn(
          'min-h-0 border-zinc-200/70 dark:border-white/5 lg:col-start-1 lg:row-start-1 lg:border-r xl:col-start-3 xl:border-l xl:border-r-0',
          tabMovil === 'operativo' ? 'block' : 'hidden',
          panel === 'operativo' ? 'lg:block' : 'lg:hidden xl:block',
        )}>
          <LmOperativo expedienteId={id} vital={vital} tareas={tareas} audiencias={audiencias} activa={activa?.fuente ?? null} />
        </aside>
      </div>

      <EditarExpedienteDialog expediente={expediente} open={dialogo === 'editar'} onClose={() => setDialogo(null)} />
      <CambiarEstadoDialog expedienteId={id} estadoActual={e.estado_interno} open={dialogo === 'estado'} onClose={() => setDialogo(null)} />
      <DescargarExpedienteDialog open={dialogo === 'descargar'} onClose={() => setDialogo(null)} expedienteId={id} expedienteNumero={e.numero} />
    </div>
  )
}

function ItemMenu({ icono: Icono, onClick, children }: { icono: typeof Pencil; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-zinc-700 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-white/5">
      <Icono className="h-4 w-4 text-zinc-400" /> {children}
    </button>
  )
}

export function ExpedienteLmCargando() {
  const setInmersiva = useVistaInmersiva((s) => s.setActiva)
  useEffect(() => { setInmersiva(true); return () => setInmersiva(false) }, [setInmersiva])
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-zinc-200/70 px-4 py-3 dark:border-white/5">
        <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-200 dark:bg-white/10" />
        <div className="mt-2 h-3 w-1/3 animate-pulse rounded bg-zinc-100 dark:bg-white/5" />
      </div>
      <div className="mx-auto mt-8 w-full max-w-[46rem] space-y-3 px-6">
        <div className="h-28 animate-pulse rounded-2xl bg-zinc-100 dark:bg-white/5" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-zinc-100 dark:bg-white/5" />
      </div>
    </div>
  )
}
