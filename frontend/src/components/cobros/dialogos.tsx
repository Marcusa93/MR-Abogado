// Ventanas del módulo de cobros: cartera, deudor, importación desde Excel, gestión, pago y pase a judicial.

import { useEffect, useMemo, useState } from 'react'
import { Ban, Briefcase, FileSpreadsheet, Gavel, HandCoins, MessageSquarePlus, UserPlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import { ClienteCombobox } from '@/components/clientes/cliente-combobox'
import { ExpedienteCombobox } from '@/components/shared/expediente-combobox'
import {
  CANALES, DIAS_PROXIMA, RESULTADOS, RESULTADOS_DEUDOR, hoyISO, leerMonto, leerPlanilla, pesos, sumarDias,
  type Canal, type DeudorSaldo, type Resultado,
} from '@/lib/cobros/calculos'
import {
  useCambiarEstado, useGuardarCartera, useGuardarDeudor, useImportarDeudores, useRegistrarGestion, useRegistrarPago,
  type Cartera,
} from '@/hooks/use-cobros'
import { Campo, Ventana, claseCampo } from './ui'
import { ICONO_CANAL } from './linea-tiempo'

const error = (e: unknown) => toast.error('No se pudo guardar', e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))

// ─── Cartera ────────────────────────────────────────────────────────────────
export function DialogoCartera({ abierta, alCerrar, cartera, alCrear }: {
  abierta: boolean
  alCerrar: () => void
  cartera?: Cartera | null
  alCrear?: (id: string) => void
}) {
  const guardar = useGuardarCartera()
  const [clienteId, setClienteId] = useState('')
  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [tasa, setTasa] = useState('3')
  const [honorarios, setHonorarios] = useState('10')
  useEffect(() => {
    if (!abierta) return
    setClienteId(cartera?.cliente_id ?? '')
    setNombre(cartera?.nombre ?? '')
    setDescripcion(cartera?.descripcion ?? '')
    setTasa(String(cartera?.tasa_interes_mensual ?? 3))
    setHonorarios(String(cartera?.honorarios_pct ?? 10))
  }, [abierta, cartera])

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!clienteId || !nombre.trim()) return toast.warning('Falta el cliente o el nombre de la cartera')
    try {
      const r = await guardar.mutateAsync({
        id: cartera?.id, cliente_id: clienteId, nombre: nombre.trim(), descripcion: descripcion.trim() || null,
        tasa_interes_mensual: Number(tasa.replace(',', '.')) || 0, honorarios_pct: Number(honorarios.replace(',', '.')) || 0,
      })
      toast.success(cartera ? 'Cartera actualizada' : 'Cartera creada')
      if (!cartera) alCrear?.(r.id)
      alCerrar()
    } catch (err) { error(err) }
  }

  return (
    <Ventana abierta={abierta} alCerrar={alCerrar} titulo={cartera ? 'Editar cartera' : 'Nueva cartera de cobranza'}
      subtitulo="Un encargo de cobro de un cliente: sus deudores, intereses y honorarios" icono={<Briefcase className="h-4 w-4" />}>
      <form onSubmit={enviar} className="space-y-3">
        <Campo rotulo="Cliente que encarga la cobranza">
          <ClienteCombobox value={clienteId} onChange={setClienteId} />
        </Campo>
        <Campo rotulo="Nombre de la cartera">
          <input className={claseCampo} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Cuotas impagas 2026" autoFocus />
        </Campo>
        <Campo rotulo="Descripción (opcional)">
          <textarea className={claseCampo} rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Qué se cobra, condiciones acordadas con el cliente…" />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Interés mensual (%)" ayuda="Simple, desde la mora">
            <input className={claseCampo} inputMode="decimal" value={tasa} onChange={(e) => setTasa(e.target.value)} />
          </Campo>
          <Campo rotulo="Honorarios (%)" ayuda="Sobre lo recuperado">
            <input className={claseCampo} inputMode="decimal" value={honorarios} onChange={(e) => setHonorarios(e.target.value)} />
          </Campo>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={alCerrar}>Cancelar</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={guardar.isPending}>{guardar.isPending ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Ventana>
  )
}

