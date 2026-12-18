import type { RefObject } from 'react'
import { Link } from 'react-router'

import { Loadable } from '../../components/Loadable'
import { QueryError } from '../../components/QueryError'
import { buttonClasses } from '../../components/buttonStyles'
import { SHEET_HEADING } from '../../components/sheetStyles'
import type { useZoneError } from '../../lib/useZoneError'
import { DayStrip, DayStripSkeleton } from './DayStrip'
import { weekPageTargets } from './format'
import type { BookingCalendar } from './useBookingCalendar'

// Hoja "Día": una semana con botones para pasar de semana. El fondo lateral es más estrecho
// (px-1) para que las 7 celdas quepan con ≥ 40 px de ancho a 320 px.
export function DaySection({
  calendar,
  day,
  zone,
  headingRef,
  currentDay,
  label = 'Día',
  onSelect,
}: {
  calendar: BookingCalendar | null
  day: string | null
  zone: ReturnType<typeof useZoneError>
  headingRef: RefObject<HTMLHeadingElement | null>
  currentDay?: string // al reprogramar: el día de la cita
  label?: string // título de la hoja y del grupo (al reprogramar: "Nuevo día")
  onSelect: (day: string) => void
}) {
  const targets = calendar && day ? weekPageTargets(day, calendar.openDays) : null

  return (
    <section aria-labelledby="day-heading" className="border-t border-line">
      <h2
        id="day-heading"
        ref={headingRef}
        tabIndex={-1}
        className={`${SHEET_HEADING} px-5 pt-5 sm:px-8 sm:pt-6`}
      >
        {label}
      </h2>
      <div className="px-1 pt-3 pb-5 sm:px-8">
        {zone.error ? (
          <div className="px-4 sm:px-0">
            <QueryError
              title="No pudimos cargar el horario."
              message={zone.error.message}
              retrying={zone.retrying}
              onRetry={zone.retry}
            />
          </div>
        ) : (
          <Loadable pending={!calendar} label="Cargando el horario…" skeleton={<DayStripSkeleton />}>
            {calendar &&
              (calendar.hasHours && day && targets ? (
                <DayStrip
                  selected={day}
                  today={calendar.today}
                  lastDay={calendar.lastDay}
                  openWeekdays={calendar.openWeekdays}
                  currentDay={currentDay}
                  label={label}
                  previous={targets.previous}
                  next={targets.next}
                  onSelect={onSelect}
                />
              ) : (
                <div className="grid justify-items-start gap-3 px-4 sm:px-0">
                  <p>El negocio aún no ha publicado su horario, así que todavía no se puede reservar.</p>
                  <Link to="/" className={buttonClasses('secondary')}>
                    Ver los servicios
                  </Link>
                </div>
              ))}
          </Loadable>
        )}
      </div>
    </section>
  )
}
