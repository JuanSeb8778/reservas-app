import { ChevronLeftIcon, ChevronRightIcon } from '../../components/icons'
import { RadioChip } from '../../components/RadioChip'
import { Skeleton } from '../../components/Skeleton'
import { formatDayLong, formatWeekdayShort, formatWeekRange, formatWeekRangeSpoken, weekDays, weekdayOf, weekStart } from './format'

const PAGE_BUTTON =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-control border border-field bg-surface text-ink transition-colors hover:bg-paper aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:text-field aria-disabled:hover:bg-surface'

// Una semana (lunes a domingo) como una fila de la agenda. Los días fuera del rango reservable
// quedan en blanco; los cerrados, tachados con borde discontinuo; el elegido, en tinta.
export function DayStrip({
  selected,
  today,
  lastDay,
  openWeekdays,
  currentDay,
  label = 'Día',
  previous,
  next,
  onSelect,
}: {
  selected: string
  today: string
  lastDay: string // último día reservable (hoy + 60)
  openWeekdays: ReadonlySet<number>
  currentDay?: string // día de la cita que se está moviendo: lleva la etiqueta "Cita"
  label?: string // nombre del grupo para lectores de pantalla
  previous: string | null // día al que salta "Semana anterior" (null: no hay)
  next: string | null
  onSelect: (day: string) => void
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-3 sm:px-0">
        {/* aria-disabled (y no disabled): el botón no pierde el foco al llegar al final del rango. */}
        <button
          type="button"
          aria-label="Semana anterior"
          aria-disabled={previous === null || undefined}
          onClick={() => previous && onSelect(previous)}
          className={PAGE_BUTTON}
        >
          <ChevronLeftIcon />
        </button>
        <p aria-live="polite" className="text-center font-semibold tabular-nums">
          <span aria-hidden="true">{formatWeekRange(weekStart(selected))}</span>
          <span className="sr-only">{formatWeekRangeSpoken(weekStart(selected))}</span>
        </p>
        <button
          type="button"
          aria-label="Semana siguiente"
          aria-disabled={next === null || undefined}
          onClick={() => next && onSelect(next)}
          className={PAGE_BUTTON}
        >
          <ChevronRightIcon />
        </button>
      </div>

      <fieldset className="mt-3 min-w-0">
        <legend className="sr-only">{label}</legend>
        <div className="grid grid-cols-7 gap-px min-[22.5rem]:gap-0.5 sm:gap-2">
          {weekDays(selected).map((day) => {
            if (day < today || day > lastDay) {
              // Fuera del rango reservable: hueco en blanco, sin control.
              return <span key={day} aria-hidden="true" className="min-h-16" />
            }
            return (
              <DayCell
                key={day}
                day={day}
                isToday={day === today}
                isCurrent={day === currentDay}
                closed={!openWeekdays.has(weekdayOf(day))}
                checked={day === selected}
                onSelect={onSelect}
              />
            )
          })}
        </div>
      </fieldset>
    </div>
  )
}

function DayCell({
  day,
  isToday,
  isCurrent,
  closed,
  checked,
  onSelect,
}: {
  day: string
  isToday: boolean
  isCurrent: boolean
  closed: boolean
  checked: boolean
  onSelect: (day: string) => void
}) {
  const styles = closed
    ? 'border border-dashed border-taken text-taken'
    : 'border border-field bg-surface not-has-[:checked]:hover:bg-paper has-[:checked]:border-tinta has-[:checked]:bg-tinta has-[:checked]:text-white'

  return (
    <RadioChip
      name="dia"
      value={day}
      checked={checked}
      disabled={closed}
      onChange={onSelect}
      className={`min-h-16 rounded-control transition-colors ${styles}`}
    >
      {/* El texto visual es corto ("Lun 15"); el lector de pantalla oye la fecha completa. */}
      <span className="sr-only">
        {formatDayLong(day)}
        {isToday ? ', hoy' : ''}
        {isCurrent ? ', día de tu cita' : ''}
        {closed ? ', cerrado' : ''}
      </span>
      <span aria-hidden="true" className="flex flex-col items-center">
        <span className="flex flex-col items-center sm:flex-row sm:gap-1.5">
          <span className="text-xs font-medium">{formatWeekdayShort(day)}</span>
          <span className={`text-lg leading-6 font-bold tabular-nums ${closed ? 'line-through' : ''}`}>
            {Number(day.slice(8))}
          </span>
        </span>
        {/* Altura fija: así los números quedan alineados con o sin la etiqueta "Hoy". */}
        <span className="h-4 text-xs leading-4 font-semibold">{isToday ? 'Hoy' : isCurrent ? 'Cita' : ''}</span>
      </span>
    </RadioChip>
  )
}

export function DayStripSkeleton() {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="size-11" />
        <Skeleton className="h-5 w-40" />
        <Skeleton className="size-11" />
      </div>
      <div className="mt-3 grid grid-cols-7 gap-px min-[22.5rem]:gap-0.5 sm:gap-2">
        {[0, 1, 2, 3, 4, 5, 6].map((cell) => (
          <Skeleton key={cell} className="h-16 rounded-control" />
        ))}
      </div>
    </div>
  )
}
