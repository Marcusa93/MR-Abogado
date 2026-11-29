// Expediente LM: conversación con el proceso de un expediente.
// Contrato con la edge function: encabezado de supabase/functions/expediente-lm/index.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useAuthStore } from '@/stores/auth-store'
import type { Tables } from '@/types/database.types'
import { FOCO_TODAS, leerFocoGuardado, type Foco } from '@/lib/expediente-lm/foco'

export type TipoFuente = 'actuacion' | 'notificacion' | 'tarea' | 'audiencia' | 'escrito' | 'documento' | 'ficha'
export interface FuenteCitada { tipo: TipoFuente; id: string }

export type TipoAccionLm = 'crear_tarea' | 'completar_tarea' | 'agendar_audiencia' | 'anotar_ficha'
export interface AccionLm {
  tipo: TipoAccionLm
  estado: 'hecha' | 'deshecha' | 'error'
  resumen: string
  registro_id?: string
  error?: string
}

export type MensajeLm = Omit<Tables<'expediente_lm_mensajes'>, 'citas' | 'acciones'> & {
  citas: Record<string, FuenteCitada>
  acciones: AccionLm[]
  autor?: { nombre: string | null; apellido: string | null } | null
}

export const lmKeys = {
  hilo: (expedienteId: string) => ['expediente-lm', expedienteId] as const,
}

export function useHiloLm(expedienteId: string) {
  return useQuery({
    queryKey: lmKeys.hilo(expedienteId),
    queryFn: async () => {
      const { data, error } = await createClient()
        .from('expediente_lm_mensajes')
        .select('*, autor:profiles!expediente_lm_mensajes_autor_id_fkey(nombre, apellido)')
        .eq('expediente_id', expedienteId)
        .order('created_at', { ascending: true })
        .limit(300)
      if (error) throw error
      return (data ?? []) as unknown as MensajeLm[]
    },
    enabled: !!expedienteId,
  })
}

/** Lo que el motor está haciendo mientras responde. */
export interface EnCurso {
  texto: string
  pasos: { herramienta: string; ref?: string }[]
  acciones: AccionLm[]
}

const ETIQUETA_PASO: Record<string, string> = {
  leer_actuacion: 'Leyendo la actuación',
  crear_tarea: 'Creando la tarea',
  completar_tarea: 'Completando la tarea',
  agendar_audiencia: 'Agendando la audiencia',
  anotar_ficha: 'Anotando en la ficha',
}
export const etiquetaPaso = (p: { herramienta: string; ref?: string }) =>
  `${ETIQUETA_PASO[p.herramienta] ?? 'Consultando'}${p.ref ? ` ${p.ref}` : ''}`

function invalidarDatos(qc: ReturnType<typeof useQueryClient>, expedienteId: string, acciones: AccionLm[]) {
  if (!acciones.length) return
  qc.invalidateQueries({ queryKey: ['expedientes'] })
  qc.invalidateQueries({ queryKey: ['tareas'] })
  qc.invalidateQueries({ queryKey: ['audiencias'] })
  qc.invalidateQueries({ queryKey: ['ficha', expedienteId] })
}

