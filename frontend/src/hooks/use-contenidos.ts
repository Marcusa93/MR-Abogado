import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

export const CATEGORIAS_CONTENIDO = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'twitter', label: 'X / Twitter' },
  { value: 'newsletter', label: 'Newsletter' },
  { value: 'email_cliente', label: 'Email a cliente' },
  { value: 'whatsapp_difusion', label: 'WhatsApp difusión' },
  { value: 'blog', label: 'Blog' },
  { value: 'video_guion', label: 'Guion video' },
  { value: 'otro', label: 'Otro' },
] as const

export const ESTADOS_CONTENIDO = [
  { value: 'borrador', label: 'Borrador' },
  { value: 'en_revision', label: 'En revisión' },
  { value: 'aprobado', label: 'Aprobado' },
  { value: 'publicado', label: 'Publicado' },
  { value: 'archivado', label: 'Archivado' },
] as const

export type CategoriaContenido = typeof CATEGORIAS_CONTENIDO[number]['value']
export type EstadoContenido = typeof ESTADOS_CONTENIDO[number]['value']

export interface Contenido {
  id: string
  titulo: string
  categoria: CategoriaContenido
  estado: EstadoContenido
  cuerpo: string | null
  notas_internas: string | null
  hashtags: string | null
  enlace_referencia: string | null
  imagen_url: string | null
  publicar_el: string | null
  // Instagram: video_url → reel; publicar_hora es hora de Argentina (null = 10:00) para el cron.
  video_url?: string | null
  publicar_hora?: string | null
  instagram_media_id?: string | null
  instagram_error?: string | null
  instagram_container_id?: string | null
  // "Hacer reels": borrador de un reel que corta la fábrica de la VPS (edge function reels-fabrica).
  reel_estado?: 'guion' | 'storyboard' | 'procesando' | 'listo' | 'error' | null
  reel_trabajo_id?: string | null
  // Piezas que arma la fábrica de contenidos de la VPS desde un texto (reels-fabrica, action 'pieza'):
  // 'historia' se publica como historia; 'carrusel', con las placas de `imagenes`; 'reel' y 'publicacion',
  // como cualquier video o imagen.
  instagram_formato?: FormatoPieza | null
  imagenes?: string[] | null
  publicado_at: string | null
  publicado_url: string | null
  created_by: string
  asignado_a: string | null
  created_at: string
  updated_at: string
}

export type FormatoPieza = 'historia' | 'reel' | 'publicacion' | 'carrusel'

export interface ContenidoFiltros {
  categoria?: CategoriaContenido | null
  estado?: EstadoContenido | null
}

export function useContenidos(filtros: ContenidoFiltros = {}) {
  const supabase = createClient()
  return useQuery<Contenido[]>({
    queryKey: ['contenidos', filtros.categoria ?? 'all', filtros.estado ?? 'all'],
    staleTime: 30_000,
    // Mientras la fábrica corta reels, se refresca para mostrar el video apenas llega.
    refetchInterval: (q) => ((q.state.data as Contenido[] | undefined)?.some((c) => c.reel_estado === 'procesando') ? 30_000 : false),
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q = (supabase.from as any)('contenidos').select('*').is('deleted_at', null).order('updated_at', { ascending: false })
      if (filtros.categoria) q = q.eq('categoria', filtros.categoria)
      if (filtros.estado) q = q.eq('estado', filtros.estado)
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as Contenido[]
    },
  })
}

export function useCreateContenido() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      titulo: string
      categoria: CategoriaContenido
      cuerpo?: string | null
      hashtags?: string | null
      imagen_url?: string | null
      publicar_el?: string | null
      video_url?: string | null
      publicar_hora?: string | null
      created_by: string
    }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('contenidos')
        .insert({
          ...input,
          estado: 'borrador',
        })
        .select()
        .single()
      if (error) throw error
      return data as Contenido
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
      qc.invalidateQueries({ queryKey: ['hoy-en-el-estudio'] })
    },
  })
}

export async function fnErr(error: unknown): Promise<Error> {
  const ctx = (error as { context?: unknown })?.context
  if (ctx instanceof Response) {
    const b = await ctx.json().catch(() => null)
    if (b?.error) return new Error(b.error)
  }
  return error instanceof Error ? error : new Error('Error desconocido')
}

// Genera el calendario editorial mensual: llama la edge function y crea borradores.
export function useGenerarCalendarioEditorial() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      year: number
      month: number
      plataformas: string[]
    }): Promise<{ created: number }> => {
      const { data, error } = await supabase.functions.invoke('calendario-editorial-generar', {
        body: input,
      })
      if (error) throw await fnErr(error)
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as { created: number }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
    },
  })
}

