import { InfoIcon } from '../../components/icons'
import { timezoneLabel } from '../business/format'
import { relativeDays, type BookingView } from './view'

// Frase de apertura bajo el título. El resaltador (único de la página) marca cuándo es la
// próxima cita; si no hay citas, pasa a la hoja vacía.
export function Lead({
  name,
  next,
  daysToNext,
  inProgress,
  last,
}: {
  name: string
  next?: BookingView
  daysToNext: number
  inProgress: boolean
  last?: BookingView
}) {
  const hello = name ? `Hola, ${name}. ` : ''
  const when = relativeDays(daysToNext)

  let body
  if (next && inProgress) {
    body = (
      <>
        Tu cita de hoy está <span className="marker">en curso</span> ({next.range}).
      </>
    )
  } else if (next && daysToNext === 0) {
    body = (
      <>
        Tu próxima cita es <span className="marker">hoy</span> a las {next.start}.
      </>
    )
  } else if (next) {
    body = (
      <>
        Tu próxima cita es el {next.dayLong}
        {when && (
          <>
            , <span className="marker">{when}</span>
          </>
        )}
        .
      </>
    )
  } else if (last) {
    body = <>Tu última cita fue el {last.dayLong}.</>
  } else {
    // Solo hay citas canceladas: sin esto la frase quedaría en "Hola, Ana." a secas.
    body = <>No tienes citas por venir.</>
  }

  // overflow-wrap:anywhere: un nombre larguísimo sin espacios no desborda la pantalla.
  return (
    <p className="mt-2 max-w-prose text-lg [overflow-wrap:anywhere]">
      {hello}
      {body}
    </p>
  )
}

export function TimezoneNote({ timezone }: { timezone: string }) {
  return (
    <p className="mt-2 flex items-start gap-1.5 text-sm text-muted">
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-tinta" />
      <span>Las horas están en la zona del negocio ({timezoneLabel(timezone)}).</span>
    </p>
  )
}