/** Envía un mensaje y va recibiendo la respuesta a medida que se escribe. */
export function useEnviarLm(expedienteId: string) {
  const qc = useQueryClient()
  const [enCurso, setEnCurso] = useState<EnCurso | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const agregar = useCallback((m: MensajeLm) => {
    qc.setQueryData<MensajeLm[]>(lmKeys.hilo(expedienteId), (prev) =>
      prev?.some((x) => x.id === m.id) ? prev : [...(prev ?? []), m])
  }, [qc, expedienteId])

  const enviar = useCallback(async (texto: string, foco?: Foco) => {
    setError(null)
    setEnCurso({ texto: '', pasos: [], acciones: [] })
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const perfil = useAuthStore.getState().profile
    try {
      const supabase = createClient()
      const { data: sesion } = await supabase.auth.getSession()
      const token = sesion.session?.access_token
      if (!token) throw new Error('Sesión vencida. Volvé a ingresar.')

      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/expediente-lm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ accion: 'enviar', expediente_id: expedienteId, texto, foco }),
        signal: ctrl.signal,
      })
      if (!res.ok || !res.body) {
        const b = await res.json().catch(() => ({ error: `Error ${res.status}` }))
        throw new Error(b.error ?? `Error ${res.status}`)
      }

      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      let acciones: AccionLm[] = []
      let falla: string | null = null
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i: number
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const bloque = buf.slice(0, i)
          buf = buf.slice(i + 2)
          const evento = /^event: (.+)$/m.exec(bloque)?.[1]
          const crudo = /^data: (.+)$/m.exec(bloque)?.[1]
          if (!evento || !crudo) continue
          let data: Record<string, unknown>
          try { data = JSON.parse(crudo) } catch { continue }
          if (evento === 'usuario') {
            const m = data.mensaje as MensajeLm
            agregar({ ...m, autor: perfil ? { nombre: perfil.nombre, apellido: perfil.apellido } : null })
          } else if (evento === 'texto') {
            setEnCurso((p) => p && { ...p, texto: p.texto + String(data.v ?? '') })
          } else if (evento === 'paso') {
            setEnCurso((p) => p && { ...p, pasos: [...p.pasos, data as EnCurso['pasos'][number]] })
          } else if (evento === 'accion') {
            acciones = [...acciones, data.accion as AccionLm]
            setEnCurso((p) => p && { ...p, acciones })
          } else if (evento === 'fin') {
            agregar(data.mensaje as MensajeLm)
          } else if (evento === 'error') {
            falla = String(data.error ?? 'Error inesperado')
          }
        }
      }
      invalidarDatos(qc, expedienteId, acciones)
      if (falla) throw new Error(falla)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof Error ? e.message : 'Error inesperado')
      qc.invalidateQueries({ queryKey: lmKeys.hilo(expedienteId) })
    } finally {
      setEnCurso(null)
      abortRef.current = null
    }
  }, [agregar, expedienteId, qc])

  const cancelar = useCallback(() => abortRef.current?.abort(), [])

  return { enviar, cancelar, enCurso, error, limpiarError: () => setError(null) }
}

export function useDeshacerLm(expedienteId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ mensajeId, indice }: { mensajeId: string; indice: number }) => {
      const { data, error } = await createClient().functions.invoke('expediente-lm', {
        body: { accion: 'deshacer', mensaje_id: mensajeId, indice },
      })
      if (error) {
        let msg = 'No se pudo deshacer'
        try { msg = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? msg } catch { /* */ }
        throw new Error(msg)
      }
      return (data as { mensaje: MensajeLm }).mensaje
    },
    onSuccess: (m) => {
      qc.setQueryData<MensajeLm[]>(lmKeys.hilo(expedienteId), (prev) =>
        prev?.map((x) => (x.id === m.id ? { ...x, acciones: m.acciones } : x)))
      invalidarDatos(qc, expedienteId, m.acciones)
    },
  })
}

// ── Vista preferida ─────────────────────────────────────────────────────────

export type VistaExpediente = 'lm' | 'clasica'

export function useVistaExpediente() {
  const profile = useAuthStore((s) => s.profile)
  const setProfile = useAuthStore((s) => s.setProfile)
  const vista: VistaExpediente = profile?.vista_expediente === 'lm' ? 'lm' : 'clasica'
  const cambiar = useMutation({
    mutationFn: async (nueva: VistaExpediente) => {
      if (!profile) return nueva
      const { error } = await createClient().from('profiles').update({ vista_expediente: nueva }).eq('id', profile.id)
      if (error) throw error
      return nueva
    },
    onMutate: (nueva) => {
      const previo = useAuthStore.getState().profile
      if (previo) setProfile({ ...previo, vista_expediente: nueva })
      return { previo }
    },
    onError: (_e, _v, ctx) => { if (ctx?.previo) setProfile(ctx.previo) },
  })
  return { vista, cambiar: (v: VistaExpediente) => cambiar.mutate(v) }
}

