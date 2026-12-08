import { ChevronRightIcon, ClockIcon } from '../../components/icons'
import { Skeleton } from '../../components/Skeleton'
import { formatDuration, formatDurationSpoken, formatPrice, formatPriceSpoken } from '../services/format'
import { ServiceListEmpty } from '../services/ServiceList'
import type { Service } from '../services/types'

// La carta de servicios, pero cada línea es un botón: mismos puntos guía y precio que en la
// portada, con una flecha que dice "esto avanza". Elegir uno no envía ningún formulario: solo
// cambia la URL (?servicio=ID), por eso es un botón y no un radio.
export function ServicePicker({
  services,
  currency,
  onPick,
}: {
  services: Service[]
  currency?: string
  onPick: (serviceId: number) => void
}) {
  if (services.length === 0) {
    return (
      <div className="pt-4 pb-2">
        <ServiceListEmpty />
      </div>
    )
  }

  return (
    <ul className="mt-3 pb-2">
      {services.map((service) => (
        <li key={service.id} className="border-t border-line first:border-t-0">
          <button
            type="button"
            onClick={() => onPick(service.id)}
            className="grid min-h-11 w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-paper sm:px-8"
          >
            <span className="grid gap-1.5">
              <span className="flex items-end gap-2">
                <span className="min-w-0 text-lg leading-snug font-bold [overflow-wrap:anywhere]">
                  {service.name}
                </span>
                <span
                  aria-hidden="true"
                  className="mb-[0.4em] min-w-6 flex-1 border-b-2 border-dotted border-field/50"
                />
                <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">
                  <span aria-hidden="true">{formatPrice(service.price, currency)}</span>
                  <span className="sr-only">, {formatPriceSpoken(service.price, currency)}</span>
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-muted tabular-nums">
                <ClockIcon className="size-4 shrink-0" />
                <span aria-hidden="true">{formatDuration(service.duration_minutes)}</span>
                <span className="sr-only">, duración: {formatDurationSpoken(service.duration_minutes)}</span>
              </span>
            </span>
            <ChevronRightIcon className="size-5 shrink-0 text-tinta" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function ServicePickerSkeleton() {
  return (
    <div className="mt-3 pb-2">
      {[0, 1, 2].map((row) => (
        <div key={row} className="grid gap-2 border-t border-line px-5 py-4 first:border-t-0 sm:px-8">
          <div className="flex items-end justify-between gap-4">
            <Skeleton className="h-6 w-44 max-w-[60%]" />
            <Skeleton className="h-6 w-16" />
          </div>
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
    </div>
  )
}
