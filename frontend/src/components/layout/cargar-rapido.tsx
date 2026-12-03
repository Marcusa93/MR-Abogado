// Botón «+» del encabezado en el celular: cargar algo nuevo sin entrar antes a cada sección. Cada opción va a su
// pantalla con `?nueva=…`, que abre el formulario (useAbrirPorUrl); expediente y cliente tienen su página propia.
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Briefcase, CalendarPlus, CheckSquare, MessageSquarePlus, Plus, Scale, UserPlus, X } from 'lucide-react'
import { useAuthStore } from '@/stores/auth-store'

type Opcion = { label: string; to: string; icon: typeof Plus; soloAbogados?: boolean }

const OPCIONES: Opcion[] = [
  { label: 'Consulta', to: '/consultas?nueva=1', icon: MessageSquarePlus },
  { label: 'Tarea', to: '/tareas?nueva=1', icon: CheckSquare },
  { label: 'Reunión', to: '/agenda?nueva=reunion', icon: CalendarPlus, soloAbogados: true },
  { label: 'Audiencia', to: '/agenda?nueva=audiencia', icon: Scale, soloAbogados: true },
  { label: 'Expediente', to: '/expedientes/nuevo', icon: Briefcase },
  { label: 'Cliente', to: '/clientes/nuevo', icon: UserPlus },
]

export function CargarRapido() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const rol = useAuthStore((s) => s.profile?.rol)
  const opciones = OPCIONES.filter((o) => !(o.soloAbogados && rol === 'SECRETARIA'))

  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Cargar algo nuevo"
        className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--brand-accent)] hover:bg-zinc-100 dark:hover:bg-white/5 lg:hidden"
      >
        <Plus className="h-6 w-6" strokeWidth={2.4} />
      </button>

      {open && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Cargar algo nuevo">
          <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={() => setOpen(false)} />
          <div
            className="absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] px-4 pb-4 shadow-2xl animate-slide-up"
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20" aria-hidden />
            <div className="flex items-center justify-between pb-3 pt-2">
              <p className="text-sm font-bold text-white">Cargar</p>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="rounded-lg p-2 text-zinc-300 hover:bg-white/5">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {opciones.map(({ label, to, icon: Icon }) => (
                <button
                  key={to}
                  type="button"
                  onClick={() => { setOpen(false); navigate(to) }}
                  className="flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-1.5 py-3 text-[11.5px] font-semibold text-zinc-300 active:bg-white/[0.08]"
                >
                  <Icon className="h-6 w-6 text-[var(--brand-accent)]" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
