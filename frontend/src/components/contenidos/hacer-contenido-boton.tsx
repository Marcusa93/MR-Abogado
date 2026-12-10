import { Megaphone } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAccesoEditorial } from '@/hooks/use-editorial'

// En una actuación del expediente: lleva a Contenidos › Crear con la actuación elegida para contarla sin datos de
// nadie y armar una pieza (components/contenidos/desde-un-caso.tsx).
export function HacerContenidoBoton({ movementId }: { movementId: string }) {
  const { data: acceso } = useAccesoEditorial()
  const navigate = useNavigate()
  if (!acceso) return null
  return (
    <button type="button"
      onClick={(e) => { e.stopPropagation(); navigate(`/contenidos?tab=crear&actuacion=${movementId}`) }}
      className="p-1 rounded text-cyan-500/70 hover:text-cyan-400 hover:bg-cyan-500/10 transition-colors"
      title="Hacer un contenido para redes con este caso, sin datos de nadie" aria-label="Hacer un contenido con esta actuación">
      <Megaphone className="h-3.5 w-3.5" />
    </button>
  )
}
