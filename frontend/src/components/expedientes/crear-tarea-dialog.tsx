import { useEffect, useState } from 'react'
import { useCreateTarea } from '@/hooks/use-tareas'
import { useTeamMembers } from '@/hooks/use-team-members'
import { useAuth } from '@/hooks/use-auth'
import { ExpedienteCombobox } from '@/components/shared/expediente-combobox'
import { EtiquetasInput } from '@/components/shared/etiquetas-input'
import { AsignadosSelect } from '@/components/shared/asignados-select'
import { PRIORIDAD_VALUES, PRIORIDAD_LABELS } from '@/types/enums'
import { toast } from '@/stores/toast-store'
import MentionTextarea from '@/components/shared/mention-textarea'
import { X, Loader2 } from 'lucide-react'
import { esEncolado } from '@/lib/cola-envios'

interface CrearTareaDialogProps {
  open: boolean
  onClose: () => void
  expedienteId?: string
  consultaId?: string
  saeMovementId?: string
  initialValues?: {
    titulo?: string
    descripcion?: string
    fechaVencimiento?: string
    prioridad?: 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE'
  }
}

export function CrearTareaDialog({
  open,
  onClose,
  expedienteId,
  consultaId,
  saeMovementId,
  initialValues,
}: CrearTareaDialogProps) {
  const createTarea = useCreateTarea()
  const { data: members } = useTeamMembers()
  const { profile } = useAuth()

  const [etiquetas, setEtiquetas] = useState<string[]>([])
  const [titulo, setTitulo] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [prioridad, setPrioridad] = useState('MEDIA')
  const [fechaVencimiento, setFechaVencimiento] = useState('')
  const [asignados, setAsignados] = useState<string[]>(profile?.id ? [profile.id] : [])
  const [expId, setExpId] = useState(expedienteId ?? '')
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (!open || !initialValues) return
    if (initialValues.titulo) setTitulo(initialValues.titulo)
    if (initialValues.descripcion) setDescripcion(initialValues.descripcion)
    if (initialValues.fechaVencimiento) setFechaVencimiento(initialValues.fechaVencimiento)
    if (initialValues.prioridad) setPrioridad(initialValues.prioridad)
  }, [open, initialValues])

  if (!open) return null

  const effectiveExpId = expedienteId ?? expId
  const isValid = titulo.trim().length > 0

  const handleConfirm = async () => {
    setTouched(true)
    if (!isValid) return

    try {
      const r = await createTarea.mutateAsync({
        expediente_id: effectiveExpId || null,
        titulo: titulo.trim(),
        descripcion: descripcion.trim() || null,
        prioridad: prioridad as 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE',
        estado: 'PENDIENTE',
        fecha_vencimiento: fechaVencimiento || null,
        asignado_a: asignados[0] ?? '',
        created_by: profile?.id ?? '',
        ...({ etiquetas, asignados, ...(consultaId ? { consulta_id: consultaId } : {}), ...(saeMovementId ? { sae_movement_id: saeMovementId } : {}) } as any),
      })
      if (!esEncolado(r)) toast.success('Tarea creada')
      resetAndClose()
    } catch (err) {
      toast.error('Error al guardar', err instanceof Error ? err.message : 'Error desconocido')
    }
  }

  const resetAndClose = () => {
    setEtiquetas([])
    setTitulo('')
    setDescripcion('')
    setPrioridad('MEDIA')
    setFechaVencimiento('')
    setAsignados(profile?.id ? [profile.id] : [])
    setExpId(expedienteId ?? '')
    setTouched(false)
    createTarea.reset()
    onClose()
  }

  const inputClass =
    'h-9 w-full rounded-lg border border-white/10 bg-white/5 px-3 text-sm text-zinc-900 dark:text-zinc-100 focus:border-cyan-500/40 focus:outline-none focus:ring-2 focus:ring-cyan-500/15'
  const labelClass = 'mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-300'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={resetAndClose} />

      <div className="relative w-full max-w-lg rounded-xl border border-white/10 bg-white dark:bg-[var(--card)] shadow-xl mx-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/5 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
              Nueva tarea
            </h2>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
              Crea una tarea y asignala a un miembro del equipo.
            </p>
          </div>
          <button
            onClick={resetAndClose}
            className="rounded-lg p-1 text-zinc-600 dark:text-zinc-300 hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4">
          {/* Expediente (opcional si no viene como prop) */}
          {!expedienteId && (
            <div>
              <label className={labelClass}>
                Expediente <span className="text-zinc-400 font-normal">(opcional)</span>
              </label>
              <ExpedienteCombobox
                value={expId}
                onChange={setExpId}
              />
            </div>
          )}

          {/* Titulo */}
          <div>
            <label className={labelClass}>Título *</label>
            <input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              className={`${inputClass} ${touched && !titulo.trim() ? 'border-rose-500/50' : ''}`}
            />
            {touched && !titulo.trim() && (
              <p className="mt-1 text-xs text-rose-400">El titulo es obligatorio</p>
            )}
          </div>

          {/* Descripción */}
          <div>
            <label className={labelClass}>Descripción</label>
            <MentionTextarea
              value={descripcion}
              onChange={setDescripcion}
              placeholder="Detalles adicionales... usá @ para mencionar"
              rows={3}
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-500 focus:border-cyan-500/40 focus:outline-none focus:ring-2 focus:ring-cyan-500/15 resize-none"
            />
          </div>

          {/* Prioridad + Fecha */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Prioridad</label>
              <select
                value={prioridad}
                onChange={(e) => setPrioridad(e.target.value)}
                className={inputClass}
              >
                {PRIORIDAD_VALUES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORIDAD_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>
                Fecha de vencimiento{' '}
                <span className="text-zinc-700 dark:text-zinc-300 font-normal">(F = hoy)</span>
              </label>
              <input
                type="date"
                value={fechaVencimiento}
                min={new Date().toISOString().split('T')[0]}
                onChange={(e) => setFechaVencimiento(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'f' || e.key === 'F') {
                    e.preventDefault()
                    setFechaVencimiento(new Date().toISOString().split('T')[0])
                  }
                }}
                className={inputClass}
              />
            </div>
          </div>

          {/* Asignados */}
          <div>
            <label className={labelClass}>Asignados</label>
            <AsignadosSelect
              value={asignados}
              onChange={setAsignados}
              members={(members ?? []).map(m => ({ id: m.id, nombre: m.nombre ?? null, apellido: m.apellido ?? null }))}
            />
          </div>

          {/* Etiquetas */}
          <div>
            <label className={labelClass}>
              Etiquetas <span className="text-zinc-400 font-normal">(Enter o coma para agregar)</span>
            </label>
            <EtiquetasInput
              value={etiquetas}
              onChange={setEtiquetas}
              className="border-white/10 bg-white/5"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-white/5 px-5 py-3">
          <button
            onClick={resetAndClose}
            className="rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-white/5"
          >
            Cancelar
          </button>
          <button
            onClick={handleConfirm}
            disabled={createTarea.isPending}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-cyan px-4 py-2 text-sm font-medium text-zinc-950 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {createTarea.isPending && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            )}
            Crear tarea
          </button>
        </div>
      </div>
    </div>
  )
}
