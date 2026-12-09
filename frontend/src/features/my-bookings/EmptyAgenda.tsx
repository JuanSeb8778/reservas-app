import { Link } from 'react-router'

import { buttonClasses } from '../../components/buttonStyles'
import { PICKER_PATH } from '../booking/params'

// Horas de ejemplo para dibujar la hoja vacía de la agenda (decorativas).
const EMPTY_ROWS = ['09:00', '09:30', '10:00', '10:30']

// Sin ninguna cita: hoja de agenda en blanco. Aquí vive el resaltador de la página.
export function EmptyAgenda() {
  return (
    <section
      aria-labelledby="empty-bookings"
      className="max-w-3xl overflow-hidden rounded-panel border border-line bg-surface"
    >
      <div className="px-5 pt-6 sm:px-8 sm:pt-8">
        <h2 id="empty-bookings" className="text-2xl font-bold">
          Tu agenda está <span className="marker">libre</span>
        </h2>
        <p className="mt-2 max-w-prose text-muted">
          Cuando reserves una cita, aquí verás su día y su hora.
        </p>
        <Link to={PICKER_PATH} className={buttonClasses('primary', 'mt-5 w-full sm:w-auto')}>
          Reservar una cita
        </Link>
      </div>
      <ol aria-hidden="true" className="mt-6">
        {EMPTY_ROWS.map((time) => (
          <li
            key={time}
            className="grid h-12 grid-cols-[4.5rem_minmax(0,1fr)] items-center border-t border-line px-5 sm:px-8"
          >
            <span className="text-sm text-muted tabular-nums">{time}</span>
            <span className="border-t border-dashed border-line" />
          </li>
        ))}
      </ol>
    </section>
  )
}
