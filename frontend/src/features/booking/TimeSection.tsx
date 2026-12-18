import { useRef, type ReactNode } from 'react'

import { Button } from '../../components/Button'
import { FormAlert } from '../../components/FormAlert'
import { Loadable } from '../../components/Loadable'
import { Notice } from '../../components/Notice'
import { QueryError } from '../../components/QueryError'
import { InfoIcon } from '../../components/icons'
import { SHEET_HEADING } from '../../components/sheetStyles'
import { ApiError } from '../../lib/api'
import { useZoneError } from '../../lib/useZoneError'
import { deviceClockDiffers, timezoneLabel } from '../business/format'
import { formatDayLong, formatDayShort, groupByPartOfDay, type SlotItem } from './format'
import { SlotPicker, SlotPickerSkeleton } from './SlotPicker'
import type { useAvailability } from './useAvailability'

// Hoja "Hora": las horas libres del día elegido, con todos sus estados (carga, error, día
// lleno, día que ya no se puede reservar, hora perdida por un 409).
export function TimeSection({
  serviceId,
  day,
  timezone,
  availability,
  items,
  shown,
  selected,
  shiftBreaks,
  lost,
  notice,
  label = 'Hora',
  nextOpenDay,
  onSelectTime,
  onSelectDay,
  onPickDefaultDay,
}: {
  serviceId: number
  day: string
  timezone: string // zona del negocio (la de la respuesta si ya llegó)
  availability: ReturnType<typeof useAvailability>
  items: SlotItem[] // horas libres
  shown: SlotItem[] // horas libres + la perdida (tachada), en orden
  selected: string | null
  shiftBreaks: string[]
  lost: string | undefined // hora perdida que llega en el estado de navegación
  label?: string // título de la hoja y del grupo (al reprogramar: "Nueva hora")
  notice?: ReactNode // aviso propio (al reprogramar); sustituye al de "hora perdida"
  nextOpenDay: string | undefined
  onSelectTime: (time: string) => void
  onSelectDay: (day: string) => void
  onPickDefaultDay: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const zone = useZoneError(availability, heading, () => availability.refetch(), `${serviceId}|${day}`)
  // 422: la página se dejó abierta y el día ya pasó (o se salió del rango). Reintentar no sirve.
  const dayRejected = zone.error instanceof ApiError && zone.error.status === 422
  const lostShown = shown.some((item) => item.taken)

  // Al volver de confirmar con una hora perdida, Layout lleva el foco a este título (en vez de
  // al h1) gracias a data-autofocus: así se oye por qué la hora ya no está.
  const autofocus = lost ? '' : undefined

  // Al reprogramar, la hora de la propia cita se ve pero no cuenta como libre.
  const others = shown.some((item) => item.current) ? 'otras ' : ''

  const status = !availability.data
    ? ''
    : items.length > 0
      ? `${items.length} ${items.length === 1 ? 'hora libre' : 'horas libres'} el ${formatDayLong(day)}.`
      : `No quedan ${others}horas libres el ${formatDayLong(day)}.`

  return (
    <section aria-labelledby="time-heading" className="border-t border-line">
      <h2
        id="time-heading"
        ref={heading}
        tabIndex={-1}
        data-autofocus={autofocus}
        className={`${SHEET_HEADING} px-5 pt-5 sm:px-8 sm:pt-6`}
      >
        {label}
      </h2>
      <div className="px-5 pt-3 pb-5 sm:px-8">
        {deviceClockDiffers(timezone, new Date(`${day}T12:00:00Z`)) && (
          <p className="mb-4 flex items-start gap-1.5 text-sm text-muted">
            <InfoIcon className="mt-0.5 size-4 shrink-0 text-tinta" />
            <span>Las horas están en la zona del negocio ({timezoneLabel(timezone)}).</span>
          </p>
        )}
        {notice ??
          (lost && lostShown && <Notice className="mb-4">Las {lost} ya no están libres. Elige otra hora.</Notice>)}
        {dayRejected && zone.error ? (
          <div className="grid justify-items-start gap-3">
            <FormAlert message={zone.error.message} />
            <Button variant="secondary" onClick={onPickDefaultDay}>
              Elegir otro día
            </Button>
          </div>
        ) : zone.error ? (
          <QueryError
            title="No pudimos cargar las horas libres."
            message={zone.error.message}
            retrying={zone.retrying}
            onRetry={zone.retry}
          />
        ) : (
          <Loadable
            pending={availability.isPending}
            label="Cargando las horas libres…"
            skeleton={<SlotPickerSkeleton />}
          >
            {availability.data &&
              (!shown.some((item) => !item.current) ? (
                <div className="grid justify-items-start gap-3">
                  <p>No quedan {others}horas libres el {formatDayShort(day)}.</p>
                  {nextOpenDay && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        onSelectDay(nextOpenDay)
                        // El botón desaparece al cambiar de día: el foco pasa al título.
                        heading.current?.focus()
                      }}
                    >
                      Ver el {formatDayShort(nextOpenDay)}
                    </Button>
                  )}
                </div>
              ) : (
                <SlotPicker
                  groups={groupByPartOfDay(shown)}
                  selected={selected}
                  shiftBreaks={shiftBreaks}
                  label={label}
                  onSelect={onSelectTime}
                />
              ))}
          </Loadable>
        )}
        {/* Anuncio para lectores de pantalla al terminar de cargar. */}
        <p role="status" className="sr-only">
          {status}
        </p>
      </div>
    </section>
  )
}