// ── Fuentes que no tienen hook propio por expediente ────────────────────────

export interface NotificacionFuente {
  id: string; titulo: string | null; tipo: string | null; oficina: string | null
  fecha_emision: string | null; ia_resumen: string | null; leida: boolean
}
export interface EscritoFuente { id: string; titulo: string; tipo: string; estado: string; created_at: string; presentado_sae_at: string | null }
export interface DocumentoFuente { id: string; nombre_archivo: string; categoria: string | null; descripcion: string | null; created_at: string; storage_path: string; tipo_mime: string }

export function useFuentesLm(expedienteId: string) {
  return useQuery({
    queryKey: ['expediente-lm', expedienteId, 'fuentes'],
    queryFn: async () => {
      const db = createClient()
      const [n, e, d] = await Promise.all([
        db.from('sae_notificaciones').select('id, titulo, tipo, oficina, fecha_emision, ia_resumen, leida')
          .eq('expediente_id', expedienteId).order('fecha_emision', { ascending: false }).limit(60),
        db.from('escritos').select('id, titulo, tipo, estado, created_at, presentado_sae_at')
          .eq('expediente_id', expedienteId).order('created_at', { ascending: false }).limit(60),
        db.from('adjuntos').select('id, nombre_archivo, categoria, descripcion, created_at, storage_path, tipo_mime')
          .eq('expediente_id', expedienteId).is('deleted_at', null).order('created_at', { ascending: false }).limit(60),
      ])
      return {
        notificaciones: (n.data ?? []) as NotificacionFuente[],
        escritos: (e.data ?? []) as EscritoFuente[],
        documentos: (d.data ?? []) as DocumentoFuente[],
      }
    },
    enabled: !!expedienteId,
  })
}

// ── Lectura de PDF adjuntos ─────────────────────────────────────────────────
// Cada PDF se lee una sola vez (el texto y el resumen quedan guardados). Al abrir el expediente
// se leen solos los más recientes; el resto, cuando alguien lo pide.

export interface EstadoLecturaPdf {
  leyendo: boolean
  pendientes: number | null
  leidas: number | null
  error: string | null
}

export function useLecturaPdfs(expedienteId: string, pendientesIniciales: number, automaticas = 6) {
  const qc = useQueryClient()
  const [estado, setEstado] = useState<EstadoLecturaPdf>({ leyendo: false, pendientes: null, leidas: null, error: null })
  const corriendo = useRef(false)
  const detener = useRef(false)

  // `puntuales`: leer esas actuaciones (de a dos); sin ellas, las pendientes más recientes.
  const leer = useCallback(async (maximo: number, puntuales?: string[]) => {
    if (corriendo.current) return
    corriendo.current = true
    detener.current = false
    setEstado((e) => ({ ...e, leyendo: true, error: null }))
    let hechas = 0
    const cola = puntuales ? [...puntuales] : null
    try {
      while (hechas < maximo && !detener.current && (!cola || cola.length)) {
        const tramo = cola?.splice(0, 2)
        const { data, error } = await createClient().functions.invoke('expediente-lm', {
          body: { accion: 'leer_pdfs', expediente_id: expedienteId, limite: 2, ...(tramo ? { movement_ids: tramo } : {}) },
        })
        if (error) {
          let msg = 'No se pudieron leer los PDF'
          try { msg = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? msg } catch { /* */ }
          throw new Error(msg)
        }
        const r = data as { resultados: { estado: string }[]; pendientes: number; leidas: number }
        hechas += r.resultados.length
        setEstado((e) => ({ ...e, pendientes: r.pendientes, leidas: r.leidas }))
        qc.invalidateQueries({ queryKey: ['sae-movements', expedienteId] })
        if (!cola && (!r.resultados.length || r.pendientes === 0)) break
        // Si todo lo del tramo falló (SAE caído), no insistir.
        if (r.resultados.every((x) => x.estado === 'error')) throw new Error('El SAE no respondió. Probá más tarde.')
      }
    } catch (e) {
      setEstado((s) => ({ ...s, error: e instanceof Error ? e.message : 'Error inesperado' }))
    } finally {
      corriendo.current = false
      setEstado((s) => ({ ...s, leyendo: false }))
    }
  }, [expedienteId, qc])

  // Al abrir: los más recientes, una vez por expediente y sesión.
  useEffect(() => {
    if (!pendientesIniciales) return
    const clave = `lm-pdf-auto:${expedienteId}`
    if (sessionStorage.getItem(clave)) return
    sessionStorage.setItem(clave, '1')
    void leer(automaticas)
  }, [expedienteId, pendientesIniciales > 0]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { detener.current = true }, [])

  return {
    ...estado,
    leerTodo: () => leer(Number.POSITIVE_INFINITY),
    leerEstas: (ids: string[]) => leer(Number.POSITIVE_INFINITY, ids),
    detener: () => { detener.current = true },
  }
}

