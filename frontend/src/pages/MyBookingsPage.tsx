import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { Loadable } from '../components/Loadable'
import { Notice } from '../components/Notice'
import { Page } from '../components/Page'
import { QueryError } from '../components/QueryError'
import { buttonClasses } from '../components/buttonStyles'
import { SHEET_HEADING } from '../components/sheetStyles'
import { useSession } from '../features/auth/useSession'
import { daysBetween, todayInTimezone } from '../features/booking/format'
import { PICKER_PATH } from '../features/booking/params'
import { deviceClockDiffers } from '../features/business/format'
import { useBusinessSettings } from '../features/business/useBusiness'
import { EmptyAgenda } from '../features/my-bookings/EmptyAgenda'
import { CancelNoticeBanner } from '../features/my-bookings/CancelBooking'
import { HistoryLedger } from '../features/my-bookings/HistoryLedger'
import { Lead, TimezoneNote } from '../features/my-bookings/Lead'
import { HistorySkeleton, LeadSkeleton, UpcomingSkeleton } from '../features/my-bookings/Skeletons'
import { UpcomingList } from '../features/my-bookings/UpcomingList'
import { type CancelNotice, useCancelFlow } from '../features/my-bookings/useCancelFlow'
import { useMyBookings } from '../features/my-bookings/useMyBookings'
import { firstName, isInProgress, toView } from '../features/my-bookings/view'
import { getJustBooked, getRescheduled } from '../lib/navigationState'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { useZoneError } from '../lib/useZoneError'

const SHEET = 'self-start overflow-hidden rounded-panel border border-line bg-surface'

export function MyBookingsPage() {
  useDocumentTitle('Mis citas')
  const { user } = useSession()

  // Un administrador no tiene citas propias: ni se piden (la API respondería 403).
  if (user?.role === 'admin') {
    return (
      <Page className="max-w-3xl">
        <h1 tabIndex={-1} className="text-[1.875rem] leading-[1.1] font-bold sm:text-4xl">
          Mis citas
        </h1>
        <Notice className="mt-6">
          Las cuentas de administrador no tienen citas propias.{' '}
          <Link to="/admin" className="font-semibold text-tinta underline underline-offset-4">
            Ir al panel de administración
          </Link>
        </Notice>
      </Page>
    )
  }
  return <ClientBookings name={firstName(user?.full_name ?? '')} />
}

