import type { ReactNode } from 'react'

import { RadioChip } from '../../components/RadioChip'
import { Skeleton } from '../../components/Skeleton'
import type { SlotGroup } from './format'

const CHIP =
  'h-11 rounded-control border text-[0.9375rem] tabular-nums transition-colors'
// Hora elegida: el resaltador (fondo amarillo suave + trazo inferior) y negrita, más un borde de
// tinta de 2 px. El borde amarillo solo tiene 1,7:1 de contraste con el fondo; el de tinta, más
// de 3:1 (WCAG 1.4.11), y además no depende del color amarillo.
const CHIP_FREE =
  'border-field bg-surface font-semibold not-has-[:checked]:hover:bg-paper has-[:checked]:border-2 has-[:checked]:border-tinta has-[:checked]:bg-highlight-soft has-[:checked]:font-bold has-[:checked]:shadow-[inset_0_-3px_0_var(--color-highlight)]'
// Hora perdida por un 409: tachada y con borde discontinuo (nunca solo el color).
const CHIP_TAKEN = 'border-dashed border-taken font-medium text-taken line-through'
// Hora de la cita que se está moviendo: visible pero no elegible. No usa el estilo de "ocupada"
// (tachada): no está ocupada, es la tuya.
const CHIP_CURRENT = 'border-line bg-paper font-semibold text-ink'

export function SlotPicker({
  groups,
  selected,
  shiftBreaks,
  label = 'Hora',
  onSelect,
}: {
  groups: SlotGroup[]
  shiftBreaks: string[] // horas en que empieza un tramo tras la pausa de un horario partido
  selected: string | null
  label?: string // nombre del grupo para lectores de pantalla
  onSelect: (time: string) => void
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{label}</legend>
      <div className="grid gap-5">
        {groups.map((group) => (
          <div key={group.key} role="group" aria-labelledby={`part-${group.key}`}>
            <p
              id={`part-${group.key}`}
              className="mb-2 text-xs font-semibold tracking-[0.14em] text-muted uppercase"
            >
              {group.label}
            </p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {group.items.map((item, index) => {
                const previous = group.items[index - 1]
                // Corte discontinuo solo en la pausa de un horario partido (el negocio cierra y
                // reabre), como un renglón saltado en la agenda. Los huecos por citas ocupadas
                // no lo llevan: la cuadrícula sigue continua.
                const gap =
                  previous && shiftBreaks.some((start) => previous.time < start && item.time >= start)
                return (
                  <FragmentWithBreak key={item.time} gap={!!gap}>
                    <RadioChip
                      name="hora"
                      value={item.time}
                      checked={!item.taken && !item.current && item.time === selected}
                      disabled={item.taken || item.current}
                      onChange={onSelect}
                      className={`${CHIP} ${item.taken ? CHIP_TAKEN : item.current ? CHIP_CURRENT : CHIP_FREE}`}
                    >
                      {item.current ? (
                        <>
                          <span aria-hidden="true" className="flex flex-col items-center leading-tight">
                            <span>{item.time}</span>
                            <span className="text-[0.6875rem] font-semibold text-muted">Tu cita</span>
                          </span>
                          <span className="sr-only">{item.time}, la hora de tu cita</span>
                        </>
                      ) : item.taken ? (
                        <>
                          <span aria-hidden="true">{item.time}</span>
                          <span className="sr-only">{item.time}, ya no está libre</span>
                        </>
                      ) : (
                        item.time
                      )}
                    </RadioChip>
                  </FragmentWithBreak>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  )
}

function FragmentWithBreak({ gap, children }: { gap: boolean; children: ReactNode }) {
  return (
    <>
      {gap && <span aria-hidden="true" className="col-span-full border-t border-dashed border-field/40" />}
      {children}
    </>
  )
}

// Dos grupos (8 y 4 horas), como una mañana típica y una tarde corta.
export function SlotPickerSkeleton() {
  return (
    <div className="grid gap-5">
      {[8, 4].map((count) => (
        <div key={count}>
          <Skeleton className="mb-2 h-4 w-16" />
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {Array.from({ length: count }, (_, chip) => (
              <Skeleton key={chip} className="h-11 rounded-control" />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
