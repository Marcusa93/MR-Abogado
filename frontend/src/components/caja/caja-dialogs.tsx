import { useState, useEffect } from 'react'
import { SelectorExpediente, SelectorCliente, useExpedienteOpcion, useClienteOpcion, type ExpedienteOpcion, type ClienteOpcion } from '@/components/caja/selectores'
import { X, Loader2, Plus, AlertTriangle } from 'lucide-react'
import {
  useCreateGasto, useUpdateGasto, useCreateIngreso, useUpdateIngreso,
  useCreateAbono, useUpdateAbono, useCreateGastoFijo, useUpdateGastoFijo, useAbonos,
  useGastosFijos, useSocios, usePersonasEstudio, useMovimientoVinculado, useSincronizarVinculoSocio,
  useGuardarMovimientoSocio, usePuedeAdministrarCaja, useGuardarCambioMoneda, type SentidoCambio,
  GASTO_CATEGORIAS, INGRESO_TIPOS, CATEGORIAS_CON_BENEFICIARIO, gastoFijoVigente,
  type MonedaCaja, type Gasto, type Ingreso, type GastoFijo, type GastoFijoPendiente,
  type MovimientoSocio, type TipoMovimientoSocio, type AbonoMensual, type PagoPendiente,
} from '@/hooks/use-caja'
import { useAuth } from '@/hooks/use-auth'
import { toast } from '@/stores/toast-store'
import { hoyISO } from '@/lib/utils/date-helpers'
import { ARANCEL_VERBAL } from '@/hooks/use-consultas'

// ─── Helpers compartidos ─────────────────────────────────────────────────────

const fmt = (n: number, moneda: MonedaCaja = 'ARS') => {
  const formatter = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
  return `${moneda === 'USD' ? 'US$ ' : '$ '}${formatter.format(n)}`
}

export { fmt }

export const inputCls = 'w-full rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-500/40 focus:outline-none focus:ring-1 focus:ring-cyan-500/20'

// ─── Shell + helpers del formulario ─────────────────────────────────────────

export function DialogShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#10161d] shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
          <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
          <button onClick={onClose} className="rounded p-1 text-zinc-500 hover:text-zinc-200">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  )
}

export function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-medium">{label}</label>
      {children}
    </div>
  )
}

// ─── Selectores de caja ──────────────────────────────────────────────────────

const GRUPOS_CATEGORIA = ['Causas', 'Estudio', 'Personas', 'Otro'] as const

export function SelectorCategoria({ value, onChange, vacio }: { value: string; onChange: (v: string) => void; vacio?: boolean }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} className={inputCls} required>
      {vacio && <option value="" disabled>— elegí una categoría —</option>}
      {GRUPOS_CATEGORIA.map(g => (
        <optgroup key={g} label={g}>
          {GASTO_CATEGORIAS.filter(c => c.grupo === g).map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </optgroup>
      ))}
    </select>
  )
}

