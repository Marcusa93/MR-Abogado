// Ver sin señal: lo último que se abrió (agenda, expedientes, consultas, tareas, novedades, clientes) queda guardado en
// el celular (IndexedDB) y se muestra al abrir la app aunque no haya conexión; con señal se actualiza como siempre.
// - Solo se guardan las consultas de la lista PERSISTIR, nunca caja ni escritos.
// - Se guarda a nombre del usuario: si al abrir hay otra sesión (u otra persona), se descarta.
// - Al cerrar sesión se borra. Vence a los 3 días.
import { dehydrate, hydrate, type DehydratedState, type QueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { borrarRecientes } from '@/lib/recientes'

const DB = 'mr-cache'
const STORE = 'kv'
const CLAVE = 'consultas'
const VENCE_MS = 3 * 24 * 60 * 60 * 1000

/** Raíz de queryKey de lo que se guarda en el celular. */
const PERSISTIR = new Set([
  'agenda', 'agenda-turnos', 'turnos', 'audiencias',
  'expedientes', 'expediente', 'expedientes-detail', 'ficha', 'sae-movements',
  'consultas', 'consulta',
  'tareas',
  'clientes',
  'sae-notificaciones', 'sae-notificaciones-unread-count', 'sidebar-badges',
  'hoy-en-el-estudio',
  'team-members', 'profiles-activos', 'all-profiles',
])

type Guardado = { userId: string; guardado: number; estado: DehydratedState }

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function operar<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  const db = await abrir()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const req = fn(db.transaction(STORE, modo).objectStore(STORE))
      req.onsuccess = () => resolve(req.result as T | undefined)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

async function usuarioActual(): Promise<string | null> {
  const { data } = await createClient().auth.getSession()
  return data.session?.user.id ?? null
}

export async function borrarCacheLocal(): Promise<void> {
  try { await operar('readwrite', (s) => s.delete(CLAVE)) } catch { /* sin IndexedDB: nada que borrar */ }
}

let iniciado = false

/** Recupera lo guardado y, desde ahí, guarda los cambios (cada 2 s como mucho). */
export function iniciarCacheLocal(queryClient: QueryClient): void {
  if (iniciado || typeof indexedDB === 'undefined') return
  iniciado = true

  void (async () => {
    try {
      const [guardado, userId] = await Promise.all([operar<Guardado>('readonly', (s) => s.get(CLAVE)), usuarioActual()])
      if (!guardado) return
      if (!userId || guardado.userId !== userId || Date.now() - guardado.guardado > VENCE_MS) {
        await borrarCacheLocal()
        return
      }
      // hydrate no pisa datos más nuevos que ya hayan llegado de la red.
      hydrate(queryClient, guardado.estado)
    } catch { /* si falla, la app sigue igual que antes, sin datos guardados */ }
  })()

  let pendiente: ReturnType<typeof setTimeout> | undefined
  const guardar = async () => {
    pendiente = undefined
    try {
      const userId = await usuarioActual()
      if (!userId) return
      const estado = dehydrate(queryClient, {
        shouldDehydrateQuery: (q) => q.state.status === 'success' && PERSISTIR.has(String(q.queryKey[0])),
      })
      await operar('readwrite', (s) => s.put({ userId, guardado: Date.now(), estado } satisfies Guardado, CLAVE))
    } catch { /* lleno o sin permiso: no se guarda */ }
  }
  queryClient.getQueryCache().subscribe((e) => {
    if (e.type !== 'updated' && e.type !== 'removed') return
    if (!pendiente) pendiente = setTimeout(guardar, 2000)
  })

  createClient().auth.onAuthStateChange((evento) => {
    if (evento === 'SIGNED_OUT') {
      clearTimeout(pendiente)
      pendiente = undefined
      void borrarCacheLocal()
      borrarRecientes()
      // Sin sesión, el ícono no muestra novedades de nadie.
      ;(navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.().catch(() => {})
    }
  })
}
