import { formatSlotTime, type SlotItem } from './format'
import type { Availability, Slot } from './types'

// Las horas se formatean y se comparan con la zona que trae la propia respuesta
// (`availability.timezone`), no con la de la configuración en caché: son los datos de esa zona.
//
// La hora "HH:MM" identifica un hueco dentro de un día: el backend devuelve una hora repetida
// por el cambio de horario de verano (p. ej. la 01:30 que ocurre dos veces) una sola vez.

// `current`: al reprogramar, la hora de la propia cita (solo en el día de la cita). La API no la
// cuenta como ocupada, así que sale libre: aquí se marca y se saca de `items` (las horas que de
// verdad se pueden elegir y contar), pero sigue en `shown` para que se vea en su sitio.
export function slotItems(data: Availability | undefined, lost?: string, current?: string) {
  if (!data) return { items: [] as SlotItem[], shown: [] as SlotItem[] }
  const all: SlotItem[] = data.slots.map((slot) => ({ time: formatSlotTime(slot.starts_at, data.timezone) }))
  const items = all.filter((item) => item.time !== current)
  // Hora que se perdió por un 409: se muestra tachada y en su sitio, si ya no está en la lista.
  const extra: SlotItem[] = []
  if (current) extra.push({ time: current, current: true })
  if (lost && lost !== current && !items.some((item) => item.time === lost)) extra.push({ time: lost, taken: true })
  const shown = extra.length > 0 ? [...items, ...extra].sort((a, b) => a.time.localeCompare(b.time)) : items
  return { items, shown }
}

export function findSlot(data: Availability | undefined, time: string): Slot | undefined {
  return data?.slots.find((slot) => formatSlotTime(slot.starts_at, data.timezone) === time)
}
