import { useEffect, useState } from 'react'

import { Button } from '../../components/Button'
import { formatMonthYear } from '../booking/format'
import { JustBooked } from './JustBooked'
import { API_LIMIT, groupByMonth, type BookingView } from './view'

const PAGE_SIZE = 10
// El foco por programa no muestra anillo (regla global de [tabindex='-1']); aquí sí hace falta,
// para ver dónde cayó tras "Ver más". Inset: la hoja recorta (overflow-hidden) lo que sobresale.
const FOCUS_RING = 'focus:outline-2 focus:outline-solid focus:outline-tinta focus:-outline-offset-2'

// Historial como libro de cuentas: filas agrupadas por mes, de la más reciente a la más antigua.
// Se muestran 10 y "Ver más" revela otras 10 de las que ya llegaron (no hay otra petición).
export function HistoryLedger({ bookings, justBooked }: { bookings: BookingView[]; justBooked?: number }) {
  const [shown, setShown] = useState(PAGE_SIZE)
  const [focusTarget, setFocusTarget] = useState<string | null>(null)

  // Al revelar más filas el foco pasa a la primera nueva (o al título de su mes, si abre uno
  // nuevo): si no, quien navega con teclado o lector de pantalla se queda en un botón que
  // acaba de desaparecer.
  useEffect(() => {
    if (focusTarget !== null) document.getElementById(focusTarget)?.focus()
  }, [focusTarget])

  const visible = bookings.slice(0, shown)
  const hasMore = shown < bookings.length

  function showMore() {
    const first = bookings[shown]
    const opensMonth = first.day.slice(0, 7) !== bookings[shown - 1].day.slice(0, 7)
    setFocusTarget(opensMonth ? `month-${first.day.slice(0, 7)}` : `booking-${first.id}`)
    setShown(shown + PAGE_SIZE)
  }

  return (
    <div>
      {groupByMonth(visible).map((group) => (
        <section key={group.key} aria-labelledby={`month-${group.key}`} className="mt-3">
          <h3
            id={`month-${group.key}`}
            tabIndex={-1}
            className={`bg-paper px-5 py-1.5 text-sm font-bold ${FOCUS_RING}`}
          >
            {formatMonthYear(group.first)}
          </h3>
          <ol>
            {group.items.map((view) => (
              <LedgerRow key={view.id} view={view} isJustBooked={view.id === justBooked} />
            ))}
          </ol>
        </section>
      ))}
      <div className="px-5 pt-3 pb-4">
        {hasMore ? (
          <Button variant="secondary" className="w-full" onClick={showMore}>
            Ver más citas anteriores
          </Button>
        ) : (
          bookings.length >= API_LIMIT && (
            <p className="text-sm text-muted">Mostramos tus {API_LIMIT} citas más recientes.</p>
          )
        )}
      </div>
    </div>
  )
}

function LedgerRow({ view, isJustBooked }: { view: BookingView; isJustBooked: boolean }) {
  const struck = view.cancelled ? 'text-taken line-through' : ''
  return (
    <li
      id={`booking-${view.id}`}
      tabIndex={-1}
      className={`grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-line px-5 py-3 last:border-b-0 ${FOCUS_RING}`}
    >
      <span aria-hidden="true" className="leading-none tabular-nums">
        <span className="block text-lg font-bold">{view.stub.day}</span>
        <span className="block text-xs font-semibold text-muted uppercase">{view.stub.weekday}</span>
      </span>
      <div className="min-w-0">
        {view.cancelled && <span className="sr-only">Cita cancelada. </span>}
        <span className="sr-only">{view.dayLong}. </span>
        <p className={`font-semibold [overflow-wrap:anywhere] ${struck}`}>{view.serviceName}</p>
        <p className="text-sm text-muted tabular-nums">
          <span aria-hidden="true">
            <span className="whitespace-nowrap">{view.duration}</span> · <span className="whitespace-nowrap">{view.price}</span>
          </span>
          <span className="sr-only">
            {view.durationSpoken}, {view.priceSpoken}
          </span>
        </p>
        {/* Bajo el nombre y no en su propia columna: a 320 px una columna más aprieta el nombre. */}
        {view.cancelled && (
          <span aria-hidden="true" className="mt-0.5 block text-[0.6875rem] font-bold tracking-[0.1em] text-taken">
            CANCELADA
          </span>
        )}
        {isJustBooked && <JustBooked className="mt-0.5" />}
      </div>
      <div className="text-right">
        <time dateTime={view.startsAt} className={`font-medium tabular-nums ${struck}`}>
          {view.start}
        </time>
      </div>
    </li>
  )
}
