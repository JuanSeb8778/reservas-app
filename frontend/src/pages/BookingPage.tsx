import { useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { Notice } from '../components/Notice'
import { Page } from '../components/Page'
import { linkClasses } from '../components/buttonStyles'
import { useSession } from '../features/auth/useSession'
import { DaySection } from '../features/booking/DaySection'
import { splitShiftStarts } from '../features/booking/format'
import { formatServiceSummary } from '../features/services/format'
import { useServices } from '../features/services/useServices'
import { useMyBookings } from '../features/my-bookings/useMyBookings'
import { UPCOMING_CAP } from '../features/my-bookings/view'
import { PickerBar, PickerSlip } from '../features/booking/PickerSummary'
import { bookingSearch, CONFIRM_PATH, PICKER_PATH, readBookingParams } from '../features/booking/params'
import { ServiceSection } from '../features/booking/ServiceSection'
import { slotItems } from '../features/booking/slots'
import { TimeSection } from '../features/booking/TimeSection'
import { useAvailability } from '../features/booking/useAvailability'
import { useBookingCalendarQuery } from '../features/booking/useBookingCalendarQuery'
import { ApiError } from '../lib/api'
import { getLostTime } from '../lib/navigationState'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { useZoneError } from '../lib/useZoneError'

// Elegir servicio, día y hora. Todo lo elegido vive en la URL (?servicio=&dia=&hora=): se puede
// recargar, compartir, y al iniciar sesión se vuelve a la misma elección. Es una página
// pública: la sesión solo se pide al confirmar.
export function BookingPage() {
  useDocumentTitle('Reservar')
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const params = readBookingParams(searchParams)
  const session = useSession()
  const services = useServices()
  const serviceHeading = useRef<HTMLHeadingElement>(null)
  const dayHeading = useRef<HTMLHeadingElement>(null)
  const { settings, hours, timezone, calendar, zone: dayZone } = useBookingCalendarQuery(dayHeading)

  // Día elegido: el de la URL si se puede reservar; si no (cerrado, fuera de rango, inválido),
  // el primer día abierto. Sin avisos: la persona solo ve un día válido seleccionado.
  const urlDay = calendar && params.day && calendar.openDays.includes(params.day) ? params.day : null
  const day = calendar ? (urlDay ?? calendar.openDays[0] ?? null) : null

  const service =
    params.serviceId !== null ? services.data?.find((item) => item.id === params.serviceId) : undefined
  const serviceMissing = params.serviceId !== null && services.data !== undefined && !service
  const availability = useAvailability(serviceMissing ? null : params.serviceId, day)
  const serviceGone =
    serviceMissing || (availability.error instanceof ApiError && availability.error.status === 404)

  // La hora de la URL solo cuenta si el día de la URL era válido (con un día de reemplazo, esa
  // hora pertenecía a otro día) y si está libre ahora.
  const lost = getLostTime(location.state)
  const { items, shown } = slotItems(availability.data, lost)
  const time =
    urlDay !== null && params.time && items.some((item) => item.time === params.time) ? params.time : null

  const isAdmin = session.status === 'authenticated' && session.user.role === 'admin'
  // Solo se piden las citas de un cliente con sesión (un administrador recibiría 403).
  const isClient = session.status === 'authenticated' && session.user.role === 'client'
  const upcoming = useMyBookings('upcoming', isClient)
  const atCap = isClient && (upcoming.data?.length ?? 0) >= UPCOMING_CAP
  const currency = settings.data?.currency
  const summary = service ? formatServiceSummary(service.duration_minutes, service.price, currency) : null
  const chosenDay = params.serviceId !== null && day ? day : null
  const continueTo =
    chosenDay && time
      ? { pathname: CONFIRM_PATH, search: bookingSearch({ serviceId: params.serviceId, day: chosenDay, time }) }
      : null

  // Cambiar día u hora reemplaza la entrada del historial (así "atrás" no recorre cada clic) y
  // no sube al principio de la página. El estado (hora perdida) solo se conserva mientras el día
  // sea el mismo.
  function update(next: { day: string | null; time: string | null }, keepState: boolean) {
    setSearchParams(bookingSearch({ serviceId: params.serviceId, ...next }), {
      replace: true,
      preventScrollReset: true,
      state: keepState ? location.state : undefined,
    })
  }

  // Elegir servicio sí es un paso nuevo del historial, pero la ruta no cambia y Layout no mueve
  // el foco: se lleva a mano al título de "Día" (lo siguiente que hay que hacer). Al revés, si se
  // quita el servicio (enlace "Cambiar", atrás del navegador), el control que tenía el foco
  // desaparece y el foco pasa al título "Servicio".
  const focusDayAfterPick = useRef(false)
  const previousService = useRef(params.serviceId)
  useEffect(() => {
    if (focusDayAfterPick.current && params.serviceId !== null) {
      focusDayAfterPick.current = false
      dayHeading.current?.focus()
    } else if (previousService.current !== null && params.serviceId === null) {
      serviceHeading.current?.focus()
    }
    previousService.current = params.serviceId
  }, [params.serviceId])

  function pickService(serviceId: number) {
    focusDayAfterPick.current = true
    void navigate({ pathname: PICKER_PATH, search: bookingSearch({ serviceId, day: urlDay }) })
  }

  const servicesZone = useZoneError(services, serviceHeading, () => services.refetch())

  return (
    <Page className="max-w-6xl">
      <div className="mb-8 lg:mb-10">
        <h1 tabIndex={-1} className="text-[1.875rem] leading-[1.1] font-bold sm:text-4xl">
          Reserva tu <span className="marker">hora</span>
        </h1>
        <p className="mt-2 max-w-prose text-muted">Elige el servicio, el día y la hora. Confirmas al final.</p>
        {atCap && (
          <Notice className="mt-4 max-w-prose">
            Ya tienes {upcoming.data?.length} citas por venir y el máximo es {UPCOMING_CAP}. Puedes ver horarios, pero para apartar otra
            primero cancela una en{' '}
            <Link to="/mis-citas" className={linkClasses}>
              Mis citas
            </Link>
            .
          </Notice>
        )}
      </div>

      {/* El relleno inferior deja sitio a la barra fija del móvil. */}
      <div
        className={`grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-12 lg:pb-0 xl:gap-16 ${
          continueTo ? (isAdmin ? 'pb-44' : 'pb-24') : ''
        }`}
      >
        {/* En móvil la hoja ocupa todo el ancho: las 7 celdas de la semana necesitan el sitio. */}
        <div className="self-start overflow-hidden rounded-panel border border-line bg-surface max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0">
          <ServiceSection
            headingRef={serviceHeading}
            zone={servicesZone}
            serviceId={params.serviceId}
            gone={serviceGone}
            services={services}
            settingsPending={settings.isPending}
            currency={currency}
            service={service}
            summary={summary}
            urlDay={urlDay}
            onPick={pickService}
          />

          {params.serviceId !== null && !serviceGone && !servicesZone.error && (
            <>
              <DaySection
                calendar={calendar}
                day={day}
                zone={dayZone}
                headingRef={dayHeading}
                onSelect={(next) => update({ day: next, time: null }, false)}
              />
              {calendar?.hasHours && day && timezone && (
                <TimeSection
                  serviceId={params.serviceId}
                  day={day}
                  timezone={availability.data?.timezone ?? timezone}
                  availability={availability}
                  items={items}
                  shown={shown}
                  selected={time}
                  shiftBreaks={splitShiftStarts(hours.data?.ranges, day)}
                  lost={lost}
                  nextOpenDay={calendar.openDays.find((candidate) => candidate > day)}
                  onSelectTime={(next) => update({ day, time: next }, true)}
                  onSelectDay={(next) => update({ day: next, time: null }, false)}
                  onPickDefaultDay={() => {
                    update({ day: null, time: null }, false)
                    dayHeading.current?.focus()
                  }}
                />
              )}
            </>
          )}
        </div>

        <PickerSlip
          service={service && summary ? { name: service.name, meta: summary } : null}
          chosenDay={chosenDay}
          time={time}
          continueTo={continueTo}
          isAdmin={isAdmin}
        />
      </div>

      {continueTo && chosenDay && time && (
        <PickerBar chosenDay={chosenDay} time={time} continueTo={continueTo} isAdmin={isAdmin} />
      )}
    </Page>
  )
}
