import { Button } from '../../components/Button'
import { FormAlert } from '../../components/FormAlert'
import { StickyActionBar } from '../../components/StickyActionBar'
import { SHEET_HEADING } from '../../components/sheetStyles'
import { SlipRow } from '../booking/BookingSlip'
import { CHANGE_CUTOFF_HOURS, type BookingView } from '../my-bookings/view'
import { CorrectionRows, CorrectionSummary, type CorrectionValues } from './Correction'

export const LATE_NOTE = `Con esta hora ya no podrás cancelarla ni reprogramarla: faltarán menos de ${CHANGE_CUTOFF_HOURS} horas.`
// Descripción accesible del botón: un único elemento (sr-only) que usan la ficha y la barra.
export const SUMMARY_ID = 'reschedule-summary'

type ActionProps = {
  pending: boolean
  error: Error | null // error de red o del servidor al confirmar: el botón sirve para reintentar
  late: boolean // la hora elegida deja menos de 2 h
  onConfirm: () => void
}

// Ficha lateral (solo escritorio): la cita con el renglón corregido y el botón. En móvil la acción
// vive en la barra inferior.
export function RescheduleSlip({
  view,
  values,
  ...action
}: ActionProps & { view: BookingView; values: CorrectionValues }) {
  const ready = values.afterTime !== null
  return (
    <div className="hidden self-start lg:sticky lg:top-8 lg:block">
      <section
        aria-labelledby="slip-reschedule"
        className="rounded-panel border border-line bg-surface px-5 pt-5 pb-5 sm:pt-6"
      >
        <h2 id="slip-reschedule" className={SHEET_HEADING}>
          Tu cita
        </h2>
        <dl className="mt-2">
          <SlipRow label="Servicio" empty={false}>
            <p className="font-semibold [overflow-wrap:anywhere]">{view.serviceName}</p>
            <p className="text-sm text-muted tabular-nums">
              {view.duration} · {view.price}
            </p>
          </SlipRow>
          <CorrectionRows {...values} />
        </dl>
        <div className="mt-4 grid gap-3">
          {ready && action.late && <p className="text-sm text-muted">{LATE_NOTE}</p>}
          <FormAlert message={action.error ? `No pudimos confirmar el cambio. ${action.error.message}` : null} />
          {ready ? (
            <Button
              aria-describedby={SUMMARY_ID}
              pending={action.pending}
              pendingLabel="Cambiando…"
              className="w-full"
              onClick={action.onConfirm}
            >
              Confirmar cambio
            </Button>
          ) : (
            <>
              <p id="reschedule-hint" className="-mb-1 text-sm text-muted">
                Elige la nueva hora
              </p>
              <Button
                disabled
                aria-describedby="reschedule-hint"
                className="w-full disabled:cursor-not-allowed disabled:bg-skeleton disabled:text-muted disabled:hover:bg-skeleton"
              >
                Confirmar cambio
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}

// Barra fija inferior (solo móvil), una vez elegida la hora. Es más alta que la de reservar
// (dos líneas de texto y, a veces, avisos); StickyActionBar mide su altura real.
export function RescheduleBar({
  values,
  ...action
}: ActionProps & { values: CorrectionValues & { afterTime: string } }) {
  return (
    <StickyActionBar>
      <div className="grid w-full gap-2">
        {action.late && <p className="text-xs text-muted">{LATE_NOTE}</p>}
        <FormAlert message={action.error ? `No pudimos confirmar el cambio. ${action.error.message}` : null} />
        {/* En 320 px el texto y el botón no caben en una fila: el botón baja y ocupa todo el ancho. */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <CorrectionSummary {...values} />
          <Button
            aria-describedby={SUMMARY_ID}
            pending={action.pending}
            pendingLabel="Cambiando…"
            className="w-full shrink-0 sm:w-auto sm:px-5"
            onClick={action.onConfirm}
          >
            Confirmar cambio
          </Button>
        </div>
      </div>
    </StickyActionBar>
  )
}