// ─── Deudor ─────────────────────────────────────────────────────────────────
export function DialogoDeudor({ abierta, alCerrar, carteraId, deudor }: {
  abierta: boolean
  alCerrar: () => void
  carteraId: string
  deudor?: DeudorSaldo | null
}) {
  const guardar = useGuardarDeudor()
  const vacio = { nombre: '', documento: '', telefono: '', email: '', domicilio: '', referencia: '', concepto: '', capital: '', fecha_mora: hoyISO(), tasa: '', notas: '' }
  const [f, setF] = useState(vacio)
  useEffect(() => {
    if (!abierta) return
    setF(deudor ? {
      nombre: deudor.nombre, documento: deudor.documento ?? '', telefono: deudor.telefono ?? '', email: deudor.email ?? '',
      domicilio: deudor.domicilio ?? '', referencia: deudor.referencia ?? '', concepto: deudor.concepto ?? '',
      capital: String(deudor.capital), fecha_mora: deudor.fecha_mora, tasa: deudor.tasa_interes_mensual != null ? String(deudor.tasa_interes_mensual) : '',
      notas: deudor.notas ?? '',
    } : vacio)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierta, deudor])
  const set = (k: keyof typeof vacio) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }))

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    const capital = leerMonto(f.capital)
    if (!f.nombre.trim() || capital === null) return toast.warning('Falta el nombre o el monto adeudado')
    try {
      await guardar.mutateAsync({
        id: deudor?.id, cartera_id: deudor?.cartera_id ?? carteraId, nombre: f.nombre.trim(), documento: f.documento.trim() || null,
        telefono: f.telefono.trim() || null, email: f.email.trim() || null, domicilio: f.domicilio.trim() || null,
        referencia: f.referencia.trim() || null, concepto: f.concepto.trim() || null, capital, fecha_mora: f.fecha_mora,
        tasa_interes_mensual: f.tasa.trim() ? Number(f.tasa.replace(',', '.')) : null, notas: f.notas.trim() || null,
      })
      toast.success(deudor ? 'Deudor actualizado' : 'Deudor cargado', deudor ? undefined : 'Queda en la agenda de hoy para el primer contacto')
      alCerrar()
    } catch (err) { error(err) }
  }

  return (
    <Ventana abierta={abierta} alCerrar={alCerrar} titulo={deudor ? 'Editar deudor' : 'Nuevo deudor'} icono={<UserPlus className="h-4 w-4" />} ancho="max-w-xl">
      <form onSubmit={enviar} className="grid grid-cols-2 gap-3">
        <Campo rotulo="Nombre y apellido" className="col-span-2"><input className={claseCampo} value={f.nombre} onChange={set('nombre')} autoFocus /></Campo>
        <Campo rotulo="DNI / CUIT"><input className={claseCampo} value={f.documento} onChange={set('documento')} /></Campo>
        <Campo rotulo="Teléfono (WhatsApp)"><input className={claseCampo} value={f.telefono} onChange={set('telefono')} placeholder="381 555-1234" /></Campo>
        <Campo rotulo="Email"><input className={claseCampo} type="email" value={f.email} onChange={set('email')} /></Campo>
        <Campo rotulo="Domicilio"><input className={claseCampo} value={f.domicilio} onChange={set('domicilio')} /></Campo>
        <Campo rotulo="Referencia" ayuda="Ej. alumno y curso"><input className={claseCampo} value={f.referencia} onChange={set('referencia')} /></Campo>
        <Campo rotulo="Concepto" ayuda="Ej. cuotas marzo a junio"><input className={claseCampo} value={f.concepto} onChange={set('concepto')} /></Campo>
        <Campo rotulo="Capital adeudado"><input className={claseCampo} inputMode="decimal" value={f.capital} onChange={set('capital')} placeholder="$ 0" /></Campo>
        <Campo rotulo="En mora desde"><input className={claseCampo} type="date" value={f.fecha_mora} onChange={set('fecha_mora')} /></Campo>
        <Campo rotulo="Interés mensual propio (%)" ayuda="Vacío: el de la cartera"><input className={claseCampo} inputMode="decimal" value={f.tasa} onChange={set('tasa')} /></Campo>
        <Campo rotulo="Notas" className="col-span-2"><textarea className={claseCampo} rows={2} value={f.notas} onChange={set('notas')} /></Campo>
        <div className="col-span-2 flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost btn-sm" onClick={alCerrar}>Cancelar</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={guardar.isPending}>{guardar.isPending ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Ventana>
  )
}

