// Fuentes que Expediente LM usa para responder, como en NotebookLM: cada fuente se tilda o no.
//
// Se guarda la diferencia, no la lista entera:
// - { modo: 'todas', ids }  → todas menos esas (las nuevas que lleguen del SAE entran solas);
// - { modo: 'solo', ids }   → solo esas (lo que llegue después queda afuera hasta que se tilde).
// El motor recibe lo mismo (expediente-lm, acción 'enviar', campo `foco`).

export interface Foco { modo: 'todas' | 'solo'; ids: string[] }

export const FOCO_TODAS: Foco = { modo: 'todas', ids: [] }
export const FOCO_NINGUNA: Foco = { modo: 'solo', ids: [] }

export function estaIncluida(foco: Foco, ids: Set<string>, id: string): boolean {
  return foco.modo === 'todas' ? !ids.has(id) : ids.has(id)
}

/** Tilda (incluir = true) o destilda un grupo de fuentes. */
export function cambiarFoco(foco: Foco, cuales: string[], incluir: boolean, universo: string[]): Foco {
  const ids = new Set(foco.ids)
  const agregar = (foco.modo === 'todas') !== incluir
  for (const id of cuales) {
    if (agregar) ids.add(id)
    else ids.delete(id)
  }
  // Si la diferencia cubre todo, se invierte el modo: "todas menos todas" es "ninguna".
  const enUniverso = universo.filter((id) => ids.has(id)).length
  if (universo.length > 0 && enUniverso >= universo.length) return foco.modo === 'todas' ? FOCO_NINGUNA : FOCO_TODAS
  return { modo: foco.modo, ids: [...ids] }
}

export function contarIncluidas(foco: Foco, universo: string[]): number {
  const ids = new Set(foco.ids)
  const marcadas = universo.filter((id) => ids.has(id)).length
  return foco.modo === 'todas' ? universo.length - marcadas : marcadas
}

/** Lo que viaja al motor: nada si están todas. */
export function focoParaEnviar(foco: Foco, universo: string[]): Foco | undefined {
  const ids = new Set(foco.ids)
  const enUniverso = universo.filter((id) => ids.has(id))
  if (foco.modo === 'todas' && !enUniverso.length) return undefined
  return { modo: foco.modo, ids: enUniverso }
}

export function leerFocoGuardado(raw: string | null): Foco {
  try {
    const f = JSON.parse(raw ?? '') as Foco
    if ((f.modo === 'todas' || f.modo === 'solo') && Array.isArray(f.ids)) return { modo: f.modo, ids: f.ids.map(String) }
  } catch { /* sin guardar */ }
  return FOCO_TODAS
}
