import { useEffect, useRef } from 'react'
import { Link } from 'react-router'

import { DANGER_ALERT } from '../../components/alertStyles'
import { buttonClasses } from '../../components/buttonStyles'
import { AlertIcon } from '../../components/icons'
import { Skeleton } from '../../components/Skeleton'
import { DayStripSkeleton } from '../booking/DayStrip'
import { SlotPickerSkeleton } from '../booking/SlotPicker'
import { CHANGE_CUTOFF_HOURS } from '../my-bookings/view'

// Texto cuando el reloj del navegador dice que faltan menos de 2 h (el servidor da el suyo).
export const TOO_LATE_MESSAGE = `Ya no se puede reprogramar: faltan menos de ${CHANGE_CUTOFF_HOURS} horas.`

// Ya no se puede reprogramar. `message` es el motivo real: el del servidor (cancelada, ya empezó, menos
// de 2 h) o TOO_LATE_MESSAGE. `when` ("jueves 17 de diciembre a las 09:00") solo si la cita sigue
// entre las próximas. El botón recibe el foco, que es lo único útil que queda, y lleva el mensaje
// como descripción (como SlotGone): un solo anuncio.
export function RescheduleClosed({ message, when }: { message: string; when: string | null }) {
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => link.current?.focus(), [])
  return (
    <div className="grid justify-items-start gap-4">
      <p id="reschedule-closed" className={`${DANGER_ALERT} w-full`}>
        <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
        <span>
          {message}
          {when && ` Tu cita sigue el ${when}.`}
        </span>
      </p>
      <Link ref={link} to="/mis-citas" aria-describedby="reschedule-closed" className={buttonClasses('primary')}>
        Volver a mis citas
      </Link>
    </div>
  )
}

// El negocio no tiene horario publicado o no hay ningún día abierto en los próximos 60 días.
export function RescheduleNoDays({ hasHours }: { hasHours: boolean }) {
  return (
    <div className="grid justify-items-start gap-4">
      <p className="max-w-prose text-lg">
        {hasHours
          ? 'No hay días con horario en los próximos días, así que ahora no se puede mover la cita.'
          : 'El negocio aún no ha publicado su horario, así que todavía no se puede mover la cita.'}
      </p>
      <Link to="/mis-citas" className={buttonClasses('secondary')}>
        Volver a mis citas
      </Link>
    </div>
  )
}

export function RescheduleStarted() {
  return (
    <div className="grid justify-items-start gap-4">
      <p className="max-w-prose text-lg">Esta cita ya empezó y no se puede reprogramar.</p>
      <Link to="/mis-citas" className={buttonClasses('secondary')}>
        Volver a mis citas
      </Link>
    </div>
  )
}

// No está entre las próximas: no existe, es de otra persona, se canceló o ya pasó. Puede aparecer
// con el foco en un botón que acaba de desaparecer (un 404 al confirmar): el enlace lo recibe y lleva
// el mensaje como descripción.
export function RescheduleNotFound() {
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => link.current?.focus(), [])
  return (
    <div className="grid justify-items-start gap-4">
      <p id="reschedule-not-found" className="max-w-prose text-lg">
        No encontramos esta cita entre las próximas. Puede que esté cancelada o que ya haya pasado.
      </p>
      <Link ref={link} to="/mis-citas" aria-describedby="reschedule-not-found" className={buttonClasses('secondary')}>
        Ver mis citas
      </Link>
    </div>
  )
}

// Con la forma de la pantalla: línea de introducción, hoja (semana + horas) y, en escritorio, la ficha.
export function RescheduleSkeleton() {
  return (
    <>
      <Skeleton className="h-5 w-72 max-w-full" />
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-12 xl:gap-16">
        <div className="self-start overflow-hidden rounded-panel border border-line bg-surface max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0">
          <div className="px-1 pt-6 pb-5 sm:px-8">
            <DayStripSkeleton />
          </div>
          <div className="border-t border-line px-5 pt-6 pb-5 sm:px-8">
            <SlotPickerSkeleton />
          </div>
        </div>
        <div className="hidden self-start rounded-panel border border-line bg-surface px-5 pt-6 pb-5 lg:block">
          <Skeleton className="h-3.5 w-16" />
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 border-t border-line py-3.5 first:border-t-0"
            >
              <Skeleton className="h-3.5 w-12" />
              <Skeleton className="h-5 w-full" />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
