import { Link } from 'react-router'

import { buttonClasses } from '../../components/buttonStyles'
import { capitalize } from '../business/format'
import { PICKER_PATH } from '../booking/params'
import { SlipRow } from '../booking/BookingSlip'
import { formatDeviceClock } from '../booking/format'
import { BookingActions } from './BookingActions'
import { CancelPanel } from './CancelBooking'
import { JustBooked } from './JustBooked'
import type { CancelFlow } from './useCancelFlow'
import { API_LIMIT, UPCOMING_CAP, slipTiming, type BookingView } from './view'

const PAD = 'px-5 sm:px-8'

// Próximas citas: la primera es la "ficha de cita" completa (como la de la reserva) y las demás
// son filas compactas con su fecha a modo de hoja de calendario.
export function UpcomingList({
  bookings,
  daysToNext,
  inProgress,
  showDeviceClock,
  justBooked,
  rescheduled,
  cancel,
  now,
}: {
  bookings: BookingView[]
  daysToNext: number
  inProgress: boolean
  showDeviceClock: boolean
  justBooked?: number
  rescheduled?: number
  cancel: CancelFlow
  now: Date
}) {
  const [next, ...others] = bookings
  return (
    <>
      <ol>
        <li>
          <NextSlip
            view={next}
            timing={slipTiming(daysToNext, inProgress)}
            showDeviceClock={showDeviceClock}
            tag={tagOf(next.id, justBooked, rescheduled)}
            cancel={cancel}
            now={now}
          />
        </li>
        {others.map((view) => (
          <CompactRow
            key={view.id}
            view={view}
            tag={tagOf(view.id, justBooked, rescheduled)}
            cancel={cancel}
            now={now}
          />
        ))}
      </ol>
      <div className={`${PAD} pt-2 pb-5 sm:pb-8`}>
        {bookings.length >= API_LIMIT && (
          <p className="mb-4 text-sm text-muted">Mostramos tus {API_LIMIT} próximas citas.</p>
        )}
        {bookings.length >= UPCOMING_CAP ? (
          <p className="text-sm text-muted">
            Tienes {bookings.length} citas por venir y el máximo es {UPCOMING_CAP}. Para reservar otra,
            cancela alguna.
          </p>
        ) : (
          <Link to={PICKER_PATH} className={buttonClasses('primary', 'w-full sm:w-auto')}>
            Reservar otra cita
          </Link>
        )}
      </div>
    </>
  )
}

// Marca de la cita recién creada o recién movida.
function tagOf(id: number, justBooked?: number, rescheduled?: number) {
  if (id === justBooked) return 'Recién apartada'
  if (id === rescheduled) return 'Recién reprogramada'
  return null
}

function NextSlip({
  view,
  timing,
  showDeviceClock,
  tag,
  cancel,
  now,
}: {
  view: BookingView
  timing: string | null
  showDeviceClock: boolean
  tag: string | null
  cancel: CancelFlow
  now: Date
}) {
  return (
    <article aria-labelledby={`booking-${view.id}-title`} className={`${PAD} pt-1 pb-4`}>
      {/* El título "Próxima cita" solo existe para lectores de pantalla (estructura h2 > h3): a
          la vista, justo debajo de "Próximas" sería un rótulo repetido. */}
      <h3 id={`booking-${view.id}-title`} className="sr-only">
        Próxima cita
      </h3>
      {(timing || tag) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          {timing && (
            <p className="font-sans text-sm font-bold tracking-[0.08em] text-ink uppercase">{timing}</p>
          )}
          {tag && <JustBooked label={tag} />}
        </div>
      )}
      <dl className="mt-1">
        <SlipRow label="Servicio" empty={false}>
          <p className="font-semibold [overflow-wrap:anywhere]">{view.serviceName}</p>
          <p className="text-sm text-muted tabular-nums">
            <span aria-hidden="true">
              <span className="whitespace-nowrap">{view.duration}</span> · <span className="whitespace-nowrap">{view.price}</span>
            </span>
            <span className="sr-only">
              {view.durationSpoken}, {view.priceSpoken}
            </span>
          </p>
        </SlipRow>
        <SlipRow label="Día" empty={false}>
          <p className="font-semibold">
            <time dateTime={view.day}>{capitalize(view.dayLong)}</time>
          </p>
        </SlipRow>
        <SlipRow label="Hora" empty={false}>
          <p>
            <span
              aria-hidden="true"
              className="inline-block rounded-control border border-highlight-edge bg-highlight-soft px-2 py-0.5 font-bold tabular-nums"
            >
              {view.range}
            </span>
            <time dateTime={view.startsAt} className="sr-only">
              de {view.start} a {view.end}
            </time>
          </p>
          {showDeviceClock && (
            <p className="mt-1.5 text-sm text-muted tabular-nums">
              En tu reloj: {formatDeviceClock(view.startsAt, view.day)}
            </p>
          )}
        </SlipRow>
      </dl>
      {/* Pie de la ficha. Al pedir cancelar, el pie se convierte en el panel de confirmación. */}
      {cancel.openId === view.id ? (
        <CancelPanel view={view} flow={cancel} layout="slip" />
      ) : (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line pt-3">
          <p className="text-sm text-muted">Apartada el {view.bookedOn}</p>
          <BookingActions view={view} flow={cancel} now={now} />
        </div>
      )}
    </article>
  )
}

function CompactRow({
  view,
  tag,
  cancel,
  now,
}: {
  view: BookingView
  tag: string | null
  cancel: CancelFlow
  now: Date
}) {
  return (
    <li className={`${PAD} grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-x-4 gap-y-1 border-t border-line pt-4 pb-2`}>
      {/* Hoja de calendario decorativa: el texto completo va para lectores de pantalla. */}
      <div
        aria-hidden="true"
        className="grid justify-items-center rounded-control border border-line bg-paper py-1.5 leading-none"
      >
        <span className="text-xs font-semibold tracking-wide text-muted uppercase">{view.stub.weekday}</span>
        <span className="mt-1 text-2xl font-bold tabular-nums">{view.stub.day}</span>
        <span className="mt-0.5 text-xs font-semibold text-muted uppercase">{view.stub.month}</span>
      </div>
      <div className="min-w-0">
        <p className="sr-only">
          {view.dayLong}, de {view.start} a {view.end}
        </p>
        <p className="font-semibold [overflow-wrap:anywhere]">{view.serviceName}</p>
        <p aria-hidden="true" className="text-sm font-medium tabular-nums">
          {view.range}
        </p>
        <p className="text-sm text-muted tabular-nums">
          <span aria-hidden="true">
            <span className="whitespace-nowrap">{view.duration}</span> · <span className="whitespace-nowrap">{view.price}</span>
          </span>
          <span className="sr-only">
            {view.durationSpoken}, {view.priceSpoken}
          </span>
        </p>
        {tag && <JustBooked className="mt-1" label={tag} />}
      </div>
      {/* Las acciones ocupan todo el ancho en móvil (dos enlaces no caben en la columna estrecha).
          [&>p]: si solo hay un texto (plazo vencido), el mismo aire por debajo que por encima. */}
      {cancel.openId !== view.id && (
        <div className="col-span-2 [&>p]:pb-2 sm:col-span-1 sm:col-start-2">
          <BookingActions view={view} flow={cancel} now={now} />
        </div>
      )}
      {cancel.openId === view.id && <CancelPanel view={view} flow={cancel} layout="row" />}
    </li>
  )
}