function ClientBookings({ name }: { name: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  // "Recién apartada" viene en el estado del historial, que sobrevive a recargas y a atrás/
  // adelante. Se recuerda el id para esta visita y se borra del historial: al volver más tarde
  // ya no aparece.
  const [justBooked] = useState(() => getJustBooked(location.state))
  // Igual con "Recién reprogramada" y su aviso (viene de la pantalla de reprogramar).
  const [rescheduled] = useState(() => getRescheduled(location.state))
  useEffect(() => {
    if (getJustBooked(location.state) !== undefined || getRescheduled(location.state) !== undefined) {
      void navigate(location.pathname, { replace: true, state: null })
    }
  }, [location.state, location.pathname, navigate])

  // "Ahora" se refresca cada minuto: así "Cancelar cita", los avisos de plazo y "en curso" no se
  // quedan viejos en una pestaña abierta mucho rato.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const settings = useBusinessSettings()
  const upcoming = useMyBookings('upcoming')
  const past = useMyBookings('past')
  const cancel = useCancelFlow()
  // El foco tras un "Reintentar" con éxito va al título de la página: es lo único que sigue
  // en pantalla pase lo que pase (la hoja de error, la vacía y el esqueleto no se parecen).
  const heading = useRef<HTMLHeadingElement>(null)

  // Una sola zona de error para las tres peticiones: nunca se muestran horas sin la zona del
  // negocio, y con una lista a medias la página mentiría ("no tienes citas").
  const settingsFailed = settings.isError && !settings.data
  const ready = !!settings.data && !!upcoming.data && !!past.data
  // Tras reservar, la lista en caché aún no trae la cita nueva mientras se vuelve a pedir:
  // se espera (esqueleto) en vez de pintar la lista vieja y que luego salte.
  const waitingNow =
    justBooked !== undefined &&
    upcoming.isFetching &&
    !upcoming.data?.some((booking) => booking.id === justBooked) &&
    !past.data?.some((booking) => booking.id === justBooked)
  // Solo se espera una vez: si la cita recién apartada se cancela, nunca volverá a "próximas" y
  // cada recarga posterior devolvería el esqueleto (y re-montaría el aviso de cancelación).
  const [doneWaiting, setDoneWaiting] = useState(false)
  if (!waitingNow && !doneWaiting) setDoneWaiting(true)
  const waitingForNew = waitingNow && !doneWaiting
  const queries = [settings, upcoming, past]
  const zone = useZoneError(
    {
      data: ready ? true : undefined,
      error: queries.find((query) => query.error && !query.data)?.error ?? null,
      isFetching: queries.some((query) => query.isFetching),
    },
    heading,
    () =>
      Promise.all(queries.filter((query) => query.isError).map((query) => query.refetch())).then(
        (results) => ({ isSuccess: results.every((result) => result.isSuccess) }),
      ),
  )

  const timezone = settings.data?.timezone
  const currency = settings.data?.currency
  const upcomingViews = timezone && upcoming.data ? upcoming.data.map((b) => toView(b, timezone, currency)) : []
  const pastViews = timezone && past.data ? past.data.map((b) => toView(b, timezone, currency)) : []
  const next = upcomingViews[0]
  const lastDone = pastViews.find((view) => !view.cancelled)
  const inProgress = !!next && isInProgress(next, now)
  const daysToNext = next && timezone ? daysBetween(todayInTimezone(timezone, now), next.day) : 0
  const showClock = timezone ? deviceClockDiffers(timezone, next ? new Date(next.startsAt) : now) : false
  const hasAny = upcomingViews.length + pastViews.length > 0
  // Solo si la cita sigue entre las próximas (si se canceló mientras tanto, el aviso mentiría).
  const rescheduledNotice: CancelNotice | null =
    rescheduled && upcoming.data?.some((booking) => booking.id === rescheduled.id)
      ? {
          kind: 'success',
          text: `Listo. Tu cita pasó del ${rescheduled.from} al ${rescheduled.to}.`,
        }
      : null

  // El aviso de una cancelación manda sobre el de haber reprogramado.
  const notice = cancel.notice ?? rescheduledNotice

  return (
    <Page className="max-w-6xl">
      {/* Layout lleva el foco al h1 al llegar. Con el aviso de reprogramar la página aún cargando, el
          aviso aparecerá después y tomará el foco él mismo: este marcador (no enfocable) le quita el
          destino a Layout para que el foco se mueva una sola vez. */}
      {rescheduled && !ready && <span data-autofocus />}
      <h1 ref={heading} tabIndex={-1} className="text-[1.875rem] leading-[1.1] font-bold sm:text-4xl">
        Mis citas
      </h1>

      {zone.error ? (
        <section aria-labelledby="upcoming-heading" className={`${SHEET} mt-8 max-w-3xl`}>
          <h2 id="upcoming-heading" className={`${SHEET_HEADING} px-5 pt-5 sm:px-8 sm:pt-6`}>
            Próximas
          </h2>
          <div className="px-5 py-5 sm:px-8">
            <QueryError
              title={settingsFailed ? 'No pudimos cargar los datos del negocio.' : 'No pudimos cargar tus citas.'}
              message={zone.error.message}
              retrying={zone.retrying}
              onRetry={zone.retry}
            />
          </div>
        </section>
      ) : (
        <Loadable
          pending={!ready || waitingForNew}
          label="Cargando tus citas…"
          skeleton={
            <>
              <LeadSkeleton />
              <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
                <section className={SHEET}>
                  <UpcomingSkeleton />
                </section>
                <section className={SHEET}>
                  <HistorySkeleton />
                </section>
              </div>
            </>
          }
        >
          {hasAny && (
            <>
              <Lead name={name} next={next} daysToNext={daysToNext} inProgress={inProgress} last={lastDone} />
              {showClock && timezone && <TimezoneNote timezone={timezone} />}
            </>
          )}
          <div className="mt-8">
            {!hasAny ? (
              <EmptyAgenda />
            ) : (
              <div
                className={
                  pastViews.length > 0
                    ? 'grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12'
                    : 'max-w-3xl'
                }
              >
                <section aria-labelledby="upcoming-heading" className={SHEET}>
                  <h2 id="upcoming-heading" className={`${SHEET_HEADING} px-5 pt-5 sm:px-8 sm:pt-6`}>
                    Próximas
                  </h2>
                  {notice && (
                    <div className="px-5 pt-3 pb-2 sm:px-8">
                      {/* key: cada aviso nuevo es otra instancia, que toma el foco al montarse. */}
                      <CancelNoticeBanner key={notice.text} notice={notice} landing={!cancel.notice} />
                    </div>
                  )}
                  {upcomingViews.length > 0 ? (
                    <UpcomingList
                      bookings={upcomingViews}
                      daysToNext={daysToNext}
                      inProgress={inProgress}
                      showDeviceClock={showClock}
                      justBooked={justBooked}
                      rescheduled={rescheduled?.id}
                      cancel={cancel}
                      now={now}
                    />
                  ) : (
                    <div className="px-5 pt-3 pb-5 sm:px-8 sm:pb-8">
                      {/* Con solo canceladas, el lead ya dice "No tienes citas por venir.": aquí no se repite. */}
                      <p className="text-lg font-semibold">
                        {lastDone ? 'No tienes citas por venir.' : 'Cuando reserves, tu cita aparecerá aquí.'}
                      </p>
                      <Link to={PICKER_PATH} className={buttonClasses('primary', 'mt-4 w-full sm:w-auto')}>
                        Reservar una cita
                      </Link>
                    </div>
                  )}
                </section>
                {pastViews.length > 0 && (
                  <section aria-labelledby="history-heading" className={SHEET}>
                    <h2 id="history-heading" className={`${SHEET_HEADING} px-5 pt-5`}>
                      Historial
                    </h2>
                    <HistoryLedger bookings={pastViews} justBooked={justBooked} />
                  </section>
                )}
              </div>
            )}
          </div>
        </Loadable>
      )}
    </Page>
  )
}
