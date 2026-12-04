import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  Search, X, FolderOpen, Calculator, CalendarDays,
  ClipboardList, CheckSquare, Plus, Users,
  ArrowRight, History, MessageSquare,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useUIStore } from '@/stores/ui-store'
import { useAuthStore } from '@/stores/auth-store'
import { cn } from '@/lib/utils'
import { leerRecientes, type Reciente } from '@/lib/recientes'

// ---------------------------------------------------------------------------
// Quick actions
// ---------------------------------------------------------------------------

interface QuickAction {
  id: string
  label: string
  descripcion?: string
  icon: typeof Search
  href?: string
  roles?: string[]
}

const ACCIONES_RAPIDAS: QuickAction[] = [
  { id: 'nuevo-exp',     label: 'Nuevo expediente',         icon: Plus,        href: '/expedientes/nuevo' },
  { id: 'nueva-cons',    label: 'Nueva consulta',           icon: ClipboardList, href: '/consultas' },
  { id: 'agenda',        label: 'Agenda',                   icon: CalendarDays, href: '/agenda' },
  { id: 'tareas',        label: 'Tareas',                   icon: CheckSquare, href: '/tareas' },
  { id: 'clientes',      label: 'Clientes',                 icon: Users,       href: '/clientes' },
  { id: 'calculadora',   label: 'Calculadora de plazos',    icon: Calculator,  href: '/calculadora-plazos' },
  { id: 'expedientes',   label: 'Expedientes',              icon: FolderOpen,  href: '/expedientes' },
]

// ---------------------------------------------------------------------------
// Tipos para resultados de búsqueda
// ---------------------------------------------------------------------------

interface ExpedienteResult {
  id: string
  caratula: string | null
  numero: string | null
  estado_interno: string | null
  clientes: { nombre: string; apellido: string } | null
}

interface ClienteResult {
  id: string
  nombre: string | null
  apellido: string | null
}

type Item =
  | { kind: 'reciente'; data: Reciente }
  | { kind: 'accion'; data: QuickAction }
  | { kind: 'expediente'; data: ExpedienteResult }
  | { kind: 'cliente'; data: ClienteResult }

// ---------------------------------------------------------------------------
// Hooks de búsqueda
// ---------------------------------------------------------------------------

function useExpedientesSearch(query: string) {
  return useQuery({
    queryKey: ['cmd-palette-expedientes', query],
    queryFn: async (): Promise<ExpedienteResult[]> => {
      if (query.length < 2) return []
      const supabase = createClient()
      const { data } = await supabase
        .from('expedientes')
        .select('id, caratula, numero, estado_interno, clientes(nombre, apellido)')
        .or(`caratula.ilike.%${query}%,numero.ilike.%${query}%`)
        .is('deleted_at', null)
        .limit(6)
      return (data ?? []) as ExpedienteResult[]
    },
    enabled: query.length >= 2,
    staleTime: 30_000,
  })
}