// Sube un video, le extrae audio, transcribe y genera tarjetas por plataforma.
export function useGenerarContenidoDesdeVideo() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ file, driveFileId, contexto, plataformas, onStage }: {
      file?: File
      driveFileId?: string
      contexto?: string
      plataformas?: string[]
      onStage?: (s: string) => void
    }): Promise<{ created: number }> => {
      if (driveFileId) {
        onStage?.('Procesando desde Drive: audio → transcripción → IA…')
        const { data: proc, error } = await supabase.functions.invoke('contenido-desde-video', {
          body: { action: 'process', drive_file_id: driveFileId, contexto: contexto || undefined, plataformas },
        })
        if (error) throw await fnErr(error)
        if ((proc as { error?: string })?.error) throw new Error((proc as { error: string }).error)
        return proc as { created: number }
      }
      if (!file) throw new Error('Falta el archivo de video')
      onStage?.('Preparando subida…')
      const { data: init, error: e1 } = await supabase.functions.invoke('contenido-desde-video', {
        body: { action: 'init', filename: file.name },
      })
      if (e1) throw await fnErr(e1)
      if ((init as { error?: string })?.error) throw new Error((init as { error: string }).error)
      const { path, token } = init as { path: string; token: string }

      onStage?.('Subiendo video…')
      const up = await supabase.storage.from('contenidos-media').uploadToSignedUrl(path, token, file)
      if (up.error) throw new Error(`Subida falló: ${up.error.message}`)

      onStage?.('Procesando: audio → transcripción → IA…')
      const { data: proc, error: e3 } = await supabase.functions.invoke('contenido-desde-video', {
        body: { action: 'process', path, contexto: contexto || undefined, plataformas },
      })
      if (e3) throw await fnErr(e3)
      if ((proc as { error?: string })?.error) throw new Error((proc as { error: string }).error)
      return proc as { created: number }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['contenidos'] }) },
  })
}

// "Hacer reels": sube un video largo (misma subida que 'Desde video') y la edge function
// reels-fabrica transcribe, elige 3 a 5 momentos y le pide los cortes a la fábrica de la VPS.
// Los borradores quedan en 'procesando' hasta que la fábrica avisa.
export function useHacerReels() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ file, contexto, onStage }: {
      file: File
      contexto?: string
      onStage?: (s: string) => void
    }): Promise<{ trabajo: string; contenidos: string[]; en_cola: number | null }> => {
      onStage?.('Preparando subida…')
      const { data: init, error: e1 } = await supabase.functions.invoke('contenido-desde-video', {
        body: { action: 'init', filename: file.name },
      })
      if (e1) throw await fnErr(e1)
      if ((init as { error?: string })?.error) throw new Error((init as { error: string }).error)
      const { path, token } = init as { path: string; token: string }

      onStage?.('Subiendo video…')
      const up = await supabase.storage.from('contenidos-media').uploadToSignedUrl(path, token, file)
      if (up.error) throw new Error(`Subida falló: ${up.error.message}`)

      onStage?.('Transcribiendo y eligiendo los mejores momentos…')
      const { data, error } = await supabase.functions.invoke('reels-fabrica', {
        body: { action: 'iniciar', path, contexto: contexto || undefined, nombre: file.name },
      })
      if (error) throw await fnErr(error)
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as { trabajo: string; contenidos: string[]; en_cola: number | null }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
      qc.invalidateQueries({ queryKey: ['hoy-en-el-estudio'] })
    },
  })
}

