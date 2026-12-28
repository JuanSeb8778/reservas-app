import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { ApiError } from '../../lib/api'
import { useZoneError } from '../../lib/useZoneError'
import { formatDayLong, formatSlotTime, todayInTimezone } from '../booking/format'
import { bookingSearch, readBookingParams } from '../booking/params'
import { findSlot, slotItems } from '../booking/slots'
import type { Slot } from '../booking/types'
import { useBookingCalendarQuery } from '../booking/useBookingCalendarQuery'
import { useMyBookings } from '../my-bookings/useMyBookings'
import { cancelability, CHANGE_CUTOFF_HOURS, toView } from '../my-bookings/view'
import { useBookingAvailability } from './useBookingAvailability'
import { useRescheduleBooking } from './useRescheduleBooking'

// Una hora que el servidor rechazó al confirmar. `notice`: el aviso se oculta al elegir otra hora,
// pero la hora sigue tachada (si fue un 409) hasta que se cambie de día.
export type Rejection = { day: string; time: string; kind: 'taken' | 'invalid'; notice: boolean }

// Lo que se ve en pantalla. La página solo decide qué componente pintar según esto.
export type Screen =
  | 'loading'
  | 'calendar-error'
  | 'upcoming-error'
  | 'closed' // el servidor rechazó el cambio por el plazo o por el estado de la cita
  | 'too-late' // el reloj dice que faltan menos de 2 h
  | 'started'
  | 'not-found'
  | 'no-days'
  | 'picker'

// Todo el estado y la lógica de "Reprogramar tu cita": qué cita es, qué día y hora hay elegidos
// (en la URL), qué pasa al confirmar y qué se ve en cada caso. Mantiene la página en pura
// composición, como el resto de pantallas reutiliza los hooks de la reserva.
export function useRescheduleFlow(bookingId: number | null) {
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
  const chosen = settled ? locked : foundSlot && time && day ? { slot: foundSlot, time, day } : null
  const zone = availability.data?.timezone ?? timezone

  // Cambiar día u hora reemplaza la entrada del historial: "atrás" vuelve a "Mis citas".
  function update(next: { day: string | null; time: string | null }) {
    setSearchParams(bookingSearch(next), { replace: true, preventScrollReset: true })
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
          // reschedule_closed y 404 se explican en pantalla; la red, junto al botón.
        },
      },
    )
  }

  const status = (error: Error | null) => (error instanceof ApiError ? error.status : null)
  const loading =
    !calendarZone.error &&
    !upcomingZone.error &&
    (!calendar || !timezone || upcoming.isPending || (!booking && upcoming.isFetching && !closedError))

  let screen: Screen = 'picker'
  if (loading) screen = 'loading'
  else if (calendarZone.error) screen = 'calendar-error'
  else if (upcomingZone.error) screen = 'upcoming-error'
  // El error de la mutación se evalúa antes que "no existe": la recarga que sigue puede sacar la
  // cita de la lista.
  else if (closedError) screen = 'closed'
  else if (!booking || !view || status(reschedule.error) === 404 || status(availability.error) === 404) {
    screen = 'not-found'
  } else if (!settled && cancelability(view, now) === 'started') screen = 'started'
  else if (!settled && cancelability(view, now) === 'too-late') screen = 'too-late'
  else if (!calendar?.hasHours || !day || !timezone) screen = 'no-days'

  // "Tu cita sigue el…" solo cuando la lista ya se recargó y la cita continúa en ella.
  const when = view && !upcoming.isFetching ? `${view.dayLong} a las ${view.start}` : null
  const rangeOf = (slot: Slot) =>
    zone ? `${formatSlotTime(slot.starts_at, zone)} – ${formatSlotTime(slot.ends_at, zone)}` : ''

  const afterTime = chosen ? rangeOf(chosen.slot) : null
  const flow = {
    screen,
    calendarZone,
    upcomingZone,
    closedError,
    when,
    calendar,
    hasHours: !!calendar?.hasHours,
    // Solo tiene sentido con screen === 'picker'.
    picker: {
      booking,
      view,
      day,
      zone: zone ?? timezone,
      hoursRanges: hours.data?.ranges,
      availability,
      items,
      shown,
      selectedTime: settled ? (locked?.time ?? null) : time,
      chosen,
      busy: reschedule.isPending,
      late: !!chosen && Date.parse(chosen.slot.starts_at) - now.getTime() < CHANGE_CUTOFF_HOURS * 3_600_000,
      values: view && day ? { beforeDay: view.day, beforeTime: view.range, afterDay: chosen?.day ?? day, afterTime } : null,
      action: { pending: reschedule.isPending, error: reschedule.error, onConfirm: confirm },
      rejection: rejection && rejection.day === day && rejection.notice ? rejection : null,
      selectDay(next: string) {
        setRejection(null)
        update({ day: next, time: null })
      },
      selectTime(next: string) {
        setRejection((previous) => (previous ? { ...previous, notice: false } : null))
        update({ day, time: next })
      },
      pickDefaultDay() {
        update({ day: null, time: null })
        dayHeading.current?.focus()
      },
    },
  }
  // Los refs van aparte: así el resto de la pantalla no trata todo `flow` como un ref.
  return [flow, { titleRef, dayHeading }] as const
}

export type RescheduleFlow = ReturnType<typeof useRescheduleFlow>[0]
