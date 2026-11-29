// Texto de una respuesta de Expediente LM: markdown liviano (párrafos, listas, negrita)
// y citas [A12] convertidas en botones que llevan a la fuente. Arma nodos de React:
// nunca inserta HTML.

import { Fragment, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { FuenteCitada } from '@/hooks/use-expediente-lm'

const RE_INLINE = /(\*\*[^*]+\*\*|\[[A-Z]\d{0,4}\](?:\[[A-Z]\d{0,4}\])*)/g

interface Props {
  texto: string
  citas: Record<string, FuenteCitada>
  activa?: string | null
  onCita?: (ref: string, fuente: FuenteCitada) => void
}

export function LmTexto({ texto, citas, activa, onCita }: Props) {
  const bloques = agrupar(texto)
  return (
    <div className="space-y-2.5 text-[0.9rem] leading-relaxed text-zinc-800 dark:text-zinc-100">
      {bloques.map((b, i) =>
        b.tipo === 'lista' ? (
          <ul key={i} className="space-y-1.5 pl-1">
            {b.items.map((it, j) => (
              <li key={j} className="flex gap-2">
                <span className="mt-[0.55rem] h-1 w-1 shrink-0 rounded-full bg-[var(--brand-accent)]" aria-hidden />
                <span className="min-w-0">{inline(it, citas, activa, onCita)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-wrap">{inline(b.texto, citas, activa, onCita)}</p>
        ),
      )}
    </div>
  )
}

type Bloque = { tipo: 'parrafo'; texto: string } | { tipo: 'lista'; items: string[] }

function agrupar(texto: string): Bloque[] {
  const out: Bloque[] = []
  let parrafo: string[] = []
  let lista: string[] | null = null
  const cerrarParrafo = () => { if (parrafo.length) { out.push({ tipo: 'parrafo', texto: parrafo.join('\n') }); parrafo = [] } }
  const cerrarLista = () => { if (lista) { out.push({ tipo: 'lista', items: lista }); lista = null } }
  for (const cruda of texto.split('\n')) {
    const linea = cruda.replace(/^#{1,6}\s+/, '')
    const item = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(linea)
    if (item) { cerrarParrafo(); (lista ??= []).push(item[1] ?? ''); continue }
    if (!linea.trim()) { cerrarParrafo(); cerrarLista(); continue }
    if (lista && /^\s{2,}\S/.test(cruda)) { lista[lista.length - 1] += ` ${linea.trim()}`; continue }
    cerrarLista()
    parrafo.push(linea)
  }
  cerrarParrafo(); cerrarLista()
  return out
}

function inline(
  texto: string,
  citas: Record<string, FuenteCitada>,
  activa: string | null | undefined,
  onCita: Props['onCita'],
): ReactNode {
  return texto.split(RE_INLINE).map((parte, i) => {
    if (!parte) return null
    if (parte.startsWith('**') && parte.endsWith('**')) {
      return <strong key={i} className="font-semibold text-zinc-950 dark:text-white">{parte.slice(2, -2)}</strong>
    }
    if (/^\[[A-Z]\d{0,4}\]/.test(parte)) {
      const refs = [...parte.matchAll(/\[([A-Z]\d{0,4})\]/g)].map((m) => m[1]!)
      return (
        <Fragment key={i}>
          {refs.map((r) => {
            const f = citas[r]
            if (!f) {
              return (
                <span key={r} className="mx-0.5 inline-flex h-[1.15rem] -translate-y-px items-center rounded bg-zinc-100 px-1 align-middle font-mono text-[0.66rem] font-semibold tabular-nums text-zinc-500 dark:bg-white/5 dark:text-zinc-400">
                  {r}
                </span>
              )
            }
            return (
              <button
                key={r}
                type="button"
                onClick={() => onCita?.(r, f)}
                title="Ver la fuente"
                className={cn(
                  'mx-0.5 inline-flex h-[1.15rem] -translate-y-px items-center rounded px-1 align-middle font-mono text-[0.66rem] font-semibold tabular-nums transition-colors',
                  activa === r
                    ? 'bg-[var(--brand-accent)] text-white'
                    : 'bg-[var(--brand-ice)]/60 text-[var(--brand-medium)] hover:bg-[var(--brand-accent)] hover:text-white dark:bg-white/10 dark:text-[var(--brand-ice)]',
                )}
              >
                {r}
              </button>
            )
          })}
        </Fragment>
      )
    }
    return <Fragment key={i}>{parte}</Fragment>
  })
}
