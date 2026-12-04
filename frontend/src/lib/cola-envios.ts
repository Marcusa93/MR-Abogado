// Cargar sin señal: si al guardar una tarea, una nota del expediente o el resultado de una consulta no hay conexión,
// lo cargado queda en el teléfono (IndexedDB) como «pendiente de enviar» y se manda solo cuando vuelve la señal
// (o al abrir la app de nuevo), en el orden en que se cargó.
// - Cada tipo tiene su ejecutor (las mismas escrituras que hace la pantalla con señal): ver registrarEjecutor.
// - Las altas llevan su id desde el teléfono: si el servidor ya la había recibido, no se duplica.
// - Si el servidor la rechaza por otra razón (permisos, datos), queda marcada con el error para revisarla o descartarla.
import type { QueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { toast } from '@/stores/toast-store'

export type TipoEnvio = 'crear-tarea' | 'crear-nota' | 'resultado-consulta'

export type Envio = {
  id: string
  userId: string
  tipo: TipoEnvio
  etiqueta: string
  payload: unknown
  creado: number
  error?: string
}

/** Lo que devuelve una carga que quedó en la cola en lugar de enviarse. */
export const ENCOLADO = { encolado: true } as const
export type Encolado = typeof ENCOLADO
export const esEncolado = (v: unknown): v is Encolado => !!v && typeof v === 'object' && (v as Encolado).encolado === true

type Ejecutor = (payload: unknown) => Promise<void>
const ejecutores = new Map<TipoEnvio, Ejecutor>()

/** Cada hook registra cómo se envía su tipo (se llama al importar el módulo del hook). */
export function registrarEjecutor(tipo: TipoEnvio, fn: Ejecutor) {
  ejecutores.set(tipo, fn)
}

// ─── Almacenamiento ──────────────────────────────────────────────────────────

const DB = 'mr-cola'
const STORE = 'envios'

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function operar<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await abrir()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, modo).objectStore(STORE))
      req.onsuccess = () => resolve(req.result as T)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

async function todos(): Promise<Envio[]> {
  try {
    const lista = await operar<Envio[]>('readonly', (s) => s.getAll())
    return lista.sort((a, b) => a.creado - b.creado)
  } catch {
    return []
  }
}

// ─── Aviso a la pantalla ─────────────────────────────────────────────────────

const oyentes = new Set<() => void>()
export function suscribirCola(fn: () => void): () => void {
  oyentes.add(fn)
  return () => { oyentes.delete(fn) }
}
const avisar = () => oyentes.forEach((f) => f())

async function usuarioActual(): Promise<string | null> {
  const { data } = await createClient().auth.getSession()
  return data.session?.user.id ?? null
}

export async function pendientes(): Promise<Envio[]> {
  const userId = await usuarioActual()
  return userId ? (await todos()).filter((e) => e.userId === userId) : []
}

export async function descartarEnvio(id: string) {
  await operar('readwrite', (s) => s.delete(id))
  avisar()
}

// ─── Envío ───────────────────────────────────────────────────────────────────

/** ¿El error es por falta de conexión (y no un rechazo del servidor)? */
export function esErrorDeRed(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const msg = String((err as { message?: string })?.message ?? err ?? '')
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed|err_internet|timeout/i.test(msg)
}

/** Duplicado: el servidor ya la tenía (se mandó, pero la respuesta no llegó). */
const esDuplicado = (err: unknown) => (err as { code?: string })?.code === '23505'

/**
 * Envía, o guarda para enviar después si no hay señal. Devuelve ENCOLADO en ese caso.
 * Las mutaciones que lo usan van con networkMode 'always' (si no, sin señal React Query ni las intenta).
 */
export async function enviarOEncolar<T>(tipo: TipoEnvio, etiqueta: string, payload: unknown, enviar: () => Promise<T>): Promise<T | Encolado> {
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      return await enviar()
    } catch (err) {
      if (!esErrorDeRed(err)) throw err
    }
  }
  const userId = await usuarioActual()
  if (!userId) throw new Error('Sin sesión: no se puede guardar para después.')
  await operar('readwrite', (s) => s.put({ id: crypto.randomUUID(), userId, tipo, etiqueta, payload, creado: Date.now() } satisfies Envio))
  avisar()
  toast.info('Sin señal: quedó pendiente', `${etiqueta}. Se envía sola cuando vuelva la conexión.`)
  return ENCOLADO
}

let procesando = false

/** Manda lo pendiente del usuario, en orden. Se corta en el primer error de red (vuelve a probar con la señal). */
export async function procesarCola(queryClient: QueryClient, { manual = false } = {}): Promise<void> {
  if (procesando || (typeof navigator !== 'undefined' && !navigator.onLine)) return
  procesando = true
  // Los ejecutores se registran al cargar sus hooks: al abrir la app puede que todavía no se hayan cargado.
  await Promise.all([import('@/hooks/use-tareas'), import('@/hooks/use-notas'), import('@/hooks/use-consultas')]).catch(() => {})
  let enviados = 0
  let rechazados = 0
  try {
    for (const e of await pendientes()) {
      if (e.error && !manual) continue
      const fn = ejecutores.get(e.tipo)
      if (!fn) continue
      try {
        await fn(e.payload)
        await operar('readwrite', (s) => s.delete(e.id))
        enviados++
      } catch (err) {
        if (esDuplicado(err)) {
          await operar('readwrite', (s) => s.delete(e.id))
          enviados++
          continue
        }
        if (esErrorDeRed(err)) break
        const msg = String((err as { message?: string })?.message ?? err).slice(0, 200)
        await operar('readwrite', (s) => s.put({ ...e, error: msg }))
        rechazados++
      }
    }
  } finally {
    procesando = false
    avisar()
  }
  if (enviados) {
    void queryClient.invalidateQueries()
    toast.success(enviados === 1 ? 'Se envió lo que estaba pendiente' : `Se enviaron ${enviados} cargas pendientes`)
  }
  if (rechazados) toast.error('Una carga pendiente no se pudo enviar', 'Revisala arriba de la pantalla.')
}

let iniciado = false

/** Al abrir la app y cada vez que vuelve la señal. */
export function iniciarColaEnvios(queryClient: QueryClient) {
  if (iniciado || typeof window === 'undefined' || typeof indexedDB === 'undefined') return
  iniciado = true
  window.addEventListener('online', () => { void procesarCola(queryClient) })
  // Un momento después de abrir, cuando la sesión ya está lista.
  setTimeout(() => { void procesarCola(queryClient) }, 3000)
}