function useClientesSearch(query: string) {
  return useQuery({
    queryKey: ['cmd-palette-clientes', query],
    queryFn: async (): Promise<ClienteResult[]> => {
      if (query.length < 2) return []
      const supabase = createClient()
      const { data } = await supabase
        .from('clientes')
        .select('id, nombre, apellido')
        .or(`apellido.ilike.%${query}%,nombre.ilike.%${query}%`)
        .is('deleted_at', null)
        .order('apellido')
        .limit(5)
      return (data ?? []) as ClienteResult[]
    },
    enabled: query.length >= 2,
    staleTime: 30_000,
  })
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CommandPalette() {
  const open = useUIStore(s => s.commandPaletteOpen)
  const closeCommandPalette = useUIStore(s => s.closeCommandPalette)
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const userId = useAuthStore(s => s.user?.id)
  // Se leen al abrir: lo último que se abrió en este dispositivo.
  const [recientes, setRecientes] = useState<Reciente[]>([])

  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  // Debounce
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 200)
    return () => clearTimeout(t)
  }, [query])

  // Focus input when opened
  useEffect(() => {
    if (open) {
      setQuery('')
      setDebouncedQuery('')
      setSelectedIndex(0)
      setRecientes(leerRecientes(userId))
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [open, userId])

  const { data: expedientes = [] } = useExpedientesSearch(debouncedQuery)
  const { data: clientes = [] } = useClientesSearch(debouncedQuery)

  const esSecretaria = profile?.rol === 'SECRETARIA'

  // Construir lista de items
  const items: Item[] = query.length < 2
    ? [
        ...recientes.map(r => ({ kind: 'reciente' as const, data: r })),
        ...ACCIONES_RAPIDAS
          .filter(a => !a.roles || a.roles.includes(profile?.rol ?? ''))
          .map(a => ({ kind: 'accion' as const, data: a })),
      ]
    : [
        ...ACCIONES_RAPIDAS
          .filter(a => a.label.toLowerCase().includes(query.toLowerCase()))
          .map(a => ({ kind: 'accion' as const, data: a })),
        ...expedientes.map(e => ({ kind: 'expediente' as const, data: e })),
        ...clientes.map(c => ({ kind: 'cliente' as const, data: c })),
      ]

  const clampedIndex = Math.min(selectedIndex, Math.max(0, items.length - 1))

  const selectItem = useCallback((item: Item) => {
    if (item.kind === 'reciente') {
      navigate(`/${item.data.tipo === 'expediente' ? 'expedientes' : item.data.tipo === 'cliente' ? 'clientes' : 'consultas'}/${item.data.id}`)
    } else if (item.kind === 'accion' && item.data.href) {
      navigate(item.data.href)
    } else if (item.kind === 'expediente') {
      navigate(`/expedientes/${item.data.id}`)
    } else if (item.kind === 'cliente') {
      navigate(`/clientes/${item.data.id}`)
    }
    closeCommandPalette()
  }, [navigate, closeCommandPalette])

  // Keyboard navigation
  useEffect(() => {
    if (!open) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        closeCommandPalette()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex(i => Math.min(i + 1, items.length - 1))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex(i => Math.max(i - 1, 0))
        return
      }
      if (e.key === 'Enter' && items.length > 0) {
        e.preventDefault()
        const item = items[clampedIndex]
        if (item) selectItem(item)
        return
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, items, clampedIndex, selectItem, closeCommandPalette])

  if (!open) return null

  const listaRecientes = items.filter(i => i.kind === 'reciente').map(i => i.data as Reciente)
  const showAcciones = items.some(i => i.kind === 'accion')
  const showExpedientes = items.some(i => i.kind === 'expediente')
  const showClientes = items.some(i => i.kind === 'cliente')
  const accionOffset = listaRecientes.length
  const expOffset = accionOffset + items.filter(i => i.kind === 'accion').length
  const clienteOffset = expOffset + items.filter(i => i.kind === 'expediente').length

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[15vh] px-4">
      <div
        className="fixed inset-0 bg-black/50 dark:bg-black/70 backdrop-blur-sm"
        onClick={closeCommandPalette}
      />

      <div className="relative z-10 w-full max-w-xl rounded-3xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[var(--popover)] shadow-2xl overflow-hidden animate-scale-in">

        {/* Search input */}
        <div className="flex items-center gap-3 border-b border-zinc-100 px-5 py-4 dark:border-white/10">
          <Search className="h-4 w-4 text-zinc-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => { setQuery(e.target.value); setSelectedIndex(0) }}
            placeholder="Buscar expediente o ir a..."
            className="flex-1 bg-transparent text-[15px] font-medium text-zinc-900 placeholder-zinc-400 focus:outline-none dark:text-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => { setQuery(''); setDebouncedQuery('') }}
              className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <kbd className="hidden sm:flex items-center gap-0.5 rounded border border-zinc-200 dark:border-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            Esc
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[360px] overflow-y-auto py-2">

          {/* Recientes: lo último que se abrió en este dispositivo */}
          {listaRecientes.length > 0 && (
            <div>
              <p className="eyebrow px-4 py-1.5">Abiertos hace poco</p>
              {listaRecientes.map((r, idx) => {
                const isSelected = idx === clampedIndex
                const Icon = r.tipo === 'expediente' ? FolderOpen : r.tipo === 'cliente' ? Users : MessageSquare
                return (
                  <button
                    key={`${r.tipo}-${r.id}`}
                    type="button"
                    onClick={() => selectItem({ kind: 'reciente', data: r })}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={cn(
                      'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors',
                      isSelected ? 'bg-cyan-500/10' : 'hover:bg-zinc-50 dark:hover:bg-white/5'
                    )}
                  >
                    <div className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                      isSelected ? 'bg-cyan-500/20' : 'bg-zinc-100 dark:bg-white/10'
                    )}>
                      <Icon className={cn('h-3.5 w-3.5', isSelected ? 'text-cyan-700 dark:text-cyan-300' : 'text-zinc-500 dark:text-zinc-400')} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate text-sm font-medium', isSelected ? 'text-zinc-900 dark:text-white' : 'text-zinc-700 dark:text-zinc-300')}>{r.titulo}</p>
                      {r.detalle && <p className="truncate text-xs tabular-nums text-zinc-400 dark:text-zinc-500">{r.detalle}</p>}
                    </div>
                    {isSelected ? <ArrowRight className="ml-auto h-3.5 w-3.5 shrink-0 text-cyan-400" /> : <History className="ml-auto h-3.5 w-3.5 shrink-0 text-zinc-300 dark:text-zinc-600" />}
                  </button>
                )
              })}
            </div>
          )}

          {/* Acciones rápidas */}
          {showAcciones && (
            <div>
              {query.length < 2 && (
                <p className="eyebrow px-4 py-1.5">
                  Acciones rápidas
                </p>
              )}
              {items
                .filter(i => i.kind === 'accion')
                .map((item, idx) => {
                  const accion = (item as { kind: 'accion'; data: QuickAction }).data
                  const isSelected = (accionOffset + idx) === clampedIndex
                  const Icon = accion.icon
                  return (
                    <button
                      key={accion.id}
                      type="button"
                      onClick={() => selectItem(item)}
                      onMouseEnter={() => setSelectedIndex(accionOffset + idx)}
                      className={cn(
                        'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors',
                        isSelected ? 'bg-cyan-500/10' : 'hover:bg-zinc-50 dark:hover:bg-white/5'
                      )}
                    >
                      <div className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        isSelected ? 'bg-cyan-500/20' : 'bg-zinc-100 dark:bg-white/10'
                      )}>
                        <Icon className={cn('h-3.5 w-3.5', isSelected ? 'text-cyan-700 dark:text-cyan-300' : 'text-zinc-500 dark:text-zinc-400')} />
                      </div>
                      <span className={cn('text-sm font-medium', isSelected ? 'text-zinc-900 dark:text-white' : 'text-zinc-700 dark:text-zinc-300')}>
                        {accion.label}
                      </span>
                      {isSelected && <ArrowRight className="ml-auto h-3.5 w-3.5 text-cyan-400" />}
                    </button>
                  )
                })}
            </div>
          )}

          {/* Expedientes */}
          {showExpedientes && (
            <div>
              <p className="eyebrow px-4 py-1.5">
                Expedientes
              </p>
              {items
                .filter(i => i.kind === 'expediente')
                .map((item, idx) => {
                  const exp = (item as { kind: 'expediente'; data: ExpedienteResult }).data
                  const isSelected = (expOffset + idx) === clampedIndex
                  return (
                    <button
                      key={exp.id}
                      type="button"
                      onClick={() => selectItem(item)}
                      onMouseEnter={() => setSelectedIndex(expOffset + idx)}
                      className={cn(
                        'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors',
                        isSelected ? 'bg-cyan-500/10' : 'hover:bg-zinc-50 dark:hover:bg-white/5'
                      )}
                    >
                      <div className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        isSelected ? 'bg-cyan-500/20' : 'bg-zinc-100 dark:bg-white/10'
                      )}>
                        <FolderOpen className={cn('h-3.5 w-3.5', isSelected ? 'text-cyan-700 dark:text-cyan-300' : 'text-zinc-500 dark:text-zinc-400')} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={cn('text-sm font-medium truncate', isSelected ? 'text-zinc-900 dark:text-white' : 'text-zinc-700 dark:text-zinc-300')}>
                          {exp.caratula || exp.numero || 'Sin carátula'}
                        </p>
                        <p className="text-xs text-zinc-400 dark:text-zinc-500 truncate">
                          {exp.numero && <span className="mr-2 tabular-nums">{exp.numero}</span>}
                          {exp.clientes && `${exp.clientes.nombre} ${exp.clientes.apellido}`}
                          {exp.estado_interno && (
                            <span className="ml-2 opacity-70">· {exp.estado_interno.replace(/_/g, ' ')}</span>
                          )}
                        </p>
                      </div>
                      {isSelected && <ArrowRight className="ml-auto h-3.5 w-3.5 text-cyan-400 shrink-0" />}
                    </button>
                  )
                })}
            </div>
          )}

          {/* Clientes */}
          {showClientes && (
            <div>
              <p className="eyebrow px-4 py-1.5">
                Clientes
              </p>
              {items
                .filter(i => i.kind === 'cliente')
                .map((item, idx) => {
                  const cli = (item as { kind: 'cliente'; data: ClienteResult }).data
                  const isSelected = (clienteOffset + idx) === clampedIndex
                  const label = cli.apellido
                    ? `${cli.apellido}, ${cli.nombre ?? ''}`.trim()
                    : (cli.nombre ?? 'Cliente')
                  return (
                    <button
                      key={cli.id}
                      type="button"
                      onClick={() => selectItem(item)}
                      onMouseEnter={() => setSelectedIndex(clienteOffset + idx)}
                      className={cn(
                        'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors',
                        isSelected ? 'bg-cyan-500/10' : 'hover:bg-zinc-50 dark:hover:bg-white/5'
                      )}
                    >
                      <div className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        isSelected ? 'bg-cyan-500/20' : 'bg-zinc-100 dark:bg-white/10'
                      )}>
                        <Users className={cn('h-3.5 w-3.5', isSelected ? 'text-cyan-700 dark:text-cyan-300' : 'text-zinc-500 dark:text-zinc-400')} />
                      </div>
                      <span className={cn('text-sm font-medium', isSelected ? 'text-zinc-900 dark:text-white' : 'text-zinc-700 dark:text-zinc-300')}>
                        {label}
                      </span>
                      {isSelected && <ArrowRight className="ml-auto h-3.5 w-3.5 text-cyan-400 shrink-0" />}
                    </button>
                  )
                })}
            </div>
          )}

          {/* Empty state */}
          {items.length === 0 && debouncedQuery.length >= 2 && (
            <div className="px-4 py-8 text-center">
              <FolderOpen className="h-8 w-8 text-zinc-300 dark:text-zinc-600 mx-auto mb-2" />
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Sin resultados para <span className="font-medium">"{query}"</span>
              </p>
            </div>
          )}
        </div>

        {/* Footer hint */}
        <div className="flex items-center gap-4 border-t border-zinc-100 dark:border-white/10 px-4 py-2">
          <div className="flex items-center gap-1 text-[10px] text-zinc-400 dark:text-zinc-500">
            <kbd className="rounded border border-zinc-200 dark:border-white/10 px-1">↑↓</kbd>
            <span>navegar</span>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-zinc-400 dark:text-zinc-500">
            <kbd className="rounded border border-zinc-200 dark:border-white/10 px-1">↵</kbd>
            <span>abrir</span>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-zinc-400 dark:text-zinc-500">
            <kbd className="rounded border border-zinc-200 dark:border-white/10 px-1">Esc</kbd>
            <span>cerrar</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
