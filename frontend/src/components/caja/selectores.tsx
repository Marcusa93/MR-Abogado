import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

// Selectores con búsqueda en la base para los formularios de caja.
// Buscan mientras se escribe (sin el tope de "los primeros N" de un <select>).

export interface ExpedienteOpcion {
  id: string
  label: string
  cliente_id: string | null
  cliente_label: string | null
}

export interface ClienteOpcion { id: string; label: string }

const inputCls =
  'w-full rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none'

function useDebounced(valor: string, ms = 250) {
  const [v, setV] = useState(valor)
  useEffect(() => {
    const t = setTimeout(() => setV(valor.trim()), ms)
    return () => clearTimeout(t)
  }, [valor, ms])
  return v
}

const limpiar = (q: string) => q.replace(/[,()%*]/g, ' ').trim()

function Combo<T extends { id: string; label: string }>({
  placeholder, seleccionado, opciones, buscando, query, setQuery, onElegir, onQuitar, detalle, alFinal,
}: {
  placeholder: string
  seleccionado: T | null
  opciones: T[]
  buscando: boolean
  query: string
  setQuery: (q: string) => void
  onElegir: (o: T) => void
  onQuitar: () => void
  detalle?: (o: T) => string | null
  /** Contenido extra al pie de la lista (ej.: crear el cliente si no existe). */
  alFinal?: React.ReactNode
}) {
  const [abierto, setAbierto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  if (seleccionado) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5">
        <span className="min-w-0 flex-1 truncate text-sm text-zinc-100">{seleccionado.label}</span>
        <button type="button" onClick={onQuitar} className="shrink-0 text-zinc-400 hover:text-zinc-200" title="Quitar">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    )
  }

  return (
    <div className="relative" ref={ref}>
      <input
        type="text"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setAbierto(true) }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        placeholder={placeholder}
        autoComplete="off"
        className={inputCls}
      />
      {abierto && (
        <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-white/10 bg-zinc-900 shadow-xl">
          {opciones.length === 0 && !alFinal ? (
            <p className="px-3 py-2 text-xs text-zinc-500">{buscando ? 'Buscando…' : 'Sin resultados'}</p>
          ) : opciones.map((o) => (
            <button
              key={o.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onElegir(o); setQuery(''); setAbierto(false) }}
              className="block w-full truncate px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10"
            >
              {o.label}
              {detalle?.(o) && <span className="ml-1 text-zinc-500">· {detalle(o)}</span>}
            </button>
          ))}
          {alFinal}
        </div>
      )}
    </div>
  )
}

/** Expediente por carátula o número. Si se pasa clienteId, solo los de ese cliente. */
export function SelectorExpediente({ value, onChange, clienteId, placeholder }: {
  value: ExpedienteOpcion | null
  onChange: (e: ExpedienteOpcion | null) => void
  clienteId?: string | null
  placeholder?: string
}) {
  const [query, setQuery] = useState('')
  const q = useDebounced(query)
  const supabase = createClient()
  const { data = [], isFetching } = useQuery({
    queryKey: ['selector-expediente', q, clienteId ?? null],
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    queryFn: async () => {
      let consulta = supabase.from('expedientes')
        .select('id, caratula, numero, numero_sae, cliente_id, clientes(nombre, apellido)')
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(40)
      if (clienteId) consulta = consulta.eq('cliente_id', clienteId)
      const t = limpiar(q)
      if (t) consulta = consulta.or(`caratula.ilike.%${t}%,numero.ilike.%${t}%,numero_sae.ilike.%${t}%`)
      const { data, error } = await consulta
      if (error) throw error
      return (data ?? []).map((e): ExpedienteOpcion => {
        const c = e.clientes as unknown as { nombre: string | null; apellido: string | null } | null
        return {
          id: e.id,
          label: e.caratula ? `${e.caratula}${e.numero_sae ? ` (${e.numero_sae})` : ''}` : (e.numero ?? 'Expediente'),
          cliente_id: e.cliente_id ?? null,
          cliente_label: c ? `${c.apellido ?? ''} ${c.nombre ?? ''}`.trim() : null,
        }
      })
    },
  })
  return (
    <Combo
      placeholder={placeholder ?? 'Buscar expediente por carátula o número…'}
      seleccionado={value}
      opciones={data}
      buscando={isFetching}
      query={query}
      setQuery={setQuery}
      onElegir={onChange}
      onQuitar={() => onChange(null)}
    />
  )
}

const etiquetaCliente = (c: { nombre: string | null; apellido: string | null; razon_social?: string | null }) =>
  c.razon_social?.trim() || [c.apellido?.trim(), c.nombre?.trim()].filter(Boolean).join(', ') || 'Cliente'

