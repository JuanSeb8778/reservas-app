import { useEffect, useRef, type KeyboardEvent } from 'react'

import { Button } from '../../components/Button'
import { FormAlert } from '../../components/FormAlert'
import { AlertIcon, InfoIcon } from '../../components/icons'
import { DANGER_ALERT } from '../../components/alertStyles'
import { FOCUS_RING_OUTSET } from '../../components/sheetStyles'
import { buttonClasses } from '../../components/buttonStyles'
import type { CancelFlow, CancelNotice } from './useCancelFlow'
import { CHANGE_CUTOFF_HOURS, type BookingView } from './view'

// Confirmación en el mismo sitio (sin diálogo ni ruta): sustituye al pie de la ficha o ocupa las
// dos columnas de la fila. Al abrirse, el foco pasa a la pregunta.
export function CancelPanel({
  view,
  flow,
  layout,
}: {
  view: BookingView
  flow: CancelFlow
  layout: 'slip' | 'row'
}) {
  const panel = useRef<HTMLDivElement>(null)
  const { pending, error } = flow
  const questionId = `cancel-${view.id}-question`
  const hintId = `cancel-${view.id}-hint`

  // El foco va al grupo (no a la pregunta): el grupo ya se nombra con ella y así no se lee dos veces.
  useEffect(() => panel.current?.focus(), [])

  // Esc cierra, salvo mientras se cancela: no se puede "deshacer" una petición ya enviada.
  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !pending) {
      event.stopPropagation()
      flow.close()
    }
  }

  const placement = layout === 'row' ? 'col-span-2 mt-1' : 'mt-3'
  return (
    <div
      ref={panel}
      role="group"
      tabIndex={-1}
      aria-labelledby={questionId}
      aria-describedby={hintId}
      onKeyDown={handleKeyDown}
      className={`rounded-control border border-transparent bg-paper p-4 forced-colors:border-[CanvasText] ${FOCUS_RING_OUTSET} ${placement}`}
    >
      <p id={questionId} className="font-semibold">
        ¿Cancelar tu cita del {view.dayLong} de {view.start} a {view.end}?
      </p>
      <p id={hintId} className="mt-1 text-sm text-muted">
        La hora quedará libre para otras personas y no podrás recuperarla. Puedes cancelar hasta{' '}
        {CHANGE_CUTOFF_HOURS} horas antes.
      </p>
      {error && (
        <FormAlert className="mt-3" message={`No pudimos cancelar la cita. ${error.message}`} />
      )}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Button
          variant="danger"
          pending={pending}
          pendingLabel="Cancelando…"
          className="w-full sm:w-auto"
          onClick={() => flow.submit(view)}
        >
          Sí, cancelar
        </Button>
        {/* aria-disabled y no disabled: con disabled el foco se perdería a mitad de la petición. */}
        <button
          type="button"
          aria-disabled={pending || undefined}
          onClick={() => {
            if (!pending) flow.close()
          }}
          className={buttonClasses('secondary', 'w-full sm:w-auto')}
        >
          No, mantenerla
        </button>
      </div>
      <p role="status" className="sr-only">
        {pending ? 'Cancelando tu cita…' : ''}
      </p>
    </div>
  )
}

// Resultado de una cancelación, bajo el título de "Próximas". Recibe el foco al aparecer (la cita
// que lo tenía ya no existe) y por eso no lleva role: el foco ya lo anuncia, y con role se leería dos veces.
// `landing`: el aviso es lo primero que debe oírse al llegar a la página (viene de reprogramar). Layout
// mueve el foco al h1 en cada cambio de ruta, salvo que algo lleve data-autofocus.
export function CancelNoticeBanner({ notice, landing = false }: { notice: CancelNotice; landing?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const ok = notice.kind === 'success'
  return (
    <p
      ref={ref}
      tabIndex={-1}
      data-autofocus={landing ? '' : undefined}
      className={`${FOCUS_RING_OUTSET} ${
        ok
          ? 'flex items-start gap-2.5 rounded-control border-l-4 border-tinta bg-paper px-3.5 py-3 text-sm text-ink'
          : DANGER_ALERT
      }`}
    >
      {ok ? (
        <InfoIcon className="mt-0.5 size-4 shrink-0 text-tinta" />
      ) : (
        <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
      )}
      <span>{notice.text}</span>
    </p>
  )
}
