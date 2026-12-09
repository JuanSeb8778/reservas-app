import { CheckIcon } from '../../components/icons'

// Marca de la cita que se acaba de reservar (llega desde "Cita apartada"). Verde con icono y
// texto: nunca solo el color.
export function JustBooked({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-semibold text-ok ${className}`}>
      <CheckIcon className="size-4" />
      Recién apartada
    </span>
  )
}