/** Cliente por apellido, nombre o razón social. Con permitirCrear, si no existe se puede dar de alta ahí mismo. */
export function SelectorCliente({ value, onChange, placeholder, permitirCrear }: {
  value: ClienteOpcion | null
  onChange: (c: ClienteOpcion | null) => void
  placeholder?: string
  permitirCrear?: boolean
}) {
  const [query, setQuery] = useState('')
  const [creando, setCreando] = useState(false)
  const [errorAlta, setErrorAlta] = useState<string | null>(null)
  const q = useDebounced(query)
  const supabase = createClient()
  const qc = useQueryClient()
  const { data = [], isFetching } = useQuery({
    queryKey: ['selector-cliente', q],
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    queryFn: async () => {
      // razon_social no está en los tipos generados (database.types.ts desactualizado)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let consulta = (supabase.from as any)('clientes')
        .select('id, nombre, apellido, razon_social')
        .is('deleted_at', null)
        .or('apellido.is.null,apellido.neq.Importado SAE')
        .order('apellido', { ascending: true, nullsFirst: false })
        .limit(40)
      const t = limpiar(q)
      if (t) consulta = consulta.or(`apellido.ilike.%${t}%,nombre.ilike.%${t}%,razon_social.ilike.%${t}%`)
      const { data, error } = await consulta
      if (error) throw error
      return ((data ?? []) as { id: string; nombre: string | null; apellido: string | null; razon_social: string | null }[])
        .map((c): ClienteOpcion => ({ id: c.id, label: etiquetaCliente(c) }))
    },
  })

  const crear = async (tipo: 'fisica' | 'juridica') => {
    const texto = query.trim()
    if (!texto) return
    setCreando(true)
    setErrorAlta(null)
    try {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('No autenticado')
      const partes = texto.split(/\s+/)
      const fila = tipo === 'juridica'
        ? { tipo_persona: 'juridica', razon_social: texto, created_by: auth.user.id }
        : { tipo_persona: 'fisica', nombre: partes.length > 1 ? partes.slice(0, -1).join(' ') : texto, apellido: partes.length > 1 ? partes[partes.length - 1] : null, created_by: auth.user.id }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: nuevo, error } = await (supabase.from as any)('clientes').insert(fila).select('id, nombre, apellido, razon_social').single()
      if (error) throw error
      qc.invalidateQueries({ queryKey: ['selector-cliente'] })
      qc.invalidateQueries({ queryKey: ['clientes'] })
      onChange({ id: nuevo.id, label: etiquetaCliente(nuevo) })
      setQuery('')
    } catch (e) {
      setErrorAlta(e instanceof Error ? e.message : 'No se pudo crear el cliente')
    } finally {
      setCreando(false)
    }
  }

  const sinCoincidencia = permitirCrear && !value && q.length >= 3 && !isFetching
    && !data.some((o) => o.label.toLowerCase() === q.toLowerCase())

  const botonCrear = 'rounded border border-white/10 px-1.5 py-0.5 text-zinc-200 hover:bg-white/10 disabled:opacity-50'
  return (
    <div className="space-y-1">
      <Combo
        placeholder={placeholder ?? 'Buscar cliente por apellido, nombre o razón social…'}
        seleccionado={value}
        opciones={data}
        buscando={isFetching}
        query={query}
        setQuery={setQuery}
        onElegir={onChange}
        onQuitar={() => onChange(null)}
        alFinal={sinCoincidencia ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 px-3 py-2 text-[11px] text-zinc-400">
            <span>¿No está? Crear «{query.trim()}» como</span>
            <button type="button" disabled={creando} onMouseDown={(e) => e.preventDefault()} onClick={() => crear('fisica')} className={botonCrear}>persona</button>
            <button type="button" disabled={creando} onMouseDown={(e) => e.preventDefault()} onClick={() => crear('juridica')} className={botonCrear}>empresa</button>
          </div>
        ) : undefined}
      />
      {errorAlta && <p className="text-[11px] text-rose-400">{errorAlta}</p>}
    </div>
  )
}

/** Carga la opción inicial (al editar) a partir del id guardado. */
export function useExpedienteOpcion(id: string | null | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['expediente-opcion', id],
    enabled: !!id,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ExpedienteOpcion | null> => {
      const { data } = await supabase.from('expedientes')
        .select('id, caratula, numero, numero_sae, cliente_id, clientes(nombre, apellido)')
        .eq('id', id!).maybeSingle()
      if (!data) return null
      const c = data.clientes as unknown as { nombre: string | null; apellido: string | null } | null
      return {
        id: data.id,
        label: data.caratula ? `${data.caratula}${data.numero_sae ? ` (${data.numero_sae})` : ''}` : (data.numero ?? 'Expediente'),
        cliente_id: data.cliente_id ?? null,
        cliente_label: c ? `${c.apellido ?? ''} ${c.nombre ?? ''}`.trim() : null,
      }
    },
  })
}

export function useClienteOpcion(id: string | null | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['cliente-opcion', id],
    enabled: !!id,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ClienteOpcion | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase.from as any)('clientes').select('id, nombre, apellido, razon_social').eq('id', id!).maybeSingle() as
        { data: { id: string; nombre: string | null; apellido: string | null; razon_social: string | null } | null }
      if (!data) return null
      return { id: data.id, label: etiquetaCliente(data) }
    },
  })
}