// ── Texto guardado de los PDF de una actuación ──────────────────────────────

export interface TextoPdf { file_name: string; estado: string; metodo: string | null; texto: string | null; paginas: number | null; error: string | null }

export function useTextosPdf(movementId: string | null) {
  return useQuery({
    queryKey: ['expediente-lm', 'pdf', movementId],
    queryFn: async () => {
      // La tabla es nueva y todavía no está en database.types.ts
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).from('sae_documento_textos')
        .select('file_name, estado, metodo, texto, paginas, error').eq('movement_id', movementId).order('created_at')
      if (error) throw error
      return (data ?? []) as TextoPdf[]
    },
    enabled: !!movementId,
  })
}

/** Lee ahora los PDF de una actuación puntual. */
export function useLeerPdfAhora(expedienteId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (movementId: string) => {
      const { data, error } = await createClient().functions.invoke('expediente-lm', {
        body: { accion: 'leer_pdfs', expediente_id: expedienteId, movement_ids: [movementId], limite: 1 },
      })
      if (error) {
        let msg = 'No se pudo leer el PDF'
        try { msg = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? msg } catch { /* */ }
        throw new Error(msg)
      }
      const r = data as { resultados: { estado: 'leida' | 'sin_texto' | 'error' | 'transcribiendo'; error?: string }[] }
      if (r.resultados[0]?.estado === 'error') throw new Error(r.resultados[0].error ?? 'No se pudo leer el archivo')
      return r
    },
    onSuccess: (_r, movementId) => {
      qc.invalidateQueries({ queryKey: ['expediente-lm', 'pdf', movementId] })
      qc.invalidateQueries({ queryKey: ['sae-movements', expedienteId] })
    },
  })
}

// ── Fuentes tildadas (foco) ─────────────────────────────────────────────────
// Como en NotebookLM: el usuario elige qué fuentes usa la conversación. Se recuerda por
// expediente en este dispositivo.

export function useFocoFuentes(expedienteId: string) {
  const clave = `lm-foco:${expedienteId}`
  const [foco, setFocoEstado] = useState<Foco>(() => leerFocoGuardado(localStorage.getItem(clave)))
  useEffect(() => { setFocoEstado(leerFocoGuardado(localStorage.getItem(clave))) }, [clave])
  const setFoco = useCallback((f: Foco) => {
    setFocoEstado(f)
    if (f.modo === 'todas' && !f.ids.length) localStorage.removeItem(clave)
    else localStorage.setItem(clave, JSON.stringify(f))
  }, [clave])
  return [foco, setFoco, () => setFoco(FOCO_TODAS)] as const
}
