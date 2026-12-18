import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'

import { Loadable } from '../components/Loadable'
import { Notice } from '../components/Notice'
import { Page } from '../components/Page'
import { QueryError } from '../components/QueryError'
import { linkClasses } from '../components/buttonStyles'
import { ChevronLeftIcon } from '../components/icons'
import { useSession } from '../features/auth/useSession'
import { DaySection } from '../features/booking/DaySection'
import { formatDayLong, formatSlotTime, splitShiftStarts, todayInTimezone } from '../features/booking/format'
import { bookingSearch, readBookingParams } from '../features/booking/params'
import { findSlot, slotItems } from '../features/booking/slots'
import { TimeSection } from '../features/booking/TimeSection'
import type { Slot } from '../features/booking/types'
import { useBookingCalendarQuery } from '../features/booking/useBookingCalendarQuery'
import { useMyBookings } from '../features/my-bookings/useMyBookings'
import { cancelability, CHANGE_CUTOFF_HOURS, toView } from '../features/my-bookings/view'
import { readBookingId } from '../features/reschedule/paths'
import { RescheduleBar, RescheduleSlip, SUMMARY_ID } from '../features/reschedule/RescheduleSlip'
import {
  RescheduleClosed,
  RescheduleNoDays,
  RescheduleNotFound,
  RescheduleSkeleton,
  RescheduleStarted,
  TOO_LATE_MESSAGE,
} from '../features/reschedule/states'
import { useBookingAvailability } from '../features/reschedule/useBookingAvailability'
import { useRescheduleBooking } from '../features/reschedule/useRescheduleBooking'
import { ApiError } from '../lib/api'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { useZoneError } from '../lib/useZoneError'

// Un administrador no tiene citas propias: se le devuelve a "Mis citas", que se lo explica.
export function RescheduleBookingPage() {
  useDocumentTitle('Reprogramar cita')
  const { user } = useSession()
  const { bookingId } = useParams()
  if (user?.role === 'admin') return <Navigate to="/mis-citas" replace />
  return <Reschedule bookingId={readBookingId(bookingId)} />
}

// Una hora que el servidor rechazó al confirmar. `notice`: el aviso se oculta al elegir otra hora,
// pero la hora sigue tachada (si fue un 409) hasta que se cambie de día.
type Rejection = { day: string; time: string; kind: 'taken' | 'invalid'; notice: boolean }