/** Ruta dentro de contenidos-media/reels/ o historias/ de un link de Storage (como los que guarda reels-fabrica). */
export function rutaReelEnStorage(url: string | null | undefined): string | null {
  const m = url?.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/contenidos-media\/((?:reels|historias|piezas|banco|images|redes)\/[^?#]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

// "Historia": un texto corto (un dato o un aviso del estudio) → la IA escribe la placa (y la locución, con voz),
// Pixabay pone el fondo y la fábrica de contenidos de la VPS arma el video. Queda como borrador 'procesando'
// hasta que la fábrica avisa; a Marco le llega el video por Telegram.
/** Pieza de Instagram desde un texto: la IA escribe, Pixabay pone el fondo y la fábrica de la VPS la arma. */
export function useHacerPieza() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    // formato 'video': reel de 45 a 90 s por escenas (action 'video'); queda como reel.
    mutationFn: async ({ texto, formato, conVoz, caption, estiloVisual }: {
      texto: string; formato: FormatoPieza | 'video'; conVoz: boolean; caption?: string
      /** Video largo: estilo de dibujo (supabase/functions/_shared/estilos-visuales.ts) o 'variar'. */
      estiloVisual?: string
    }) => {
      const { data, error } = await supabase.functions.invoke('reels-fabrica', {
        // estiloVisual 'foto': el fondo de siempre (banco del estudio o stock; en el video largo, estilo real).
        body: formato === 'video'
          ? (estiloVisual === 'foto' ? { action: 'video', texto, estilo: 'real' }
            // 'escenario': escenas armadas en Blender, vestidas y filmadas con IA (universo Escenario).
            : estiloVisual === 'escenario' ? { action: 'video', texto, universo: 'escenario' }
            // 'stickman': «¿Es legal si…?» con muñequitos dibujados en la VPS (universo stickman).
            : estiloVisual === 'stickman' ? { action: 'video', texto, universo: 'stickman' }
            // 'archivo': collage de recortes antiguos (orígenes, etimologías, efemérides, códigos).
            : estiloVisual === 'archivo' ? { action: 'video', texto, universo: 'archivo' }
              : { action: 'video', texto, estilo_visual: estiloVisual })
          : {
            action: 'pieza', formato, texto, con_voz: conVoz, caption: caption || undefined,
            estilo_visual: estiloVisual && estiloVisual !== 'foto' ? estiloVisual : undefined,
          },
      })
      if (error) throw await fnErr(error)
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as {
        contenido: string
        formato: FormatoPieza
        textos: { titulo: string; cuerpo?: string; locucion?: string | null; caption: string | null; placas?: number | null; escenas?: number }
        fondo: { autor: string; pagina: string } | null
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
    },
  })
}

/** Links firmados (1 h) para ver los reels del bucket privado: { ruta: link }. */
export function useReelFirmado(rutas: string[]) {
  const supabase = createClient()
  return useQuery<Record<string, string>>({
    queryKey: ['reels-firmados', ...rutas],
    enabled: rutas.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('contenidos-media').createSignedUrls(rutas, 3600)
      if (error) throw error
      return Object.fromEntries((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path as string, d.signedUrl]))
    },
  })
}

export function useUpdateContenido() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...changes }: { id: string } & Partial<Contenido>) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('contenidos').update(changes).eq('id', id).select().single()
      if (error) throw error
      return data as Contenido
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
      qc.invalidateQueries({ queryKey: ['hoy-en-el-estudio'] })
    },
  })
}

// ── Guion de Reel ────────────────────────────────────────────────────────────
// Se guarda dentro de contenidos (categoria 'video_guion') con el cuerpo en JSON
// marcado {"_tipo":"guion_reel", ...}. Estos helpers lo generan y lo parsean.

export interface GuionReel {
  tema: string
  titulo: string
  duracion_estimada: string
  hooks: string[]
  escenas: { n: number; a_camara: string; visual: string; texto_pantalla: string }[]
  cierre: string
  cta: string
  notas_edicion: string
  done: number[]
}

/** Si el contenido es un guion de Reel (JSON marcado en cuerpo), lo devuelve parseado. */
export function parseGuionReel(c: Pick<Contenido, 'cuerpo'>): GuionReel | null {
  const raw = c.cuerpo?.trim()
  if (!raw || raw[0] !== '{') return null
  try {
    const g = JSON.parse(raw) as Partial<GuionReel> & { _tipo?: string; _done?: number[] }
    if (g._tipo !== 'guion_reel') return null
    return {
      tema: g.tema ?? '',
      titulo: g.titulo ?? 'Guion de Reel',
      duracion_estimada: g.duracion_estimada ?? '',
      hooks: Array.isArray(g.hooks) ? g.hooks : [],
      escenas: Array.isArray(g.escenas) ? g.escenas : [],
      cierre: g.cierre ?? '',
      cta: g.cta ?? '',
      notas_edicion: g.notas_edicion ?? '',
      done: Array.isArray(g._done) ? g._done : [],
    }
  } catch { return null }
}

/** Devuelve el cuerpo del guion con el set de escenas tildadas actualizado,
 *  preservando el resto del JSON (incluido _material). */
export function cuerpoConDone(cuerpoActual: string | null, done: number[]): string {
  let base: Record<string, unknown> = { _tipo: 'guion_reel' }
  try { if (cuerpoActual) base = JSON.parse(cuerpoActual) } catch { /* noop */ }
  base._done = [...done].sort((a, b) => a - b)
  return JSON.stringify(base)
}

// ── Cola de ideas ────────────────────────────────────────────────────────────
// Una "idea" es un tema sin desarrollar todavía. Se guarda en contenidos
// (categoria 'otro') con el cuerpo marcado {"_tipo":"idea_contenido", texto}.

