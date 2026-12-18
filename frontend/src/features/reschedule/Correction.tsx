import { SlipRow } from '../booking/BookingSlip'
import { formatDayCompact, formatDayLong } from '../booking/format'
import { capitalize } from '../business/format'

// "El renglón corregido": como al corregir una agenda de papel, el valor viejo se tacha con tinta y
// el nuevo se escribe debajo. Solo se tacha lo que cambia (mismo día: el día queda intacto). No usa
// el token `taken`: ese significa "hora ocupada".
const OLD_VALUE = 'text-sm text-muted line-through decoration-2 decoration-tinta tabular-nums'
const NEW_VALUE = 'font-semibold text-ink tabular-nums'

export type CorrectionValues = {
  beforeDay: string // "AAAA-MM-DD"
  beforeTime: string // "09:00 – 09:45"
  afterDay: string // día elegido (si no cambió, es el mismo)
  afterTime: string | null // "15:30 – 16:15"; null mientras no se elija hora
}

function changes({ beforeDay, beforeTime, afterDay, afterTime }: CorrectionValues) {
  return { day: afterDay !== beforeDay, time: afterTime !== null && afterTime !== beforeTime }
}

// Ficha de escritorio: dos renglones (Día y Hora).
export function CorrectionRows(values: CorrectionValues) {
  const changed = changes(values)
  return (
    <>
      <SlipRow label="Día" empty={false}>
        <Line
          changed={changed.day}
          before={capitalize(formatDayLong(values.beforeDay))}
          after={capitalize(formatDayLong(values.afterDay))}
        />
      </SlipRow>
      <SlipRow label="Hora" empty={false}>
        <Line changed={changed.time} before={values.beforeTime} after={values.afterTime ?? values.beforeTime} />
      </SlipRow>
    </>
  )
}

function Line({ changed, before, after }: { changed: boolean; before: string; after: string }) {
  if (!changed) return <p className="font-semibold tabular-nums">{before}</p>
  return (
    <>
      <p>
        <span className="mr-2 text-xs font-semibold tracking-[0.14em] text-muted uppercase">Antes</span>
        <del className={OLD_VALUE}>{before}</del>
      </p>
      <p className={NEW_VALUE}>{after}</p>
    </>
  )
}

// Barra del móvil: lo mismo en dos líneas. Se tacha solo la parte que cambió; la línea nueva
// siempre lleva día y hora.
export function CorrectionSummary(values: CorrectionValues & { afterTime: string }) {
  const changed = changes(values)
  const struck = [
    changed.day ? formatDayCompact(values.beforeDay) : null,
    changed.time ? values.beforeTime.split(' ')[0] : null,
  ].filter(Boolean)
  return (
    <div className="min-w-0 tabular-nums">
      <p className="flex items-baseline gap-1.5 text-xs text-muted">
        <span className="font-semibold tracking-wide uppercase">Antes</span>
        <del className="line-through decoration-2 decoration-tinta">{struck.join(' · ')}</del>
      </p>
      <p className={`text-sm ${NEW_VALUE}`}>
        {formatDayCompact(values.afterDay)} · {values.afterTime.split(' ')[0]}
      </p>
    </div>
  )
}