function Reschedule({ bookingId }: { bookingId: number | null }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const params = readBookingParams(searchParams)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const dayHeading = useRef<HTMLHeadingElement>(null)
  const { settings, hours, timezone, calendar, zone: calendarZone } = useBookingCalendarQuery(dayHeading)
  const upcoming = useMyBookings('upcoming')
  const reschedule = useRescheduleBooking()
  const upcomingZone = useZoneError(upcoming, titleRef, () => upcoming.refetch())

  // "Ahora" cada minuto: si la cita entra en las 2 últimas horas con la página abierta, se avisa.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // La cita se busca entre las próximas (el tope de 3 garantiza que está). Si el servidor dice que
  // ya no se puede (409), la recarga puede sacarla de la lista: entonces no se promete "tu cita sigue…".
  const booking = bookingId !== null ? upcoming.data?.find((item) => item.id === bookingId) : undefined
  const closedError =
    reschedule.error instanceof ApiError && reschedule.error.code === 'reschedule_closed' ? reschedule.error : null
  const view = booking && timezone ? toView(booking, timezone, settings.data?.currency) : null

  // Día: el de la URL si se puede reservar; si no, el de la propia cita; si no, el primer día abierto.
  const urlDay = calendar && params.day && calendar.openDays.includes(params.day) ? params.day : null
  const ownDay = calendar && view && calendar.openDays.includes(view.day) ? view.day : null
  const day = urlDay ?? ownDay ?? calendar?.openDays[0] ?? null

  const availability = useBookingAvailability(booking?.id ?? null, day)
  const [rejection, setRejection] = useState<Rejection | null>(null)
  const lost = rejection?.kind === 'taken' && rejection.day === day ? rejection.time : undefined
  // La hora de la propia cita aparece (deshabilitada) solo en su día.
  const current = view && day === view.day ? view.start : undefined
  const { items, shown } = slotItems(availability.data, lost, current)
  const time =
    urlDay !== null && params.time && items.some((item) => item.time === params.time) ? params.time : null
  const foundSlot = time ? findSlot(availability.data, time) : undefined

  // Al confirmar se guarda la elección: durante el POST la lista se recarga y esa hora cambia de
  // sitio, pero la pantalla debe seguir mostrando lo que se está enviando.
  // `from`: cómo se llamaba la cita antes ("jueves 17 de diciembre a las 09:00"), para el aviso final.
  const [locked, setLocked] = useState<{ slot: Slot; time: string; day: string; from: string } | null>(null)
  const settled = reschedule.isPending || reschedule.isSuccess
  const chosen = settled
    ? locked
    : foundSlot && time && day
      ? { slot: foundSlot, time, day }
      : null
  const zone = availability.data?.timezone ?? timezone

  // Cambiar día u hora reemplaza la entrada del historial: "atrás" vuelve a "Mis citas".
  function update(next: { day: string | null; time: string | null }) {
    setSearchParams(bookingSearch(next), { replace: true, preventScrollReset: true })
  }

  const busy = reschedule.isPending
  const guard = {
    'aria-disabled': busy || undefined,
    onClick: (event: MouseEvent) => {
      if (busy) event.preventDefault()
    },
  }

  // Cambio hecho: a "Mis citas" con el aviso "antes → ahora".
  function finish(id: number, startsAt: string, from: string) {
    if (!zone) return
    void navigate('/mis-citas', {
      replace: true,
      state: {
        rescheduled: id,
        from,
        to: `${formatDayLong(todayInTimezone(zone, new Date(startsAt)))} a las ${formatSlotTime(startsAt, zone)}`,
      },
    })
  }

  // La respuesta se perdió (red) pero el servidor sí guardó el cambio: la recarga de "próximas" trae
  // la cita ya en la hora enviada. Es un éxito, no un error que reintentar.
  const savedAfterError =
    reschedule.isError && locked && booking && Date.parse(booking.starts_at) === Date.parse(locked.slot.starts_at)
      ? { id: booking.id, startsAt: booking.starts_at, from: locked.from }
      : null
  useEffect(() => {
    if (savedAfterError) finish(savedAfterError.id, savedAfterError.startsAt, savedAfterError.from)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedAfterError?.id, savedAfterError?.startsAt])

  function focusHour() {
    requestAnimationFrame(() => document.getElementById('time-heading')?.focus())
  }

  function confirm() {
    if (reschedule.isPending || !chosen || !view || !zone || bookingId === null) return
    const from = `${view.dayLong} a las ${view.start}`
    setLocked({ ...chosen, from })
    const { slot: slotToSend, time: sentTime, day: sentDay } = chosen
    reschedule.mutate(
      { id: bookingId, starts_at: slotToSend.starts_at },
      {
        onSuccess: (updated) => finish(updated.id, updated.starts_at, from),
        onError: (error) => {
          if (!(error instanceof ApiError)) return
          const taken = error.status === 409 && error.code === 'slot_taken'
          if (taken || error.status === 422) {
            setLocked(null)
            setRejection({ day: sentDay, time: sentTime, kind: taken ? 'taken' : 'invalid', notice: true })
            update({ day: sentDay, time: null })
            reschedule.reset()
            focusHour()
          }
          // reschedule_closed y 404 se explican en pantalla (más abajo); la red, junto al botón.
        },
      },
    )
  }

  const status = (error: Error | null) => (error instanceof ApiError ? error.status : null)
  const pending =
    !calendarZone.error &&
    !upcomingZone.error &&
    (!calendar || !timezone || upcoming.isPending || (!booking && upcoming.isFetching && !closedError))

  const rangeOf = (slot: Slot) =>
    zone ? `${formatSlotTime(slot.starts_at, zone)} – ${formatSlotTime(slot.ends_at, zone)}` : ''

  function renderBody() {
    if (calendarZone.error) {
      return (
        <QueryError
          title="No pudimos cargar el horario."
          message={calendarZone.error.message}
          retrying={calendarZone.retrying}
          onRetry={calendarZone.retry}
        />
      )
    }
    if (upcomingZone.error) {
      return (
        <QueryError
          title="No pudimos cargar tu cita."
          message={upcomingZone.error.message}
          retrying={upcomingZone.retrying}
          onRetry={upcomingZone.retry}
        />
      )
    }
    // El error de la mutación se evalúa antes que "no existe": la recarga que sigue puede sacar la
    // cita de la lista. Se muestra el motivo del servidor (cancelada, ya empezó, menos de 2 h); "tu
    // cita sigue…" solo cuando la lista ya se recargó y la cita continúa en ella.
    const when = view && !upcoming.isFetching ? `${view.dayLong} a las ${view.start}` : null
    if (closedError) return <RescheduleClosed message={closedError.message} when={when} />
    if (!booking || !view || status(reschedule.error) === 404 || status(availability.error) === 404) {
      return <RescheduleNotFound />
    }
    if (!settled) {
      const state = cancelability(view, now)
      if (state === 'started') return <RescheduleStarted />
      if (state === 'too-late') return <RescheduleClosed message={TOO_LATE_MESSAGE} when={when} />
    }
    if (!calendar?.hasHours || !day || !timezone) {
      return <RescheduleNoDays hasHours={!!calendar?.hasHours} />
    }

    const late = !!chosen && Date.parse(chosen.slot.starts_at) - now.getTime() < CHANGE_CUTOFF_HOURS * 3_600_000
    const values = {
      beforeDay: view.day,
      beforeTime: view.range,
      afterDay: chosen?.day ?? day,
      afterTime: chosen ? rangeOf(chosen.slot) : null,
    }
    const action = { pending: reschedule.isPending, error: reschedule.error, late, onConfirm: confirm }
    const notice =
      rejection && rejection.day === day && rejection.notice ? (
        <Notice className="mb-4">
          {rejection.kind === 'taken'
            ? `Alguien apartó las ${rejection.time} hace un momento. Tu cita sigue el ${view.dayLong} a las ${view.start}. Elige otra hora.`
            : 'Esa hora ya no se puede reservar; puede que el horario haya cambiado. Elige otra.'}
        </Notice>
      ) : undefined
    const selectedTime = settled ? (locked?.time ?? null) : time

    return (
      <>
        <p className="max-w-prose text-muted">
          {view.serviceName} · Ahora: {view.dayLong}, {view.range}
        </p>
        {/* El relleno inferior deja sitio a la barra fija del móvil (más alta que la de reservar). */}
        <div
          className={`mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-12 lg:pb-0 xl:gap-16 ${
            chosen ? 'pb-[calc(var(--sticky-bar-height,11rem)+1rem)]' : ''
          }`}
        >
          {/* Mientras se envía, nada de lo elegido puede cambiar (inert: ni ratón ni teclado). */}
          <div
            inert={busy}
            className={`self-start overflow-hidden rounded-panel border border-line bg-surface max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0 ${
              busy ? 'opacity-60' : ''
            }`}
          >
            <DaySection
              calendar={calendar}
              day={day}
              zone={calendarZone}
              headingRef={dayHeading}
              currentDay={view.day}
              label="Nuevo día"
              onSelect={(next) => {
                setRejection(null)
                update({ day: next, time: null })
              }}
            />
            <TimeSection
              serviceId={booking.service.id}
              day={day}
              timezone={zone ?? timezone}
              availability={availability}
              items={items}
              shown={shown}
              selected={selectedTime}
              shiftBreaks={splitShiftStarts(hours.data?.ranges, day)}
              lost={undefined}
              notice={notice}
              label="Nueva hora"
              nextOpenDay={calendar.openDays.find((candidate) => candidate > day)}
              onSelectTime={(next) => {
                setRejection((previous) => (previous ? { ...previous, notice: false } : null))
                update({ day, time: next })
              }}
              onSelectDay={(next) => {
                setRejection(null)
                update({ day: next, time: null })
              }}
              onPickDefaultDay={() => {
                update({ day: null, time: null })
                dayHeading.current?.focus()
              }}
            />
          </div>

          <RescheduleSlip view={view} values={values} {...action} />
        </div>

        {chosen && (
          <>
            <p id={SUMMARY_ID} className="sr-only">
              Del {view.dayLong} a las {view.start} al {formatDayLong(chosen.day)} a las{' '}
              {formatSlotTime(chosen.slot.starts_at, zone ?? timezone)}
            </p>
            <RescheduleBar values={{ ...values, afterTime: rangeOf(chosen.slot) }} {...action} />
          </>
        )}
        <p role="status" className="sr-only">
          {busy ? 'Cambiando tu cita…' : ''}
        </p>
      </>
    )
  }

  return (
    <Page className="max-w-6xl">
      <Link to="/mis-citas" {...guard} className={`${linkClasses} mb-4 inline-flex min-h-11 items-center gap-1 aria-disabled:cursor-progress aria-disabled:opacity-50`}>
        <ChevronLeftIcon className="size-4" />
        Volver a mis citas
      </Link>
      <h1 ref={titleRef} tabIndex={-1} className="text-[1.875rem] leading-[1.1] font-bold sm:text-4xl">
        Reprograma tu cita
      </h1>

      <div className="mt-4">
        <Loadable pending={pending} label="Cargando tu cita…" skeleton={<RescheduleSkeleton />}>
          {!pending && renderBody()}
        </Loadable>
      </div>
    </Page>
  )
}
