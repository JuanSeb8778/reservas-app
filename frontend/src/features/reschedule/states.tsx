import { useEffect, useRef } from 'react'
import { Link } from 'react-router'

import { DANGER_ALERT } from '../../components/alertStyles'
import { buttonClasses } from '../../components/buttonStyles'
import { AlertIcon } from '../../components/icons'
import { Skeleton } from '../../components/Skeleton'
import { DayStripSkeleton } from '../booking/DayStrip'
import { SlotPickerSkeleton } from '../booking/SlotPicker'
import { CHANGE_CUTOFF_HOURS } from '../my-bookings/view'

// Ya no se puede reprogramar (faltan menos de 2 h, ya sea por el reloj o porque el servidor lo
// rechazó). El botón recibe el foco, que es lo único útil que queda, y lleva el mensaje como
// descripción (como SlotGone): un solo anuncio.
export function RescheduleClosed({ when }: { when: string | null }) {
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => link.current?.focus(), [])
  return (
    <div className="grid justify-items-start gap-4">
      <p id="reschedule-closed" className={`${DANGER_ALERT} w-full`}>
        <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
        <span>
          Ya no se puede reprogramar: faltan menos de {CHANGE_CUTOFF_HOURS} horas.
          {when && ` Tu cita sigue el ${when}.`}
        </span>
      </p>
      <Link ref={link} to="/mis-citas" aria-describedby="reschedule-closed" className={buttonClasses('primary')}>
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

// No está entre las próximas: no existe, es de otra persona, se canceló o ya pasó.
export function RescheduleNotFound() {
  return (
    <div className="grid justify-items-start gap-4">
      <p className="max-w-prose text-lg">
        No encontramos esta cita entre las próximas. Puede que esté cancelada o que ya haya pasado.
      </p>
      <Link to="/mis-citas" className={buttonClasses('secondary')}>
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
