import { useEffect, useRef } from 'react'
import { Link } from 'react-router'

import { AlertIcon } from '../../components/icons'
import { DANGER_ALERT } from '../../components/alertStyles'
import { FOCUS_RING_OUTSET } from '../../components/sheetStyles'
import { linkClasses } from '../../components/buttonStyles'
import { reschedulePath } from '../reschedule/paths'
import type { CancelFlow } from './useCancelFlow'
import { CHANGE_CUTOFF_HOURS, cancelability, type BookingView } from './view'

// Cancelar y reprogramar comparten plazo (CHANGE_CUTOFF en el backend): un solo texto para las dos.
const CUTOFF_TEXT = `Ya no se puede cancelar ni reprogramar desde aquí: faltan menos de ${CHANGE_CUTOFF_HOURS} horas.`

// Lo que hay en el lugar de las acciones: "Reprogramar" y "Cancelar cita", el aviso de que ya es
// tarde para las dos, o nada (la cita está en curso).
export function BookingActions({
  view,
  flow,
  now,
}: {
  view: BookingView
  flow: CancelFlow
  now: Date
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const closedNote = useRef<HTMLParagraphElement>(null)
  const { focusTriggerId, clearFocusTrigger, closedId } = flow
  const closedHere = closedId === view.id

  // Tras cerrar el panel el botón vuelve a existir: el foco regresa a él.
  useEffect(() => {
    if (focusTriggerId === view.id) {
      trigger.current?.focus()
      clearFocusTrigger()
    }
  }, [focusTriggerId, view.id, clearFocusTrigger])

  // El servidor rechazó por el plazo: el aviso ocupa el lugar del botón y recibe el foco.
  useEffect(() => {
    if (closedHere) closedNote.current?.focus()
  }, [closedHere])

  if (closedHere) {
    return (
      <p
        ref={closedNote}
        tabIndex={-1}
        className={`${DANGER_ALERT} ${FOCUS_RING_OUTSET}`}
      >
        <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
        <span>{CUTOFF_TEXT}</span>
      </p>
    )
  }

  const state = cancelability(view, now)
  if (state === 'started') return null
  if (state === 'too-late') return <p className="text-sm text-muted">{CUTOFF_TEXT}</p>

  // Mientras se cancela otra cita (o esta), cambiar de pantalla dejaría la cancelación a medias a la
  // vista: el enlace queda aria-disabled y no navega.
  const blocked = flow.pending
  return (
    <div className="flex flex-wrap items-center gap-x-5">
      <Link
        to={reschedulePath(view.id)}
        aria-disabled={blocked || undefined}
        onClick={(event) => {
          if (blocked) event.preventDefault()
        }}
        className={`${linkClasses} inline-flex min-h-11 items-center aria-disabled:cursor-progress aria-disabled:opacity-50`}
      >
        Reprogramar<span className="sr-only"> cita del {view.dayLong} a las {view.start}</span>
      </Link>
      <button
        ref={trigger}
        id={`cancel-${view.id}-trigger`}
        type="button"
        // aria-disabled (no disabled) mientras otra cita se cancela: sin clics que no hacen nada.
        aria-disabled={flow.pending || undefined}
        onClick={() => flow.open(view)}
        className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-ink underline decoration-2 underline-offset-4 hover:text-tinta aria-disabled:cursor-progress aria-disabled:opacity-50"
      >
        Cancelar cita<span className="sr-only"> del {view.dayLong} a las {view.start}</span>
      </button>
    </div>
  )
}
