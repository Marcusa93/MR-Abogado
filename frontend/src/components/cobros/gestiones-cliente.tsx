// Pestaña «Gestiones» de la ficha del cliente: todo lo que el estudio hace por él (llamadas, trámites, reuniones),
// aunque no quede en un expediente, más sus carteras de cobranza si las tiene.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { HandCoins, MessageSquarePlus } from 'lucide-react'
import { calcularKpis, pesos } from '@/lib/cobros/calculos'
import { useCarteras, useDeudores, useGestiones } from '@/hooks/use-cobros'
import { LineaTiempo } from './linea-tiempo'
import { Tarjeta } from './tablero'
import { DialogoGestion } from './dialogos'

export function GestionesCliente({ clienteId }: { clienteId: string }) {
  const { data: gestiones = [], isLoading } = useGestiones({ clienteId, limite: 300 })
  const { data: carteras = [] } = useCarteras()
  const { data: deudores = [] } = useDeudores(null)
  const [abierta, setAbierta] = useState(false)
  const propias = carteras.filter((c) => c.cliente_id === clienteId)

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Tarjeta className="lg:col-span-2" titulo="Gestiones realizadas" detalle="Llamadas, mensajes, trámites y reuniones, con quién las hizo"
        acciones={<button type="button" className="btn btn-primary btn-sm" onClick={() => setAbierta(true)}><MessageSquarePlus className="h-4 w-4" /> Registrar</button>}>
        {isLoading ? <p className="py-6 text-center text-xs text-zinc-500">Cargando…</p>
          : <LineaTiempo gestiones={gestiones} mostrarDeudor vacio="Todavía no hay gestiones. Registrá cada llamada o trámite para que quede trazado." />}
      </Tarjeta>
      <Tarjeta titulo="Cobranza" detalle="Carteras de deudores de este cliente" icono={HandCoins}>
        {propias.length === 0 ? (
          <p className="text-xs text-zinc-500">No tiene carteras de cobranza. Se crean desde <Link to="/cobros" className="dashboard-link">Cobros</Link>.</p>
        ) : (
          <ul className="space-y-2">
            {propias.map((c) => {
              const k = calcularKpis(deudores.filter((d) => d.cartera_id === c.id))
              return (
                <li key={c.id}>
                  <Link to={`/cobros?cartera=${c.id}`} className="block rounded-xl border border-zinc-100 p-3 hover:border-[#577c8e]/40 dark:border-white/[0.07]">
                    <p className="text-sm font-semibold">{c.nombre}</p>
                    <p className="text-xs text-zinc-500">{k.deudores} deudores · recuperado {pesos(k.recuperado)} · en gestión {pesos(k.saldoActivo)}</p>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </Tarjeta>
      <DialogoGestion abierta={abierta} alCerrar={() => setAbierta(false)} clienteId={clienteId} titulo="Registrar gestión del cliente" />
    </div>
  )
}