export function ideaACuerpo(texto: string): string {
  return JSON.stringify({ _tipo: 'idea_contenido', texto })
}

/** Si el contenido es una idea de la cola, devuelve su texto y gancho. */
export function parseIdea(c: Pick<Contenido, 'cuerpo'>): { texto: string; gancho?: string } | null {
  const raw = c.cuerpo?.trim()
  if (!raw || raw[0] !== '{') return null
  try {
    const j = JSON.parse(raw) as { _tipo?: string; texto?: string; gancho?: string }
    if (j._tipo !== 'idea_contenido') return null
    return { texto: j.texto ?? '', gancho: j.gancho }
  } catch { return null }
}

// Genera un guion de Reel desde audio (grabado/subido), texto o URL de noticia.
export function useGenerarGuionReel() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ audio, texto, url, contexto, onStage }: {
      audio?: Blob
      texto?: string
      url?: string
      contexto?: string
      onStage?: (s: string) => void
    }): Promise<{ id: string }> => {
      if (audio) {
        onStage?.('Preparando subida del audio…')
        const ext = audio.type.includes('webm') ? 'webm' : audio.type.includes('mp4') || audio.type.includes('m4a') ? 'm4a' : 'ogg'
        const { data: init, error: e1 } = await supabase.functions.invoke('guion-reel-generar', {
          body: { action: 'init', filename: `idea.${ext}` },
        })
        if (e1) throw await fnErr(e1)
        if ((init as { error?: string })?.error) throw new Error((init as { error: string }).error)
        const { path, token } = init as { path: string; token: string }

        onStage?.('Subiendo audio…')
        const up = await supabase.storage.from('contenidos-media').uploadToSignedUrl(path, token, audio)
        if (up.error) throw new Error(`Subida falló: ${up.error.message}`)

        onStage?.('Transcribiendo y escribiendo el guion…')
        const { data: proc, error: e3 } = await supabase.functions.invoke('guion-reel-generar', {
          body: { action: 'process', path, contexto: contexto || undefined },
        })
        if (e3) throw await fnErr(e3)
        if ((proc as { error?: string })?.error) throw new Error((proc as { error: string }).error)
        return proc as { id: string }
      }

      onStage?.('Escribiendo el guion…')
      const { data: proc, error } = await supabase.functions.invoke('guion-reel-generar', {
        body: { action: 'process', texto: texto || undefined, url: url || undefined, contexto: contexto || undefined },
      })
      if (error) throw await fnErr(error)
      if ((proc as { error?: string })?.error) throw new Error((proc as { error: string }).error)
      return proc as { id: string }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
      qc.invalidateQueries({ queryKey: ['hoy-en-el-estudio'] })
    },
  })
}

export function useDeleteContenido() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // El borrado va por edge function con service role: valida rol server-side
      // y bypassea RLS, evitando el 403 intermitente del PATCH directo.
      const { data, error } = await supabase.functions.invoke('contenido-eliminar', {
        body: { id },
      })
      if (error) {
        // Intentar extraer el mensaje real del cuerpo de la respuesta
        let msg = error instanceof Error ? error.message : 'No se pudo eliminar'
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const ctx = (error as any)?.context
          if (ctx && typeof ctx.json === 'function') {
            const b = await ctx.json()
            if (b?.error) msg = b.error
          }
        } catch { /* noop */ }
        throw new Error(msg)
      }
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
      qc.invalidateQueries({ queryKey: ['hoy-en-el-estudio'] })
    },
  })
}

// Desarrolla una idea de calendario en post completo usando el prompt de voz
// de Marco para esa plataforma. Actualiza el contenido en la BD.
export function useDesarrollarContenido() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contenido_id, imagen_url }: {
      contenido_id: string
      imagen_url?: string
    }): Promise<{ id: string; titulo: string }> => {
      const { data, error } = await supabase.functions.invoke('contenido-desarrollar', {
        body: { contenido_id, imagen_url },
      })
      if (error) throw await fnErr(error)
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as { id: string; titulo: string }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contenidos'] })
    },
  })
}

export function useUploadContenidoImagen() {
  const supabase = createClient()
  return useMutation({
    mutationFn: async (file: File): Promise<string> => {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
      const path = `images/${crypto.randomUUID()}.${ext}`
      const { error } = await supabase.storage
        .from('contenidos-media')
        .upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(`No se pudo subir la imagen: ${error.message}`)
      const { data } = supabase.storage.from('contenidos-media').getPublicUrl(path)
      return data.publicUrl
    },
  })
}
