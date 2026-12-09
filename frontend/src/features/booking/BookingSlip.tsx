import type { ReactNode } from 'react'

import { SHEET_HEADING } from '../../components/sheetStyles'
import { CheckIcon } from '../../components/icons'

export type SlipVariant = 'picker' | 'confirm' | 'success'

// "La ficha de cita": tres renglones (Servicio, Día, Hora) como una ficha de papel. Un renglón
// sin elegir muestra los puntos guía; al elegir, se "escribe en tinta" sobre él. Es la misma
// ficha en las tres pantallas: se va rellenando (picker), se revisa (confirm) y queda sellada
// (success).
export function BookingSlip({
  variant,
  service,
  serviceAction,
  day,
  time,
  deviceTime,
  className = '',
  children,
}: {
  variant: SlipVariant
  service: { name: string; meta: string } | null // meta: "45 min · $25.000"
  serviceAction?: ReactNode // p. ej. el enlace "Cambiar"
  day: string | null // "Martes 15 de diciembre"
  time: string | null // "10:30" o "10:30 – 11:15"
  deviceTime?: string | null // "16:30": la misma hora en el reloj del visitante
  className?: string
  children?: ReactNode // acciones al pie
}) {
  return (
    <section
      aria-labelledby={`slip-${variant}`}
      className={`rounded-panel border border-line bg-surface px-5 pt-5 pb-5 sm:pt-6 ${className}`}
    >
      {variant === 'success' ? (
        <h2
          id={`slip-${variant}`}
          className="inline-flex items-center gap-1.5 font-sans text-sm font-bold tracking-[0.08em] text-ok uppercase"
        >
          <CheckIcon className="size-5" />
          Confirmada
        </h2>
      ) : (
        <h2 id={`slip-${variant}`} className={SHEET_HEADING}>
          Tu cita
        </h2>
      )}

      <dl className="mt-2">
        <SlipRow label="Servicio" empty={!service}>
          {service && (
            // En móvil el enlace va debajo del nombre: en 320 px, tres columnas dejarían nombre y
            // precio partidos en dos líneas cada uno.
            <div className="flex flex-col items-start gap-0.5 sm:flex-row sm:justify-between sm:gap-3">
              <div className="min-w-0">
                <p className="font-semibold [overflow-wrap:anywhere]">{service.name}</p>
                <p className="text-sm text-muted tabular-nums">{service.meta}</p>
              </div>
              {serviceAction}
            </div>
          )}
        </SlipRow>
        <SlipRow label="Día" empty={!day}>
          {day && <p className="font-semibold">{day}</p>}
        </SlipRow>
        <SlipRow label="Hora" empty={!time}>
          {time && (
            <>
              {/* Con el selector de horas a la vista (picker) el resaltador ya marca la hora elegida
                  allí: DESIGN.md pide un solo elemento resaltado por pantalla. */}
              <p>
                <span
                  className={`inline-block font-bold tabular-nums ${
                    variant === 'picker'
                      ? ''
                      : 'rounded-control border border-highlight-edge bg-highlight-soft px-2 py-0.5'
                  }`}
                >
                  {time}
                </span>
              </p>
              {deviceTime && <p className="mt-1.5 text-sm text-muted tabular-nums">En tu reloj: {deviceTime}</p>}
            </>
          )}
        </SlipRow>
      </dl>

      {children && <div className="mt-4">{children}</div>}
    </section>
  )
}

export function SlipRow({ label, empty, children }: { label: string; empty: boolean; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-3 border-t border-line py-3.5 first:border-t-0">
      <dt className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{label}</dt>
      <dd>
        {empty ? (
          <>
            <span aria-hidden="true" className="block h-5 border-b-2 border-dotted border-field/50" />
            <span className="sr-only">Sin elegir</span>
          </>
        ) : (
          children
        )}
      </dd>
    </div>
  )
}