// ─── Importar desde Excel ──────────────────────────────────────────────────
export function DialogoImportar({ abierta, alCerrar, carteraId }: { abierta: boolean; alCerrar: () => void; carteraId: string }) {
  const importar = useImportarDeudores()
  const [texto, setTexto] = useState('')
  const { filas, errores } = useMemo(() => leerPlanilla(texto), [texto])
  useEffect(() => { if (abierta) setTexto('') }, [abierta])

  async function enviar() {
    if (!filas.length) return
    try {
      await importar.mutateAsync({ carteraId, filas })
      toast.success(`${filas.length} deudores importados`, 'Todos quedan en la agenda de hoy')
      alCerrar()
    } catch (err) { error(err) }
  }

  return (
    <Ventana abierta={abierta} alCerrar={alCerrar} titulo="Importar deudores" subtitulo="Copiá las filas de Excel o Google Sheets y pegalas acá" icono={<FileSpreadsheet className="h-4 w-4" />} ancho="max-w-2xl">
      <div className="space-y-3">
        <p className="text-xs text-zinc-500">
          Con encabezado se reconocen solas las columnas (nombre, DNI, teléfono, monto, fecha, alumno, concepto, email). Sin encabezado, el orden es:
          nombre, DNI, teléfono, monto, fecha de mora, referencia, concepto, email.
        </p>
        <textarea className={cn(claseCampo, 'font-mono text-xs')} rows={8} value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder={'Nombre\tDNI\tTeléfono\tMonto\tFecha\tAlumno\nPérez, Juan\t30111222\t3815551234\t$ 185.000\t01/03/2026\tSofía Pérez · 3° A'} autoFocus />
        {texto && (
          <div className="rounded-xl border border-zinc-200 dark:border-white/10">
            <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2 text-xs dark:border-white/[0.07]">
              <span className="font-semibold">{filas.length} deudores listos · {pesos(filas.reduce((s, f) => s + f.capital, 0))}</span>
              {errores.length > 0 && <span className="text-rose-600">{errores.length} filas con problemas</span>}
            </div>
            <div className="max-h-48 overflow-auto">
              <table className="w-full text-xs">
                <tbody>
                  {filas.slice(0, 50).map((f, i) => (
                    <tr key={i} className="border-b border-zinc-50 last:border-0 dark:border-white/[0.04]">
                      <td className="px-3 py-1.5 font-medium">{f.nombre}</td>
                      <td className="px-3 py-1.5 text-zinc-500">{f.referencia ?? f.documento ?? ''}</td>
                      <td className="px-3 py-1.5 tabular-nums">{f.fecha_mora}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums font-semibold">{pesos(f.capital)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {errores.length > 0 && <p className="border-t border-zinc-100 px-3 py-2 text-[11px] text-rose-600 dark:border-white/[0.07]">{errores.slice(0, 4).join(' · ')}</p>}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={alCerrar}>Cancelar</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={enviar} disabled={!filas.length || importar.isPending}>
            {importar.isPending ? 'Importando…' : `Importar ${filas.length || ''}`}
          </button>
        </div>
      </div>
    </Ventana>
  )
}

// ─── Gestión ────────────────────────────────────────────────────────────────
const CANALES_DEUDOR: Canal[] = ['whatsapp', 'llamada', 'email', 'carta_documento', 'reunion', 'visita', 'nota']
const CANALES_GENERALES: Canal[] = ['llamada', 'whatsapp', 'email', 'reunion', 'tramite', 'visita', 'carta_documento', 'nota']

export function DialogoGestion({ abierta, alCerrar, deudor, clienteId, canalInicial, titulo, alGuardar }: {
  abierta: boolean
  alCerrar: () => void
  deudor?: DeudorSaldo | null
  clienteId?: string
  canalInicial?: Canal
  titulo?: string
  alGuardar?: () => void
}) {
  const registrar = useRegistrarGestion()
  const conDeudor = Boolean(deudor)
  const [canal, setCanal] = useState<Canal>(canalInicial ?? 'llamada')
  const [resultado, setResultado] = useState<Resultado>(conDeudor ? 'contactado' : 'realizada')
  const [detalle, setDetalle] = useState('')
  const [proxima, setProxima] = useState('')
  const [monto, setMonto] = useState('')
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    if (!abierta) return
    setCanal(canalInicial ?? (conDeudor ? 'llamada' : 'llamada'))
    setResultado(conDeudor ? 'contactado' : 'realizada')
    setDetalle(''); setMonto(''); setVisible(true)
    setProxima(conDeudor ? sumarDias(hoyISO(), DIAS_PROXIMA.contactado ?? 5) : '')
  }, [abierta, canalInicial, conDeudor])

  function elegirResultado(r: Resultado) {
    setResultado(r)
    const d = DIAS_PROXIMA[r]
    if (d && conDeudor) setProxima(sumarDias(hoyISO(), d))
    if (r === 'promesa_pago' && deudor && !monto) setMonto(String(Math.round(deudor.saldo)))
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    try {
      await registrar.mutateAsync({
        deudor_id: deudor?.id, cliente_id: deudor ? undefined : clienteId, canal, resultado,
        detalle: detalle.trim() || null, proxima_fecha: proxima || null,
        monto_prometido: resultado === 'promesa_pago' ? leerMonto(monto) : null, visible_cliente: visible,
      })
      toast.success('Gestión registrada', proxima ? `Próxima: ${new Date(`${proxima}T12:00:00`).toLocaleDateString('es-AR')}` : undefined)
      alCerrar()
      alGuardar?.()
    } catch (err) { error(err) }
  }

  const resultados: Resultado[] = conDeudor ? RESULTADOS_DEUDOR : ['realizada', 'pendiente', 'contactado', 'no_contesta']
  return (
    <Ventana abierta={abierta} alCerrar={alCerrar} titulo={titulo ?? (deudor ? `Gestión con ${deudor.nombre}` : 'Registrar gestión')}
      subtitulo={deudor ? `Saldo ${pesos(deudor.saldo)}` : 'Queda en la historia del cliente'} icono={<MessageSquarePlus className="h-4 w-4" />}>
      <form onSubmit={enviar} className="space-y-4">
        <div>
          <p className="mb-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">Canal</p>
          <div className="flex flex-wrap gap-1.5">
            {(conDeudor ? CANALES_DEUDOR : CANALES_GENERALES).map((c) => {
              const I = ICONO_CANAL[c]
              return (
                <button key={c} type="button" className="chip" aria-pressed={canal === c} data-active={canal === c} onClick={() => setCanal(c)}>
                  <I className="h-3.5 w-3.5" /> {CANALES[c]}
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">Resultado</p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {resultados.map((r) => (
              <button key={r} type="button" onClick={() => elegirResultado(r)}
                className={cn('rounded-xl border px-3 py-2 text-left text-xs font-semibold transition',
                  resultado === r ? 'border-[#577c8e] bg-[#577c8e]/10 text-[#31627b] dark:border-[#66accc] dark:text-[#a9d2e5]' : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 dark:border-white/10 dark:text-zinc-300')}>
                {RESULTADOS[r].label}
              </button>
            ))}
          </div>
        </div>
        {resultado === 'promesa_pago' && (
          <Campo rotulo="Monto prometido"><input className={claseCampo} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} /></Campo>
        )}
        <Campo rotulo="Qué pasó">
          <textarea className={claseCampo} rows={3} value={detalle} onChange={(e) => setDetalle(e.target.value)} autoFocus
            placeholder={conDeudor ? 'Ej. Atendió la madre; dice que cobra el 10 y paga la mitad.' : 'Ej. Llamé al banco por el plazo fijo; piden poder certificado.'} />
        </Campo>
        <div className="grid grid-cols-2 items-end gap-3">
          <Campo rotulo={resultado === 'promesa_pago' ? 'Fecha prometida' : 'Próxima gestión'} ayuda={conDeudor ? 'Se propone sola según el resultado' : undefined}>
            <input className={claseCampo} type="date" value={proxima} onChange={(e) => setProxima(e.target.value)} />
            <span className="mt-1.5 flex flex-wrap gap-1">
              {[['Mañana', 1], ['3 días', 3], ['1 semana', 7], ['15 días', 15]].map(([t, d]) => (
                <button key={t} type="button" onClick={() => setProxima(sumarDias(hoyISO(), d as number))}
                  className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold', proxima === sumarDias(hoyISO(), d as number)
                    ? 'border-[#577c8e] bg-[#577c8e]/10 text-[#31627b] dark:text-[#a9d2e5]' : 'border-zinc-200 text-zinc-500 hover:border-zinc-300 dark:border-white/10')}>{t}</button>
              ))}
            </span>
          </Campo>
          <label className="flex items-center gap-2 pb-2 text-xs text-zinc-600 dark:text-zinc-300">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
            Visible en el informe del cliente
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={alCerrar}>Cancelar</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={registrar.isPending}>{registrar.isPending ? 'Guardando…' : 'Registrar'}</button>
        </div>
      </form>
    </Ventana>
  )
}

// ─── Pago ───────────────────────────────────────────────────────────────────
export function DialogoPago({ abierta, alCerrar, deudor, alGuardar }: { abierta: boolean; alCerrar: () => void; deudor: DeudorSaldo | null; alGuardar?: () => void }) {
  const registrar = useRegistrarPago()
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(hoyISO())
  const [medio, setMedio] = useState('Transferencia')
  const [nota, setNota] = useState('')
  useEffect(() => { if (abierta) { setMonto(''); setFecha(hoyISO()); setMedio('Transferencia'); setNota('') } }, [abierta])
  if (!deudor) return null
  const valor = leerMonto(monto) ?? 0

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!deudor || valor <= 0) return toast.warning('Indicá el monto')
    try {
      await registrar.mutateAsync({ deudor_id: deudor.id, monto: valor, fecha, medio: medio || null, nota: nota.trim() || null })
      toast.success('Pago registrado', valor >= deudor.saldo ? 'La deuda queda cancelada' : `Saldo: ${pesos(Math.max(0, deudor.saldo - valor))}`)
      alCerrar()
      alGuardar?.()
    } catch (err) { error(err) }
  }

  return (
    <Ventana abierta={abierta} alCerrar={alCerrar} titulo="Registrar pago" subtitulo={`${deudor.nombre} · saldo ${pesos(deudor.saldo)}`} icono={<HandCoins className="h-4 w-4" />}>
      <form onSubmit={enviar} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Monto"><input className={claseCampo} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} autoFocus placeholder="$ 0" /></Campo>
          <Campo rotulo="Fecha"><input className={claseCampo} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></Campo>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="chip" onClick={() => setMonto(String(Math.round(deudor.saldo)))}>Total {pesos(deudor.saldo)}</button>
          <button type="button" className="chip" onClick={() => setMonto(String(Math.round(deudor.saldo / 2)))}>La mitad</button>
          {deudor.promesa_monto ? <button type="button" className="chip" onClick={() => setMonto(String(deudor.promesa_monto))}>Lo prometido {pesos(deudor.promesa_monto)}</button> : null}
        </div>
        <Campo rotulo="Medio">
          <div className="segmented">
            {['Transferencia', 'Efectivo', 'Cheque', 'Directo al cliente'].map((m) => (
              <button key={m} type="button" aria-pressed={medio === m} data-active={medio === m} onClick={() => setMedio(m)}>{m}</button>
            ))}
          </div>
        </Campo>
        <Campo rotulo="Nota (opcional)"><input className={claseCampo} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="N° de operación, recibo…" /></Campo>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost btn-sm" onClick={alCerrar}>Cancelar</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={registrar.isPending || valor <= 0}>{registrar.isPending ? 'Guardando…' : `Registrar ${valor ? pesos(valor) : ''}`}</button>
        </div>
      </form>
    </Ventana>
  )
}

// ─── Pase a judicial ────────────────────────────────────────────────────────
export function DialogoJudicial({ abierta, alCerrar, deudor }: { abierta: boolean; alCerrar: () => void; deudor: DeudorSaldo | null }) {
  const cambiar = useCambiarEstado()
  const [expedienteId, setExpedienteId] = useState('')
  useEffect(() => { if (abierta) setExpedienteId(deudor?.expediente_id ?? '') }, [abierta, deudor])
  if (!deudor) return null

  async function pasar() {
    if (!deudor) return
    try {
      await cambiar.mutateAsync({ id: deudor.id, estado: 'judicial', expediente_id: expedienteId || null })
      toast.success('Pasó a judicial', expedienteId ? 'Vinculado al expediente' : 'Podés vincular el expediente cuando lo inicies')
      alCerrar()
    } catch (err) { error(err) }
  }

  return (
    <Ventana abierta={abierta} alCerrar={alCerrar} titulo="Pase a judicial" subtitulo={`${deudor.nombre} · reclamo ${pesos(deudor.saldo)}`} icono={<Gavel className="h-4 w-4" />}>
      <div className="space-y-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Se cierra la gestión extrajudicial: el deudor sale de la agenda y su historia de gestiones queda como antecedente del juicio
          (intimaciones, promesas incumplidas, cartas documento).
        </p>
        <Campo rotulo="Expediente (si ya está iniciado)">
          <ExpedienteCombobox value={expedienteId} onChange={setExpedienteId} />
        </Campo>
        <div className="flex flex-wrap justify-end gap-2">
          <a className="btn btn-secondary btn-sm" href="/expedientes/nuevo" target="_blank" rel="noreferrer">Iniciar expediente nuevo</a>
          <button type="button" className="btn btn-primary btn-sm" onClick={pasar} disabled={cambiar.isPending}>
            {cambiar.isPending ? 'Guardando…' : 'Pasar a judicial'}
          </button>
        </div>
      </div>
    </Ventana>
  )
}

// ─── Incobrable ─────────────────────────────────────────────────────────────
const MOTIVOS_INCOBRABLE = [
  'Sin bienes ni ingresos registrables',
  'Domicilio y teléfono desconocidos',
  'El monto no justifica el juicio',
  'Insolvente o en concurso',
]

export function DialogoIncobrable({ abierta, alCerrar, deudor, alGuardar }: { abierta: boolean; alCerrar: () => void; deudor: DeudorSaldo | null; alGuardar?: () => void }) {
  const cambiar = useCambiarEstado()
  const [motivo, setMotivo] = useState('')
  useEffect(() => { if (abierta) setMotivo('') }, [abierta])
  if (!deudor) return null

  async function marcar() {
    if (!deudor) return
    try {
      await cambiar.mutateAsync({ id: deudor.id, estado: 'incobrable', motivo_incobrable: motivo.trim() || null })
      toast.success('Marcado como incobrable', 'Sale de la agenda; se puede reabrir desde su ficha')
      alCerrar()
      alGuardar?.()
    } catch (err) { error(err) }
  }

  return (
    <Ventana abierta={abierta} alCerrar={alCerrar} titulo="Dar por incobrable" subtitulo={`${deudor.nombre} · saldo ${pesos(deudor.saldo)}`} icono={<Ban className="h-4 w-4" />}>
      <div className="space-y-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-300">El deudor sale de la agenda y queda en el informe del cliente como incobrable, con el motivo.</p>
        <div className="flex flex-wrap gap-1.5">
          {MOTIVOS_INCOBRABLE.map((m) => (
            <button key={m} type="button" className="chip" aria-pressed={motivo === m} data-active={motivo === m} onClick={() => setMotivo(m)}>{m}</button>
          ))}
        </div>
        <Campo rotulo="Motivo">
          <textarea className={claseCampo} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Elegí uno de arriba o escribilo" />
        </Campo>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={alCerrar}>Cancelar</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={marcar} disabled={cambiar.isPending}>{cambiar.isPending ? 'Guardando…' : 'Dar por incobrable'}</button>
        </div>
      </div>
    </Ventana>
  )
}