/** A quién del estudio se le pagó (abogados y personal; los socios no: lo suyo son retiros). */
export function SelectorPersona({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data: personas = [] } = usePersonasEstudio()
  const { data: socios = [] } = useSocios()
  const esSocio = new Set(socios.map(s => s.socio_id))
  const candidatas = personas.filter(p => !esSocio.has(p.id))
  const activas = candidatas.filter(p => p.activo)
  const inactivas = candidatas.filter(p => !p.activo)
  return (
    <select value={value} onChange={e => onChange(e.target.value)} className={inputCls}>
      <option value="">— sin indicar —</option>
      <optgroup label="En el estudio">
        {activas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
      </optgroup>
      {inactivas.length > 0 && (
        <optgroup label="Ya no están">
          {inactivas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </optgroup>
      )}
    </select>
  )
}

/** De quién es la plata: '' = la caja del estudio; si no, el socio. */
function SelectorSocioPlata({ value, onChange, opcionCaja, sufijo }: { value: string; onChange: (v: string) => void; opcionCaja: string; sufijo: string }) {
  const { data: socios = [] } = useSocios()
  return (
    <select value={value} onChange={e => onChange(e.target.value)} className={inputCls}>
      <option value="">{opcionCaja}</option>
      {socios.filter(s => s.activo).map(s => <option key={s.socio_id} value={s.socio_id}>{s.nombre} {sufijo}</option>)}
    </select>
  )
}

// ─── DialogGasto ─────────────────────────────────────────────────────────────

const CATEGORIAS_JUDICIALES = new Set(['timbrado', 'tasas_bonos', 'oficios', 'pericia', 'cedulas', 'cartas_documento'])

export function DialogGasto({ onClose, initial }: { onClose: () => void; initial?: Gasto }) {
  const { user } = useAuth()
  const createGasto = useCreateGasto()
  const updateGasto = useUpdateGasto()
  const sincronizar = useSincronizarVinculoSocio()
  const { data: fijos = [] } = useGastosFijos()
  const isEditing = Boolean(initial)
  const [fecha, setFecha] = useState(initial?.fecha ?? hoyISO())
  const [monto, setMonto] = useState(initial ? String(initial.monto) : '')
  const [moneda, setMoneda] = useState<MonedaCaja>(initial?.moneda ?? 'ARS')
  const [categoria, setCategoria] = useState<string>(initial?.categoria ?? '')
  const [descripcion, setDescripcion] = useState(initial?.descripcion ?? '')
  const [recuperable, setRecuperable] = useState(initial?.recuperable ?? false)
  const [gastoFijoId, setGastoFijoId] = useState(initial?.gasto_fijo_id ?? '')
  const [beneficiarioId, setBeneficiarioId] = useState(initial?.beneficiario_id ?? '')
  const [pagadoPor, setPagadoPor] = useState('')
  const [expediente, setExpediente] = useState<ExpedienteOpcion | null>(null)
  const { data: expInicial } = useExpedienteOpcion(initial?.expediente_id)
  const { data: aporteInicial } = useMovimientoVinculado('gasto_id', initial?.id)
  const [cargados, setCargados] = useState({ exp: false, aporte: false })
  useEffect(() => {
    if (!cargados.exp && expInicial) { setExpediente(expInicial); setCargados(v => ({ ...v, exp: true })) }
    if (!cargados.aporte && aporteInicial) { setPagadoPor(aporteInicial.socio_id); setCargados(v => ({ ...v, aporte: true })) }
  }, [expInicial, aporteInicial, cargados])

  const hoy = new Date()
  const fijosElegibles = fijos.filter(f => f.id === gastoFijoId || gastoFijoVigente(f, hoy.getFullYear(), hoy.getMonth() + 1))

  const elegirFijo = (id: string) => {
    setGastoFijoId(id)
    const f = fijos.find(x => x.id === id)
    if (!f) return
    setCategoria(f.categoria)
    setMoneda(f.moneda)
    if (!monto) setMonto(String(f.monto))
    if (!descripcion.trim()) setDescripcion(f.descripcion)
    if (f.beneficiario_id && !beneficiarioId) setBeneficiarioId(f.beneficiario_id)
  }

  const esJudicial = CATEGORIAS_JUDICIALES.has(categoria)
  const pideBeneficiario = CATEGORIAS_CON_BENEFICIARIO.has(categoria) || Boolean(beneficiarioId)
  const mostrarAlertaExpediente = (esJudicial || recuperable) && !expediente

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!monto) return
    if (!categoria) return toast.error('Elegí una categoría')
    const n = parseFloat(monto)
    if (!isFinite(n) || n <= 0) return toast.error('Monto inválido')
    if (!user?.id) return
    const datos = {
      fecha, monto: n, moneda, categoria,
      expediente_id: expediente?.id ?? null,
      descripcion: descripcion || null, recuperable,
      gasto_fijo_id: gastoFijoId || null,
      beneficiario_id: pideBeneficiario ? (beneficiarioId || null) : null,
    }
    try {
      let id = initial?.id
      if (isEditing && initial) {
        await updateGasto.mutateAsync({ id: initial.id, ...datos })
      } else {
        id = await createGasto.mutateAsync({ ...datos, comprobante_path: null, cargado_por: user.id })
      }
      if (id && (pagadoPor || aporteInicial)) {
        await sincronizar.mutateAsync({
          campo: 'gasto_id', id, socio_id: pagadoPor || null,
          fecha, monto: n, moneda, descripcion: descripcion || null, cargado_por: user.id,
        })
      }
      toast.success(isEditing ? 'Gasto actualizado' : 'Gasto registrado')
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar')
    }
  }

  const isPending = createGasto.isPending || updateGasto.isPending || sincronizar.isPending

  return (
    <DialogShell title={isEditing ? 'Editar gasto' : 'Nuevo gasto'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {fijosElegibles.length > 0 && (
          <FormRow label="¿Es un gasto fijo? (opcional)">
            <select value={gastoFijoId} onChange={e => elegirFijo(e.target.value)} className={inputCls}>
              <option value="">— no —</option>
              {fijosElegibles.map(f => <option key={f.id} value={f.id}>{f.descripcion} · {fmt(Number(f.monto), f.moneda)}</option>)}
            </select>
          </FormRow>
        )}
        <FormRow label="Fecha"><input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={inputCls} required /></FormRow>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <FormRow label="Monto"><input type="number" step="0.01" min="0" value={monto} onChange={e => setMonto(e.target.value)} className={inputCls} placeholder="0" required autoFocus /></FormRow>
          </div>
          <FormRow label="Moneda">
            <select value={moneda} onChange={e => setMoneda(e.target.value as MonedaCaja)} className={inputCls}>
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
          </FormRow>
        </div>
        <FormRow label="Categoría">
          <SelectorCategoria value={categoria} onChange={setCategoria} vacio />
        </FormRow>
        {pideBeneficiario && (
          <FormRow label="¿A quién se le pagó?">
            <SelectorPersona value={beneficiarioId} onChange={setBeneficiarioId} />
            <p className="mt-0.5 text-[11px] text-zinc-500">Lo que se llevan Marco y Facundo Castillo no es un gasto: es un retiro (pestaña Socios).</p>
          </FormRow>
        )}
        <FormRow label={esJudicial ? 'Expediente' : 'Expediente (opcional)'}>
          <SelectorExpediente value={expediente} onChange={setExpediente} />
        </FormRow>
        {mostrarAlertaExpediente && (
          <p className="flex items-start gap-1.5 text-[11px] text-amber-400/90">
            <AlertTriangle className="h-3 w-3 mt-px shrink-0" />
            {recuperable
              ? 'Vinculalo a un expediente para que se le cargue al cliente en su cuenta corriente.'
              : 'Este tipo de gasto suele pertenecer a una causa. ¿Corresponde a algún expediente?'}
          </p>
        )}
        <FormRow label="Descripción (opcional)">
          <input type="text" value={descripcion} onChange={e => setDescripcion(e.target.value)} className={inputCls} placeholder="Ej: cédula a Marcheton" />
        </FormRow>
        <FormRow label="¿Quién lo pagó?">
          <SelectorSocioPlata value={pagadoPor} onChange={setPagadoPor} opcionCaja="La caja del estudio" sufijo="(de su bolsillo)" />
          {pagadoPor && <p className="mt-0.5 text-[11px] text-zinc-500">Se le suma como aporte en su cuenta de socio.</p>}
        </FormRow>
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input type="checkbox" checked={recuperable} onChange={e => setRecuperable(e.target.checked)} className="rounded border-white/10 bg-white/5" />
          El cliente paga este gasto
        </label>
        <button type="submit" disabled={isPending} className="w-full rounded-md bg-rose-500/15 px-3 py-2 text-sm font-medium text-rose-300 hover:bg-rose-500/25 disabled:opacity-50 flex items-center justify-center gap-2">
          {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {isEditing ? 'Guardar cambios' : 'Registrar gasto'}
        </button>
      </form>
    </DialogShell>
  )
}

// ─── DialogIngreso ────────────────────────────────────────────────────────────

const TIPO_HINTS: Record<string, string> = {
  honorario_expediente: 'Pago de honorarios por una causa activa. Vinculá el expediente.',
  anticipo:             'Adelanto a cuenta de honorarios. Indicá el cliente o el expediente.',
  consulta:             'Cobro por consulta puntual, sin expediente asociado.',
  pacto_quota_litis:    'Porcentaje de condena obtenida. Vinculá el expediente.',
  otro:                 'Ingreso que no encaja en las categorías anteriores.',
}

const TIPOS_CON_EXPEDIENTE = new Set(['honorario_expediente', 'anticipo', 'pacto_quota_litis'])

export function DialogIngreso({ onClose, initial }: { onClose: () => void; initial?: Ingreso }) {
  const { user } = useAuth()
  const createIngreso = useCreateIngreso()
  const updateIngreso = useUpdateIngreso()
  const sincronizar = useSincronizarVinculoSocio()
  const { data: abonos = [] } = useAbonos()
  const isEditing = Boolean(initial)
  const [seLoQuedo, setSeLoQuedo] = useState('')
  const [vincularAbono, setVincularAbono] = useState<boolean | null>(null)
  const { data: retiroInicial } = useMovimientoVinculado('ingreso_id', initial?.id)
  const [retiroCargado, setRetiroCargado] = useState(false)
  useEffect(() => {
    if (!retiroCargado && retiroInicial) { setSeLoQuedo(retiroInicial.socio_id); setRetiroCargado(true) }
  }, [retiroInicial, retiroCargado])
  const [fecha, setFecha] = useState(initial?.fecha ?? hoyISO())
  const [monto, setMonto] = useState(initial ? String(initial.monto) : '')
  const [moneda, setMoneda] = useState<MonedaCaja>(initial?.moneda ?? 'ARS')
  const [tipo, setTipo] = useState(initial?.tipo ?? 'honorario_expediente')
  const [cliente, setCliente] = useState<ClienteOpcion | null>(null)
  const [expediente, setExpediente] = useState<ExpedienteOpcion | null>(null)
  const [descripcion, setDescripcion] = useState(initial?.descripcion ?? '')

  const { data: cliInicial } = useClienteOpcion(initial?.cliente_id)
  const { data: expInicial } = useExpedienteOpcion((initial as { expediente_id?: string | null } | undefined)?.expediente_id)
  const [iniciales, setIniciales] = useState({ cli: false, exp: false })
  useEffect(() => {
    if (!iniciales.cli && cliInicial) { setCliente(cliInicial); setIniciales((v) => ({ ...v, cli: true })) }
    if (!iniciales.exp && expInicial) { setExpediente(expInicial); setIniciales((v) => ({ ...v, exp: true })) }
  }, [cliInicial, expInicial, iniciales])

  const elegirExpediente = (e: ExpedienteOpcion | null) => {
    setExpediente(e)
    if (e?.cliente_id && !cliente) setCliente({ id: e.cliente_id, label: e.cliente_label ?? 'Cliente del expediente' })
  }

  const necesitaExpediente = TIPOS_CON_EXPEDIENTE.has(tipo)
  const abonoDelCliente = !isEditing && cliente ? abonos.find(a => a.cliente_id === cliente.id && a.activo) : undefined
  const vinculaAbono = vincularAbono ?? /abono|mensual/i.test(descripcion)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!monto) return
    const n = parseFloat(monto)
    if (!isFinite(n) || n <= 0) return toast.error('Monto inválido')
    if (!user?.id) return
    try {
      let id = initial?.id
      if (isEditing && initial) {
        await updateIngreso.mutateAsync({
          id: initial.id, fecha, monto: n, moneda, tipo,
          cliente_id: cliente?.id ?? null,
          expediente_id: expediente?.id ?? null,
          descripcion: descripcion || null,
        })
      } else {
        const esAbono = Boolean(abonoDelCliente && vinculaAbono)
        id = await createIngreso.mutateAsync({
          fecha, monto: n, moneda, tipo: esAbono ? 'abono_mensual' : tipo, categoria: null,
          cliente_id: cliente?.id ?? null,
          expediente_id: expediente?.id ?? null,
          abono_id: esAbono ? abonoDelCliente!.id : null,
          periodo_year: esAbono ? Number(fecha.slice(0, 4)) : null,
          periodo_month: esAbono ? Number(fecha.slice(5, 7)) : null,
          descripcion: descripcion || null,
          comprobante_path: null, cargado_por: user.id,
        })
      }
      if (id && (seLoQuedo || retiroInicial)) {
        await sincronizar.mutateAsync({
          campo: 'ingreso_id', id, socio_id: seLoQuedo || null,
          fecha, monto: n, moneda, descripcion: descripcion ? `Cobro: ${descripcion}` : 'Cobro que se quedó', cargado_por: user.id,
        })
      }
      toast.success(isEditing ? 'Ingreso actualizado' : 'Ingreso registrado')
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar')
    }
  }

  const isPending = createIngreso.isPending || updateIngreso.isPending || sincronizar.isPending

  return (
    <DialogShell title={isEditing ? 'Editar ingreso' : 'Nuevo ingreso'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <FormRow label="Fecha"><input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={inputCls} required /></FormRow>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <FormRow label="Monto"><input type="number" step="0.01" min="0" value={monto} onChange={e => setMonto(e.target.value)} className={inputCls} placeholder="0" required autoFocus /></FormRow>
          </div>
          <FormRow label="Moneda">
            <select value={moneda} onChange={e => setMoneda(e.target.value as MonedaCaja)} className={inputCls}>
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
          </FormRow>
        </div>
        <div className="space-y-1">
          <FormRow label="Tipo">
            <select value={tipo} onChange={e => setTipo(e.target.value)} className={inputCls}>
              {(isEditing ? INGRESO_TIPOS : INGRESO_TIPOS.filter(t => t.value !== 'abono_mensual')).map(t => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </FormRow>
          {TIPO_HINTS[tipo] && (
            <p className="text-[11px] text-zinc-500">{TIPO_HINTS[tipo]}</p>
          )}
        </div>
        <FormRow label="Expediente (opcional)">
          <SelectorExpediente value={expediente} onChange={elegirExpediente} clienteId={cliente?.id} />
          {necesitaExpediente && !expediente && (
            <p className="mt-0.5 flex items-start gap-1.5 text-[11px] text-amber-400/90">
              <AlertTriangle className="h-3 w-3 mt-px shrink-0" />
              Vincular el expediente facilita el seguimiento financiero del caso.
            </p>
          )}
        </FormRow>
        <FormRow label="Cliente (opcional)">
          <SelectorCliente value={cliente} onChange={setCliente} permitirCrear />
        </FormRow>
        {!cliente && !expediente && tipo !== 'consulta' && tipo !== 'otro' && (
          <p className="flex items-start gap-1.5 text-[11px] text-amber-400/80">
            <AlertTriangle className="h-3 w-3 mt-px shrink-0" />
            Sin cliente ni expediente, este pago no entra en ninguna cuenta corriente.
          </p>
        )}
        <FormRow label="Descripción (opcional)">
          <input type="text" value={descripcion} onChange={e => setDescripcion(e.target.value)} className={inputCls} placeholder="Ej: anticipo escrito apelación" />
          {/\bcambi|cotizaci/i.test(descripcion) && (
            <p className="mt-0.5 flex items-start gap-1.5 text-[11px] text-amber-400/90">
              <AlertTriangle className="h-3 w-3 mt-px shrink-0" />
              Si son dólares de la caja que se cambiaron a pesos, no es un ingreso: registralo como “Cambio de moneda” (pestaña Socios). Si no, los dólares quedan contados dos veces.
            </p>
          )}
        </FormRow>
        {abonoDelCliente && (
          <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={vinculaAbono} onChange={e => setVincularAbono(e.target.checked)} className="mt-0.5 rounded border-white/10 bg-white/5" />
            <span>Es el abono mensual de {MESES_NOMBRE[Number(fecha.slice(5, 7)) - 1]} ({fmt(Number(abonoDelCliente.monto), abonoDelCliente.moneda)}): queda como cobrado en la cobranza del mes</span>
          </label>
        )}
        <FormRow label="¿Dónde quedó la plata?">
          <SelectorSocioPlata value={seLoQuedo} onChange={setSeLoQuedo} opcionCaja="En la caja del estudio" sufijo="se la quedó" />
          {seLoQuedo && <p className="mt-0.5 text-[11px] text-zinc-500">El cobro suma al resultado del estudio y se le anota como retiro.</p>}
        </FormRow>
        <button type="submit" disabled={isPending} className="w-full rounded-md bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 flex items-center justify-center gap-2">
          {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {isEditing ? 'Guardar cambios' : 'Registrar ingreso'}
        </button>
      </form>
    </DialogShell>
  )
}

// ─── DialogAbono ──────────────────────────────────────────────────────────────

const MESES_NOMBRE = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

export function DialogAbono({ onClose, initial }: { onClose: () => void; initial?: AbonoMensual }) {
  const { user } = useAuth()
  const createAbono = useCreateAbono()
  const updateAbono = useUpdateAbono()
  const isEditing = Boolean(initial)
  const [cliente, setCliente] = useState<ClienteOpcion | null>(
    initial ? { id: initial.cliente_id, label: initial.cliente_label ?? 'Cliente' } : null)
  const [monto, setMonto] = useState(initial ? String(Number(initial.monto)) : String(ARANCEL_VERBAL))
  const [moneda, setMoneda] = useState<MonedaCaja>(initial?.moneda ?? 'ARS')
  const [diaDeCobro, setDiaDeCobro] = useState(initial?.dia_de_cobro ?? 10)
  const [fechaInicio, setFechaInicio] = useState(initial?.fecha_inicio ?? hoyISO())
  const [fechaFin, setFechaFin] = useState(initial?.fecha_fin ?? '')
  const [activo, setActivo] = useState(initial?.activo ?? true)
  const [notas, setNotas] = useState(initial?.notas ?? '')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id) return
    if (!cliente) return toast.error('Elegí el cliente')
    const n = parseFloat(monto)
    if (!isFinite(n) || n <= 0) return toast.error('Monto inválido')
    if (diaDeCobro < 1 || diaDeCobro > 28) return toast.error('Día de cobro entre 1 y 28')
    const datos = {
      cliente_id: cliente.id, monto: n, moneda, dia_de_cobro: diaDeCobro,
      fecha_inicio: fechaInicio, fecha_fin: fechaFin || null, notas: notas || null,
    }
    try {
      if (isEditing && initial) {
        await updateAbono.mutateAsync({ id: initial.id, ...datos, activo })
        toast.success('Abono actualizado')
      } else {
        await createAbono.mutateAsync({ ...datos, activo: true, created_by: user.id })
        toast.success('Abono creado')
      }
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar')
    }
  }

  const isPending = createAbono.isPending || updateAbono.isPending

  return (
    <DialogShell title={isEditing ? 'Editar abono mensual' : 'Nuevo abono mensual'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <FormRow label="Cliente">
          <SelectorCliente value={cliente} onChange={setCliente} permitirCrear />
        </FormRow>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <FormRow label="Monto mensual"><input type="number" step="0.01" min="0" value={monto} onChange={e => setMonto(e.target.value)} className={inputCls} placeholder="0" required /></FormRow>
          </div>
          <FormRow label="Moneda">
            <select value={moneda} onChange={e => setMoneda(e.target.value as MonedaCaja)} className={inputCls}>
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
          </FormRow>
        </div>
        {!isEditing && <p className="-mt-1 text-[11px] text-zinc-500">Sugerido: una consulta verbal ({fmt(ARANCEL_VERBAL)}).</p>}
        <div className="grid grid-cols-3 gap-2">
          <FormRow label="Día de cobro">
            <input type="number" min="1" max="28" value={diaDeCobro} onChange={e => setDiaDeCobro(parseInt(e.target.value) || 1)} className={inputCls} required />
          </FormRow>
          <FormRow label="Desde">
            <input type="date" value={fechaInicio} onChange={e => setFechaInicio(e.target.value)} className={inputCls} required />
          </FormRow>
          <FormRow label="Hasta (opc.)">
            <input type="date" value={fechaFin} onChange={e => setFechaFin(e.target.value)} className={inputCls} />
          </FormRow>
        </div>
        <FormRow label="Notas (opcional)">
          <input type="text" value={notas} onChange={e => setNotas(e.target.value)} className={inputCls} placeholder="Ej: incluye 3 consultas mensuales" />
        </FormRow>
        {isEditing && (
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} className="rounded border-white/10 bg-white/5" />
            Activo (aparece en la cobranza del mes)
          </label>
        )}
        <button type="submit" disabled={isPending} className="w-full rounded-md bg-cyan-500/15 px-3 py-2 text-sm font-medium text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50 flex items-center justify-center gap-2">
          {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {isEditing ? 'Guardar cambios' : 'Crear abono'}
        </button>
      </form>
    </DialogShell>
  )
}

// ─── DialogCobrarAbono ───────────────────────────────────────────────────────
// "Cobré" con el monto y el mes reales (se paga septiembre en octubre, o con aumento).

export function DialogCobrarAbono({ pago, onClose }: { pago: PagoPendiente; onClose: () => void }) {
  const { user } = useAuth()
  const createIngreso = useCreateIngreso()
  const updateAbono = useUpdateAbono()
  const sincronizar = useSincronizarVinculoSocio()
  const esAdmin = usePuedeAdministrarCaja()
  const hoy = new Date()
  const [fecha, setFecha] = useState(hoyISO())
  const [monto, setMonto] = useState(String(Number(pago.monto)))
  const [periodo, setPeriodo] = useState(`${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`)
  const [seLoQuedo, setSeLoQuedo] = useState('')
  const [actualizar, setActualizar] = useState(true)
  const n = parseFloat(monto)
  const cambio = isFinite(n) && n > 0 && n !== Number(pago.monto)
  const opcionesPeriodo = [-2, -1, 0, 1].map((d) => {
    const f = new Date(hoy.getFullYear(), hoy.getMonth() + d, 1)
    return { valor: `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`, label: `${MESES_NOMBRE[f.getMonth()]} ${f.getFullYear()}` }
  })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id) return
    if (!isFinite(n) || n <= 0) return toast.error('Monto inválido')
    const [py, pm] = periodo.split('-').map(Number) as [number, number]
    try {
      const id = await createIngreso.mutateAsync({
        fecha, monto: n, moneda: pago.moneda, tipo: 'abono_mensual', categoria: null,
        cliente_id: pago.cliente_id, expediente_id: null, abono_id: pago.abono_id,
        periodo_year: py, periodo_month: pm,
        descripcion: `Abono mensual — ${MESES_NOMBRE[pm - 1]} ${py}`,
        comprobante_path: null, cargado_por: user.id,
      })
      if (seLoQuedo) {
        await sincronizar.mutateAsync({
          campo: 'ingreso_id', id, socio_id: seLoQuedo, fecha, monto: n, moneda: pago.moneda,
          descripcion: `Cobro: abono de ${pago.cliente_label}`, cargado_por: user.id,
        })
      }
      if (esAdmin && cambio && actualizar) await updateAbono.mutateAsync({ id: pago.abono_id, monto: n })
      toast.success(`Cobro registrado: ${pago.cliente_label}`)
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo registrar')
    }
  }

  const isPending = createIngreso.isPending || updateAbono.isPending || sincronizar.isPending

  return (
    <DialogShell title={`Cobro de ${pago.cliente_label}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <FormRow label="Fecha de cobro"><input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={inputCls} required /></FormRow>
          <FormRow label={`Monto (${pago.moneda})`}><input type="number" step="0.01" min="0" value={monto} onChange={e => setMonto(e.target.value)} className={inputCls} required autoFocus /></FormRow>
        </div>
        <FormRow label="Mes que paga">
          <select value={periodo} onChange={e => setPeriodo(e.target.value)} className={inputCls}>
            {opcionesPeriodo.map(o => <option key={o.valor} value={o.valor}>{o.label}</option>)}
          </select>
        </FormRow>
        {cambio && esAdmin && (
          <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={actualizar} onChange={e => setActualizar(e.target.checked)} className="mt-0.5 rounded border-white/10 bg-white/5" />
            <span>Dejar {fmt(n, pago.moneda)} como monto del abono de ahora en más (antes {fmt(Number(pago.monto), pago.moneda)})</span>
          </label>
        )}
        <FormRow label="¿Dónde quedó la plata?">
          <SelectorSocioPlata value={seLoQuedo} onChange={setSeLoQuedo} opcionCaja="En la caja del estudio" sufijo="se la quedó" />
        </FormRow>
        <button type="submit" disabled={isPending} className="w-full rounded-md bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 flex items-center justify-center gap-2">
          {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Registrar cobro
        </button>
      </form>
    </DialogShell>
  )
}

// ─── DialogGastoFijo ──────────────────────────────────────────────────────────

export function DialogGastoFijo({ onClose, initial }: { onClose: () => void; initial?: GastoFijo }) {
  const { user } = useAuth()
  const createGastoFijo = useCreateGastoFijo()
  const updateGastoFijo = useUpdateGastoFijo()
  const isEditing = Boolean(initial)

  const [descripcion, setDescripcion] = useState(initial?.descripcion ?? '')
  const compartidoInicial = Boolean(initial && initial.monto_total && Number(initial.porcentaje_estudio) < 100)
  const [compartido, setCompartido] = useState(compartidoInicial)
  const [compartidoCon, setCompartidoCon] = useState(initial?.compartido_con ?? 'BruCa')
  const [porcentaje, setPorcentaje] = useState(String(compartidoInicial ? Number(initial!.porcentaje_estudio) : 50))
  // Con gasto compartido, el campo de monto es el total de la factura
  const [monto, setMonto] = useState(initial ? String(compartidoInicial ? initial.monto_total : initial.monto) : '')
  const [moneda, setMoneda] = useState<MonedaCaja>(initial?.moneda ?? 'ARS')
  const [categoria, setCategoria] = useState(initial?.categoria ?? 'otro')
  const [fechaInicio, setFechaInicio] = useState(initial?.fecha_inicio ?? hoyISO())
  const [fechaFin, setFechaFin] = useState(initial?.fecha_fin ?? '')
  const [notas, setNotas] = useState(initial?.notas ?? '')
  const [beneficiarioId, setBeneficiarioId] = useState(initial?.beneficiario_id ?? '')
  const [activo, setActivo] = useState(initial?.activo ?? true)
  const [pagadoPor, setPagadoPor] = useState(initial?.pagado_por ?? '')
  const [automatico, setAutomatico] = useState(initial?.automatico ?? false)
  const pideBeneficiario = CATEGORIAS_CON_BENEFICIARIO.has(categoria) || Boolean(beneficiarioId)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = parseFloat(monto)
    if (!isFinite(n) || n <= 0) return toast.error('Monto inválido')
    if (!descripcion.trim()) return toast.error('Ingresá una descripción')
    const pct = parseFloat(porcentaje)
    if (compartido && (!isFinite(pct) || pct <= 0 || pct >= 100)) return toast.error('El porcentaje del estudio va entre 1 y 99')
    const reparto = compartido
      ? { monto: Math.round(n * pct) / 100, monto_total: n, porcentaje_estudio: pct, compartido_con: compartidoCon.trim() || null }
      : { monto: n, monto_total: null, porcentaje_estudio: 100, compartido_con: null }
    try {
      if (isEditing && initial) {
        await updateGastoFijo.mutateAsync({
          id: initial.id,
          descripcion: descripcion.trim(),
          ...reparto, moneda, categoria,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin || null,
          notas: notas || null,
          activo,
          pagado_por: pagadoPor || null,
          automatico,
          beneficiario_id: pideBeneficiario ? (beneficiarioId || null) : null,
        })
        toast.success('Gasto fijo actualizado')
      } else {
        if (!user?.id) return
        await createGastoFijo.mutateAsync({
          descripcion: descripcion.trim(),
          ...reparto, moneda, categoria,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin || null,
          pagado_por: pagadoPor || null,
          automatico,
          activo: true,
          notas: notas || null,
          beneficiario_id: pideBeneficiario ? (beneficiarioId || null) : null,
          created_by: user.id,
        })
        toast.success('Gasto fijo creado')
      }
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar')
    }
  }

  const isPending = createGastoFijo.isPending || updateGastoFijo.isPending

  return (
    <DialogShell title={isEditing ? 'Editar gasto fijo' : 'Nuevo gasto fijo'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <FormRow label="Descripción">
          <input
            type="text" value={descripcion} onChange={e => setDescripcion(e.target.value)}
            className={inputCls} placeholder="Ej: Alquiler + expensas" required autoFocus
          />
        </FormRow>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <FormRow label={compartido ? 'Total de la factura' : 'Monto'}>
              <input
                type="number" step="0.01" min="0" value={monto}
                onChange={e => setMonto(e.target.value)} className={inputCls} placeholder="0" required
              />
            </FormRow>
          </div>
          <FormRow label="Moneda">
            <select value={moneda} onChange={e => setMoneda(e.target.value as MonedaCaja)} className={inputCls}>
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
          </FormRow>
        </div>
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input type="checkbox" checked={compartido} onChange={e => setCompartido(e.target.checked)} className="rounded border-white/10 bg-white/5" />
          Se comparte con otra oficina (el estudio paga una parte)
        </label>
        {compartido && (
          <div className="grid grid-cols-2 gap-2 rounded-md border border-white/10 bg-white/[0.02] p-2.5">
            <FormRow label="Con quién">
              <input type="text" value={compartidoCon} onChange={e => setCompartidoCon(e.target.value)} className={inputCls} placeholder="BruCa" />
            </FormRow>
            <FormRow label="El estudio paga (%)">
              <input type="number" min="1" max="99" step="0.01" value={porcentaje} onChange={e => setPorcentaje(e.target.value)} className={inputCls} />
            </FormRow>
            {parseFloat(monto) > 0 && parseFloat(porcentaje) > 0 && (
              <p className="col-span-2 text-[11px] text-zinc-400">
                El estudio paga <span className="font-semibold text-zinc-100">{fmt(Math.round(parseFloat(monto) * parseFloat(porcentaje)) / 100, moneda)}</span> por mes; es lo que se registra.
              </p>
            )}
          </div>
        )}
        <FormRow label="Categoría">
          <SelectorCategoria value={categoria} onChange={setCategoria} />
        </FormRow>
        {pideBeneficiario && (
          <FormRow label="¿A quién se le paga?">
            <SelectorPersona value={beneficiarioId} onChange={setBeneficiarioId} />
          </FormRow>
        )}
        <div className="grid grid-cols-2 gap-2">
          <FormRow label="Vigente desde">
            <input type="date" value={fechaInicio} onChange={e => setFechaInicio(e.target.value)} className={inputCls} required />
          </FormRow>
          <FormRow label="Hasta (opcional)">
            <input type="date" value={fechaFin} onChange={e => setFechaFin(e.target.value)} className={inputCls} />
          </FormRow>
        </div>
        <FormRow label="¿Quién lo paga?">
          <SelectorSocioPlata value={pagadoPor} onChange={setPagadoPor} opcionCaja="La caja del estudio" sufijo="(de su bolsillo)" />
          {pagadoPor && <p className="mt-0.5 text-[11px] text-zinc-500">Cada vez que se registra, se le anota como aporte a su favor.</p>}
        </FormRow>
        <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
          <input type="checkbox" checked={automatico} onChange={e => setAutomatico(e.target.checked)} className="mt-0.5 rounded border-white/10 bg-white/5" />
          <span>Se registra solo cada mes (débito o tarjeta), el día {Math.min(Number(fechaInicio.slice(8, 10)) || 1, 28)} según “Vigente desde”</span>
        </label>
        <FormRow label="Notas (opcional)">
          <input type="text" value={notas} onChange={e => setNotas(e.target.value)} className={inputCls} placeholder="Ej: incluye expensas" />
        </FormRow>
        {isEditing && (
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} className="rounded border-white/10 bg-white/5" />
            Activo (aparece cada mes para registrarlo)
          </label>
        )}
        <button
          type="submit" disabled={isPending}
          className="w-full rounded-md bg-orange-500/15 px-3 py-2 text-sm font-medium text-orange-300 hover:bg-orange-500/25 disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {isEditing ? 'Guardar cambios' : 'Crear gasto fijo'}
        </button>
      </form>
    </DialogShell>
  )
}

// ─── DialogRegistrarFijo ─────────────────────────────────────────────────────
// Registra el gasto fijo del mes con el monto real (el alquiler sube, la luz varía) y, si cambió,
// permite dejar ese monto como el nuevo del gasto fijo.

export function DialogRegistrarFijo({ fijo, onClose }: { fijo: GastoFijoPendiente; onClose: () => void }) {
  const { user } = useAuth()
  const createGasto = useCreateGasto()
  const updateGastoFijo = useUpdateGastoFijo()
  const sincronizar = useSincronizarVinculoSocio()
  const esAdmin = usePuedeAdministrarCaja()
  const pct = Number(fijo.porcentaje_estudio)
  const compartido = Boolean(fijo.monto_total) && pct < 100
  const base = compartido ? Number(fijo.monto_total) : Number(fijo.monto)
  const [fecha, setFecha] = useState(hoyISO())
  // Con gasto compartido se carga el total de la factura y se registra la parte del estudio
  const [monto, setMonto] = useState(String(base))
  const [descripcion, setDescripcion] = useState(fijo.descripcion)
  const [pagadoPor, setPagadoPor] = useState(fijo.pagado_por ?? '')
  const [actualizarFijo, setActualizarFijo] = useState(true)
  const n = parseFloat(monto)
  const parte = compartido ? Math.round(n * pct) / 100 : n
  const cambio = isFinite(n) && n > 0 && n !== base
  const fmtPct = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(pct)
  const descripcionFinal = () => {
    const d = descripcion || fijo.descripcion
    return compartido ? `${d} — ${fmtPct} % de ${fmt(n, fijo.moneda)}${fijo.compartido_con ? ` (el resto, ${fijo.compartido_con})` : ''}` : d
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id) return
    if (!isFinite(n) || n <= 0) return toast.error('Monto inválido')
    try {
      const id = await createGasto.mutateAsync({
        fecha, monto: parte, moneda: fijo.moneda, categoria: fijo.categoria,
        expediente_id: null, gasto_fijo_id: fijo.gasto_fijo_id, beneficiario_id: fijo.beneficiario_id,
        descripcion: descripcionFinal(), comprobante_path: null, recuperable: false,
        cargado_por: user.id,
      })
      if (pagadoPor) {
        await sincronizar.mutateAsync({
          campo: 'gasto_id', id, socio_id: pagadoPor, fecha, monto: parte, moneda: fijo.moneda,
          descripcion: descripcionFinal(), cargado_por: user.id,
        })
      }
      if (esAdmin && cambio && actualizarFijo) {
        await updateGastoFijo.mutateAsync(compartido
          ? { id: fijo.gasto_fijo_id, monto_total: n, monto: parte }
          : { id: fijo.gasto_fijo_id, monto: n })
      }
      toast.success(`Registrado: ${fijo.descripcion}`)
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo registrar')
    }
  }

  const isPending = createGasto.isPending || updateGastoFijo.isPending || sincronizar.isPending

  return (
    <DialogShell title={`Registrar ${fijo.descripcion}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <FormRow label="Fecha de pago"><input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={inputCls} required /></FormRow>
          <FormRow label={compartido ? `Total de la factura (${fijo.moneda})` : `Monto (${fijo.moneda})`}>
            <input type="number" step="0.01" min="0" value={monto} onChange={e => setMonto(e.target.value)} className={inputCls} required autoFocus />
          </FormRow>
        </div>
        {compartido && isFinite(n) && n > 0 && (
          <p className="text-[11px] text-zinc-400">
            Se registra la parte del estudio: <span className="font-semibold text-zinc-100">{fmt(parte, fijo.moneda)}</span> ({fmtPct} %{fijo.compartido_con ? `; el resto lo paga ${fijo.compartido_con}` : ''}).
          </p>
        )}
        {cambio && esAdmin && (
          <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={actualizarFijo} onChange={e => setActualizarFijo(e.target.checked)} className="mt-0.5 rounded border-white/10 bg-white/5" />
            <span>Usar {fmt(n, fijo.moneda)} como {compartido ? 'total' : 'monto'} del gasto fijo de ahora en más (antes {fmt(base, fijo.moneda)})</span>
          </label>
        )}
        {cambio && !esAdmin && (
          <p className="text-[11px] text-zinc-500">El monto del gasto fijo no cambia: eso lo actualiza Marco.</p>
        )}
        <FormRow label="Descripción">
          <input type="text" value={descripcion} onChange={e => setDescripcion(e.target.value)} className={inputCls} />
        </FormRow>
        <FormRow label="¿Quién lo pagó?">
          <SelectorSocioPlata value={pagadoPor} onChange={setPagadoPor} opcionCaja="La caja del estudio" sufijo="(de su bolsillo)" />
        </FormRow>
        <button type="submit" disabled={isPending} className="w-full rounded-md bg-orange-500/15 px-3 py-2 text-sm font-medium text-orange-300 hover:bg-orange-500/25 disabled:opacity-50 flex items-center justify-center gap-2">
          {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Registrar
        </button>
      </form>
    </DialogShell>
  )
}

// ─── DialogMovimientoSocio ───────────────────────────────────────────────────

export function DialogMovimientoSocio({ onClose, initial, tipoInicial = 'retiro' }: {
  onClose: () => void
  initial?: MovimientoSocio
  tipoInicial?: TipoMovimientoSocio
}) {
  const { user } = useAuth()
  const guardar = useGuardarMovimientoSocio()
  const { data: socios = [] } = useSocios()
  const isEditing = Boolean(initial)
  const [tipo, setTipo] = useState<TipoMovimientoSocio>(initial?.tipo ?? tipoInicial)
  const [socioId, setSocioId] = useState(initial?.socio_id ?? '')
  const [fecha, setFecha] = useState(initial?.fecha ?? hoyISO())
  const [monto, setMonto] = useState(initial ? String(initial.monto) : '')
  const [moneda, setMoneda] = useState<MonedaCaja>(initial?.moneda ?? 'ARS')
  const [descripcion, setDescripcion] = useState(initial?.descripcion ?? '')
  const vinculado = initial?.gasto_id ? 'un gasto' : initial?.ingreso_id ? 'un cobro' : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id) return
    if (!socioId) return toast.error('Elegí el socio')
    const n = parseFloat(monto)
    if (!isFinite(n) || n <= 0) return toast.error('Monto inválido')
    try {
      await guardar.mutateAsync({
        id: initial?.id, cargado_por: user.id,
        socio_id: socioId, tipo, fecha, monto: n, moneda, descripcion: descripcion || null,
      })
      toast.success(tipo === 'retiro' ? 'Retiro registrado' : 'Aporte registrado')
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar')
    }
  }

  return (
    <DialogShell title={isEditing ? 'Editar movimiento de socio' : tipo === 'retiro' ? 'Nuevo retiro' : 'Nuevo aporte'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="segmented w-full" role="group" aria-label="Tipo">
          {(['retiro', 'aporte'] as const).map(t => (
            <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)} className="flex-1 text-xs font-semibold">
              {t === 'retiro' ? 'Retiro' : 'Aporte'}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">
          {tipo === 'retiro'
            ? 'Plata del estudio que se lleva el socio. No es un gasto: se descuenta de su parte.'
            : 'Plata que pone el socio (o un gasto del estudio que pagó de su bolsillo). Se suma a su parte.'}
        </p>
        <FormRow label="Socio">
          <select value={socioId} onChange={e => setSocioId(e.target.value)} className={inputCls} required>
            <option value="" disabled>— elegí —</option>
            {socios.filter(s => s.activo || s.socio_id === socioId).map(s => <option key={s.socio_id} value={s.socio_id}>{s.nombre}</option>)}
          </select>
        </FormRow>
        <FormRow label="Fecha"><input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={inputCls} required /></FormRow>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <FormRow label="Monto"><input type="number" step="0.01" min="0" value={monto} onChange={e => setMonto(e.target.value)} className={inputCls} placeholder="0" required /></FormRow>
          </div>
          <FormRow label="Moneda">
            <select value={moneda} onChange={e => setMoneda(e.target.value as MonedaCaja)} className={inputCls}>
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
          </FormRow>
        </div>
        <FormRow label="Descripción (opcional)">
          <input type="text" value={descripcion} onChange={e => setDescripcion(e.target.value)} className={inputCls} placeholder="Ej: retiro de noviembre" />
        </FormRow>
        {vinculado && (
          <p className="flex items-start gap-1.5 text-[11px] text-amber-400/90">
            <AlertTriangle className="h-3 w-3 mt-px shrink-0" />
            Está atado a {vinculado}: si cambiás el monto acá, revisá también {vinculado === 'un gasto' ? 'el gasto' : 'el cobro'}.
          </p>
        )}
        <button type="submit" disabled={guardar.isPending} className="w-full rounded-md bg-cyan-500/15 px-3 py-2 text-sm font-medium text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50 flex items-center justify-center gap-2">
          {guardar.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {isEditing ? 'Guardar cambios' : tipo === 'retiro' ? 'Registrar retiro' : 'Registrar aporte'}
        </button>
      </form>
    </DialogShell>
  )
}

// ─── DialogCambioMoneda ──────────────────────────────────────────────────────

export function DialogCambioMoneda({ onClose }: { onClose: () => void }) {
  const { user } = useAuth()
  const guardar = useGuardarCambioMoneda()
  const [sentido, setSentido] = useState<SentidoCambio>('usd_a_ars')
  const [fecha, setFecha] = useState(hoyISO())
  const [usd, setUsd] = useState('')
  const [ars, setArs] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const nUsd = parseFloat(usd), nArs = parseFloat(ars)
  const cotizacion = nUsd > 0 && nArs > 0 ? Math.round(nArs / nUsd) : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id) return
    if (!(nUsd > 0) || !(nArs > 0)) return toast.error('Completá los dos montos')
    try {
      await guardar.mutateAsync({ cargado_por: user.id, fecha, sentido, monto_usd: nUsd, monto_ars: nArs, descripcion: descripcion || null })
      toast.success('Cambio registrado')
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar')
    }
  }

  const campoUsd = (
    <FormRow label={sentido === 'usd_a_ars' ? 'Dólares que salieron' : 'Dólares que entraron'}>
      <input type="number" step="0.01" min="0" value={usd} onChange={e => setUsd(e.target.value)} className={inputCls} placeholder="US$" required />
    </FormRow>
  )
  const campoArs = (
    <FormRow label={sentido === 'usd_a_ars' ? 'Pesos que entraron' : 'Pesos que salieron'}>
      <input type="number" step="0.01" min="0" value={ars} onChange={e => setArs(e.target.value)} className={inputCls} placeholder="$" required />
    </FormRow>
  )

  return (
    <DialogShell title="Cambio de moneda" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="segmented w-full" role="group" aria-label="Sentido">
          {(['usd_a_ars', 'ars_a_usd'] as const).map(t => (
            <button key={t} type="button" aria-pressed={sentido === t} onClick={() => setSentido(t)} className="flex-1 text-xs font-semibold">
              {t === 'usd_a_ars' ? 'Vendimos dólares' : 'Compramos dólares'}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">No es un ingreso ni un gasto: la plata de la caja pasa de una moneda a la otra.</p>
        <FormRow label="Fecha"><input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={inputCls} required /></FormRow>
        <div className="grid grid-cols-2 gap-2">
          {sentido === 'usd_a_ars' ? <>{campoUsd}{campoArs}</> : <>{campoArs}{campoUsd}</>}
        </div>
        {cotizacion && <p className="text-[11px] text-zinc-400">Cotización: {fmt(cotizacion)} por dólar.</p>}
        <FormRow label="Descripción (opcional)">
          <input type="text" value={descripcion} onChange={e => setDescripcion(e.target.value)} className={inputCls} placeholder="Ej: cambio en la financiera" />
        </FormRow>
        <button type="submit" disabled={guardar.isPending} className="w-full rounded-md bg-sky-500/15 px-3 py-2 text-sm font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50 flex items-center justify-center gap-2">
          {guardar.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Registrar cambio
        </button>
      </form>
    </DialogShell>
  )
}

// ─── Loader ───────────────────────────────────────────────────────────────────

export function Loader() {
  return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
    </div>
  )
}
