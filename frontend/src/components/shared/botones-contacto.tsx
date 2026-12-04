// Llamar, WhatsApp y mail con un toque (consulta, contactos). WhatsApp abre el chat sin texto: lo escribe quien manda.
import { Mail, MessageCircle, Phone } from 'lucide-react'
import { enlaceLlamar, enlaceWhatsApp } from '@/lib/utils/telefono'
import { cn } from '@/lib/utils'

export function BotonesContacto({ telefono, email, className }: {
  telefono?: string | null
  email?: string | null
  className?: string
}) {
  const tel = telefono?.trim()
  const mail = email?.trim()
  if (!tel && !mail) return null
  const btn = 'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors'
  return (
    <div className={cn('flex flex-wrap gap-2', className)} onClick={(e) => e.stopPropagation()}>
      {tel && (
        <a href={enlaceLlamar(tel)} className={cn(btn, 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/5')}>
          <Phone className="h-3.5 w-3.5" /> Llamar
        </a>
      )}
      {tel && (
        <a href={enlaceWhatsApp(tel)} target="_blank" rel="noopener noreferrer" className={cn(btn, 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300')}>
          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
        </a>
      )}
      {mail && (
        <a href={`mailto:${mail}`} className={cn(btn, 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/5')}>
          <Mail className="h-3.5 w-3.5" /> Mail
        </a>
      )}
    </div>
  )
}
