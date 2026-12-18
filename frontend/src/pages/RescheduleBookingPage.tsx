import type { MouseEvent, RefObject } from 'react'
import { Link, Navigate, useParams } from 'react-router'

import { Loadable } from '../components/Loadable'
import { Page } from '../components/Page'
import { QueryError } from '../components/QueryError'
import { linkClasses } from '../components/buttonStyles'
import { ChevronLeftIcon } from '../components/icons'
import { useSession } from '../features/auth/useSession'
import { readBookingId } from '../features/reschedule/paths'
import { ReschedulePicker } from '../features/reschedule/ReschedulePicker'
import {
  RescheduleClosed,
  RescheduleNoDays,
  RescheduleNotFound,
  RescheduleSkeleton,
  RescheduleStarted,
  TOO_LATE_MESSAGE,
} from '../features/reschedule/states'
import { useRescheduleFlow, type RescheduleFlow } from '../features/reschedule/useRescheduleFlow'
import { useDocumentTitle } from '../lib/useDocumentTitle'

// Un administrador no tiene citas propias: se le devuelve a "Mis citas", que se lo explica.
export function RescheduleBookingPage() {
  useDocumentTitle('Reprogramar cita')
  const { user } = useSession()
  const { bookingId } = useParams()
  if (user?.role === 'admin') return <Navigate to="/mis-citas" replace />
  return <Reschedule bookingId={readBookingId(bookingId)} />
}

function Reschedule({ bookingId }: { bookingId: number | null }) {
  const [flow, { titleRef, dayHeading }] = useRescheduleFlow(bookingId)
  // Mientras se envía, salir de la página la desmontaría y no se vería el resultado.
  const busy = flow.picker.busy
  const guard = {
    'aria-disabled': busy || undefined,
    onClick: (event: MouseEvent) => {
      if (busy) event.preventDefault()
    },
  }

  return (
    <Page className="max-w-6xl">
      <Link
        to="/mis-citas"
        {...guard}
        className={`${linkClasses} mb-4 inline-flex min-h-11 items-center gap-1 aria-disabled:cursor-progress aria-disabled:opacity-50`}
      >
        <ChevronLeftIcon className="size-4" />
        Volver a mis citas
      </Link>
      <h1 ref={titleRef} tabIndex={-1} className="text-[1.875rem] leading-[1.1] font-bold sm:text-4xl">
        Reprograma tu cita
      </h1>

      <div className="mt-4">
        <Loadable pending={flow.screen === 'loading'} label="Cargando tu cita…" skeleton={<RescheduleSkeleton />}>
          {flow.screen !== 'loading' && <Body flow={flow} dayHeading={dayHeading} />}
        </Loadable>
      </div>
    </Page>
  )
}

// Qué mostrar según la pantalla que decide el hook.
function Body({
  flow,
  dayHeading,
}: {
  flow: RescheduleFlow
  dayHeading: RefObject<HTMLHeadingElement | null>
}) {
  switch (flow.screen) {
    case 'calendar-error':
      return (
        <QueryError
          title="No pudimos cargar el horario."
          message={flow.calendarZone.error?.message ?? ''}
          retrying={flow.calendarZone.retrying}
          onRetry={flow.calendarZone.retry}
        />
      )
    case 'upcoming-error':
      return (
        <QueryError
          title="No pudimos cargar tu cita."
          message={flow.upcomingZone.error?.message ?? ''}
          retrying={flow.upcomingZone.retrying}
          onRetry={flow.upcomingZone.retry}
        />
      )
    case 'closed':
      return <RescheduleClosed message={flow.closedError?.message ?? TOO_LATE_MESSAGE} when={flow.when} />
    case 'too-late':
      return <RescheduleClosed message={TOO_LATE_MESSAGE} when={flow.when} />
    case 'started':
      return <RescheduleStarted />
    case 'not-found':
      return <RescheduleNotFound />
    case 'no-days':
      return <RescheduleNoDays hasHours={flow.hasHours} />
    default:
      return <ReschedulePicker flow={flow} dayHeading={dayHeading} />
  }
}
