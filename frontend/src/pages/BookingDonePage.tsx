import { Link, Navigate, useLocation } from 'react-router'

import { Loadable } from '../components/Loadable'
import { Page } from '../components/Page'
import { QueryError } from '../components/QueryError'
import { Skeleton } from '../components/Skeleton'
import { buttonClasses } from '../components/buttonStyles'
import { BookingSlip } from '../features/booking/BookingSlip'
import { readDoneState } from '../features/booking/doneState'
import { formatDayLong, formatSlotTime, todayInTimezone } from '../features/booking/format'
import { PICKER_PATH } from '../features/booking/params'
import { capitalize } from '../features/business/format'
import { useBusinessSettings } from '../features/business/useBusiness'
import { useDocumentTitle } from '../lib/useDocumentTitle'

// Cita apartada. La cita llega por el estado de navegación desde la pantalla de confirmar. Ese
// estado sobrevive a una recarga (vive en el historial del navegador), pero no existe si se abre
// la URL a mano o en otra pestaña: entonces no hay nada que mostrar y se manda a "Mis citas",
// donde la cita ya vive.
export function BookingDonePage() {
  useDocumentTitle('Cita apartada')
  const done = readDoneState(useLocation().state)
  const settings = useBusinessSettings()

  if (!done) return <Navigate to="/mis-citas" replace />

  const timezone = settings.data?.timezone
  // El día de la cita en la zona del negocio (no el UTC de starts_at, que puede ser otro día).
  const day = timezone ? formatDayLong(todayInTimezone(timezone, new Date(done.booking.starts_at))) : null
  const start = timezone ? formatSlotTime(done.booking.starts_at, timezone) : null
  const end = timezone ? formatSlotTime(done.booking.ends_at, timezone) : null

  return (
    <Page className="max-w-3xl">
      <h1 tabIndex={-1} className="text-[1.875rem] leading-[1.1] font-bold sm:text-4xl">
        Tu cita quedó <span className="marker">apartada</span>
      </h1>

      <div className="mt-8">
        {settings.error && !settings.data ? (
          <QueryError
            title="No pudimos cargar los datos del negocio."
            message={settings.error.message}
            retrying={settings.isFetching}
            onRetry={() => void settings.refetch()}
          />
        ) : (
          <Loadable
            pending={!timezone}
            label="Cargando tu cita…"
            skeleton={<Skeleton className="h-52 w-full rounded-panel" />}
          >
            {day && start && end && (
              <>
                <BookingSlip
                  variant="success"
                  service={{ name: done.serviceName, meta: done.serviceSummary }}
                  day={capitalize(day)}
                  time={`${start} – ${end}`}
                />
                <p className="mt-6 max-w-prose text-lg">
                  Te esperamos el {day} a las {start}.
                </p>
              </>
            )}
          </Loadable>
        )}
      </div>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link to="/mis-citas" state={{ justBooked: done.booking.id }} className={buttonClasses('primary')}>
          Ver mis citas
        </Link>
        <Link to={PICKER_PATH} className={buttonClasses('secondary')}>
          Reservar otra cita
        </Link>
      </div>
    </Page>
  )
}
