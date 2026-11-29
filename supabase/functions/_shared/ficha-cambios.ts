// Aplicar cambios a la ficha del caso desde una edge function.
// Misma lógica que `frontend/src/lib/expedientes/ficha.ts` (aplicarCambios), sin el cambio de etapa.
// Si cambiás una, cambiá la otra.

export type EstadoPrueba = 'ofrecida' | 'producida' | 'pendiente' | 'desistida'
export const ESTADOS_PRUEBA: EstadoPrueba[] = ['ofrecida', 'pendiente', 'producida', 'desistida']
export type CampoTexto = 'resumen' | 'demanda' | 'contestacion' | 'proximo_paso'
export const CAMPOS_TEXTO: CampoTexto[] = ['resumen', 'demanda', 'contestacion', 'proximo_paso']

export interface Prueba { id: string; medio: string; detalle: string; estado: EstadoPrueba }
export interface Resolucion { id: string; fecha: string; texto: string }

export interface FichaDatos {
  resumen: string
  demanda: string
  contestacion: string
  prueba: Prueba[]
  resoluciones: Resolucion[]
  proximo_paso: string
  completar: Partial<Record<CampoTexto, string>>
}

export type CambioFicha =
  | { campo: CampoTexto; modo: 'reemplazar' | 'agregar'; texto: string }
  | { campo: 'prueba'; medio: string; detalle: string; estado: EstadoPrueba; prueba_id?: string }
  | { campo: 'resolucion'; fecha: string; texto: string }

export function fichaVaciaDatos(): FichaDatos {
  return { resumen: '', demanda: '', contestacion: '', prueba: [], resoluciones: [], proximo_paso: '', completar: {} }
}

export function datosDeFicha(row: Record<string, unknown> | null): FichaDatos {
  if (!row) return fichaVaciaDatos()
  return {
    resumen: String(row.resumen ?? ''),
    demanda: String(row.demanda ?? ''),
    contestacion: String(row.contestacion ?? ''),
    prueba: Array.isArray(row.prueba) ? row.prueba as Prueba[] : [],
    resoluciones: Array.isArray(row.resoluciones) ? row.resoluciones as Resolucion[] : [],
    proximo_paso: String(row.proximo_paso ?? ''),
    completar: (row.completar && typeof row.completar === 'object') ? row.completar as FichaDatos['completar'] : {},
  }
}

function claveFecha(f: string): number {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(f)
  return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : 99999999
}

/** Valida lo que propone el modelo. Devuelve solo los cambios bien formados. */
export function validarCambios(raw: unknown): CambioFicha[] {
  if (!Array.isArray(raw)) return []
  const out: CambioFicha[] = []
  for (const c of raw) {
    if (!c || typeof c !== 'object') continue
    const o = c as Record<string, unknown>
    const texto = typeof o.texto === 'string' ? o.texto.trim() : ''
    if (CAMPOS_TEXTO.includes(o.campo as CampoTexto) && texto) {
      out.push({ campo: o.campo as CampoTexto, modo: o.modo === 'reemplazar' ? 'reemplazar' : 'agregar', texto })
    } else if (o.campo === 'resolucion' && texto) {
      out.push({ campo: 'resolucion', fecha: typeof o.fecha === 'string' ? o.fecha : '', texto })
    } else if (o.campo === 'prueba' && typeof o.medio === 'string' && o.medio.trim()) {
      const estado = ESTADOS_PRUEBA.includes(o.estado as EstadoPrueba) ? o.estado as EstadoPrueba : 'ofrecida'
      out.push({
        campo: 'prueba', medio: o.medio.trim(), detalle: typeof o.detalle === 'string' ? o.detalle : '', estado,
        prueba_id: typeof o.prueba_id === 'string' ? o.prueba_id : undefined,
      })
    }
  }
  return out
}

export function aplicarCambiosFicha(ficha: FichaDatos, cambios: CambioFicha[]): FichaDatos {
  const f: FichaDatos = { ...ficha, prueba: [...ficha.prueba], resoluciones: [...ficha.resoluciones], completar: { ...ficha.completar } }
  for (const c of cambios) {
    if (c.campo === 'resolucion') {
      const repetida = f.resoluciones.some((r) => r.fecha === c.fecha && r.texto === c.texto)
      if (!repetida) f.resoluciones.push({ id: crypto.randomUUID(), fecha: c.fecha, texto: c.texto })
      continue
    }
    if (c.campo === 'prueba') {
      const i = c.prueba_id ? f.prueba.findIndex((p) => p.id === c.prueba_id) : -1
      if (i >= 0) f.prueba[i] = { ...f.prueba[i], estado: c.estado, detalle: c.detalle || f.prueba[i].detalle }
      else f.prueba.push({ id: crypto.randomUUID(), medio: c.medio, detalle: c.detalle, estado: c.estado })
      continue
    }
    const actual = f[c.campo].trim()
    f[c.campo] = c.modo === 'reemplazar' || !actual ? c.texto : `${actual}\n${c.texto}`
    delete f.completar[c.campo]
  }
  f.resoluciones = [...f.resoluciones].sort((a, b) => claveFecha(a.fecha) - claveFecha(b.fecha))
  return f
}

const ETIQUETA: Record<CampoTexto, string> = {
  resumen: 'De qué trata', demanda: 'Demanda', contestacion: 'Contestación', proximo_paso: 'Próximo paso',
}

export function describirCambios(cambios: CambioFicha[]): string {
  return cambios.map((c) => {
    if (c.campo === 'resolucion') return `Resolución${c.fecha ? ` ${c.fecha}` : ''}: ${c.texto}`
    if (c.campo === 'prueba') return `Prueba: ${c.medio} (${c.estado})`
    return `${ETIQUETA[c.campo]}: ${c.texto}`
  }).join(' · ')
}
