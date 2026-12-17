import { useRef, useState, type MouseEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'

import { Loadable } from '../components/Loadable'
import { Page } from '../components/Page'
import { QueryError } from '../components/QueryError'
import { Skeleton } from '../components/Skeleton'
import { linkClasses } from '../components/buttonStyles'
import { ChevronLeftIcon } from '../components/icons'
import { useSession } from '../features/auth/useSession'
import { BookingSlip } from '../features/booking/BookingSlip'
import { ConfirmActions } from '../features/booking/ConfirmActions'
import { capitalize, deviceClockDiffers } from '../features/business/format'
import { formatDayLong, formatDeviceClock, formatSlotTime } from '../features/booking/format'
import { bookingSearch, DONE_PATH, PICKER_PATH, readBookingParams } from '../features/booking/params'
import { findSlot } from '../features/booking/slots'
import { conflictStatus, isLimitError } from '../features/booking/errors'
import { ServiceGone, SlotGone } from '../features/booking/StateBlocks'
import type { Slot } from '../features/booking/types'
import { useAvailability } from '../features/booking/useAvailability'
import { useBookingCalendarQuery } from '../features/booking/useBookingCalendarQuery'
import { useCreateBooking } from '../features/booking/useCreateBooking'
import { formatServiceSummary } from '../features/services/format'
import { useServices } from '../features/services/useServices'
import { ApiError } from '../lib/api'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { useZoneError } from '../lib/useZoneError'

// Revisar y confirmar. Lleva en la URL la misma elección que /reservar, así al iniciar sesión
// se vuelve directamente aquí. Es pública: sin sesión se muestra la ficha y se pide entrar.
export function ConfirmBookingPage() {
  useDocumentTitle('Revisa tu cita')
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const params = readBookingParams(searchParams)
  const session = useSession()
  const services = useServices()
  const create = useCreateBooking()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const { settings, timezone, calendar, zone: calendarZone } = useBookingCalendarQuery(titleRef)

  const day = calendar && params.day && calendar.openDays.includes(params.day) ? params.day : null
  const service =
    params.serviceId !== null ? services.data?.find((item) => item.id === params.serviceId) : undefined
  const serviceMissing = params.serviceId !== null && services.data !== undefined && !service
  const availability = useAvailability(serviceMissing ? null : params.serviceId, day)

  const servicesZone = useZoneError(services, titleRef, () => services.refetch())
  const slotsZone = useZoneError(availability, titleRef, () => availability.refetch(), `${params.serviceId}|${day}`)

  // La hora se busca con la zona de la respuesta de disponibilidad. Al confirmar se guarda el
  // hueco: durante el POST (y tras él) la lista se recarga y ese hueco desaparece, pero la
  // pantalla debe seguir mostrando la cita que se está apartando, no "la hora ya no está".
  const [locked, setLocked] = useState<Slot | null>(null)
  const found = params.time ? findSlot(availability.data, params.time) : undefined
  // El tope de citas no es un conflicto de la hora: la ficha sigue mostrando esa hora libre.
  const conflict = conflictStatus(create.error) !== null
  const settled = create.isPending || create.isSuccess || conflict || isLimitError(create.error)
  const slot = settled ? locked : found

  // Parámetros incompletos o inválidos: se vuelve a elegir, conservando lo que sí vale.
  if (params.serviceId === null || params.day === null || params.time === null) {
    return <Navigate to={{ pathname: PICKER_PATH, search: bookingSearch(params) }} replace />
  }
  if (calendar && !day) {
    return <Navigate to={{ pathname: PICKER_PATH, search: bookingSearch({ serviceId: params.serviceId }) }} replace />
  }
  const { serviceId, time } = params

  // Mientras se envía, salir de la página la desmontaría y no se vería el resultado.
  const busy = create.isPending
  const guard = {
    'aria-disabled': busy || undefined,
    onClick: (event: MouseEvent) => {
      if (busy) event.preventDefault()
    },
  }
  const lockedClasses = 'aria-disabled:cursor-progress aria-disabled:opacity-50'

  function confirm() {
    if (create.isPending || !slot || !service) return
    setLocked(slot)
    create.mutate(
      { service_id: service.id, starts_at: slot.starts_at },
      {
        onSuccess: (booking) =>
          navigate(DONE_PATH, {
            replace: true,
            state: {
              booking,
              serviceName: service.name,
              serviceSummary: formatServiceSummary(service.duration_minutes, service.price, settings.data?.currency),
            },
          }),
      },
    )
  }

  function chooseAnother(status: 409 | 422 | null) {
    void navigate(
      { pathname: PICKER_PATH, search: bookingSearch({ serviceId, day }) },
      { replace: true, state: status === 409 ? { lost: time } : undefined },
    )
  }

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
    if (servicesZone.error) {
      return (
        <QueryError
          title="No pudimos cargar los servicios."
          message={servicesZone.error.message}
          retrying={servicesZone.retrying}
          onRetry={servicesZone.retry}
        />
      )
    }
    const status = (error: Error | null) => (error instanceof ApiError ? error.status : null)
    if (serviceMissing || status(availability.error) === 404 || status(create.error) === 404) {
      return <ServiceGone />
    }
    const invalidDay = status(availability.error) === 422
    if (slotsZone.error && !invalidDay) {
      return (
        <QueryError
          title="No pudimos cargar las horas libres."
          message={slotsZone.error.message}
          retrying={slotsZone.retrying}
          onRetry={slotsZone.retry}
        />
      )
    }
    // La hora ya no está libre (o el horario cambió) antes de intentar confirmar.
    if (!settled && (invalidDay || (availability.data && !found))) {
      return <SlotGone onChoose={() => chooseAnother(null)} />
    }
    const zone = availability.data?.timezone ?? timezone
    if (!slot || !service || !day || !zone) return null

    const summary = formatServiceSummary(service.duration_minutes, service.price, settings.data?.currency)
    const differs = deviceClockDiffers(zone, new Date(slot.starts_at))
    return (
      <>
        <BookingSlip
          variant="confirm"
          service={{ name: service.name, meta: summary }}
          serviceAction={
            <Link
              to={{ pathname: PICKER_PATH, search: bookingSearch({ day }) }}
              {...guard}
              className={`${linkClasses} ${lockedClasses} inline-flex min-h-11 shrink-0 items-center`}
            >
              Cambiar<span className="sr-only"> de servicio</span>
            </Link>
          }
          day={capitalize(formatDayLong(day))}
          time={`${formatSlotTime(slot.starts_at, zone)} – ${formatSlotTime(slot.ends_at, zone)}`}
          deviceTime={differs ? formatDeviceClock(slot.starts_at, day) : null}
        />
        <div className="mt-6">
          <ConfirmActions
            session={session}
            create={create}
            time={time}
            from={location.pathname + location.search}
            onConfirm={confirm}
            onChooseAnother={chooseAnother}
          />
        </div>
      </>
    )
  }

  const pending =
    !calendarZone.error &&
    !servicesZone.error &&
    (!calendar || services.isPending || (!!day && availability.isPending && !serviceMissing))

  return (
    <Page className="max-w-3xl">
      <Link
        to={{ pathname: PICKER_PATH, search: bookingSearch(params) }}
        {...guard}
        className={`${linkClasses} ${lockedClasses} mb-4 inline-flex min-h-11 items-center gap-1`}
      >
        <ChevronLeftIcon className="size-4" />
        Cambiar la hora
      </Link>
      <h1 ref={titleRef} tabIndex={-1} className="text-[1.875rem] leading-[1.1] font-bold sm:text-4xl">
        Revisa tu cita
      </h1>
      <p className="mt-2 max-w-prose text-muted">Comprueba los datos antes de apartar la hora.</p>

      <div className="mt-8">
        <Loadable pending={pending} label="Cargando tu cita…" skeleton={<ConfirmSkeleton />}>
          {!pending && renderBody()}
        </Loadable>
      </div>
    </Page>
  )
}

function ConfirmSkeleton() {
  return (
    <div className="rounded-panel border border-line bg-surface px-5 pt-6 pb-5">
      <Skeleton className="h-3.5 w-16" />
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 border-t border-line py-3.5 first:border-t-0"
        >
          <Skeleton className="h-3.5 w-12" />
          <Skeleton className="h-5 w-48 max-w-full" />
        </div>
      ))}
    </div>
  )
}
