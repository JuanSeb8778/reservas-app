import { formatSlotTime, type SlotItem } from './format'
import type { Availability, Slot } from './types'

// Las horas se formatean y se comparan con la zona que trae la propia respuesta
// (`availability.timezone`), no con la de la configuración en caché: son los datos de esa zona.
//
// La hora "HH:MM" identifica un hueco dentro de un día: el backend devuelve una hora repetida
// por el cambio de horario de verano (p. ej. la 01:30 que ocurre dos veces) una sola vez.

export function slotItems(data: Availability | undefined, lost?: string) {
  if (!data) return { items: [] as SlotItem[], shown: [] as SlotItem[] }
  const items: SlotItem[] = data.slots.map((slot) => ({ time: formatSlotTime(slot.starts_at, data.timezone) }))
  // Hora que se perdió por un 409: se muestra tachada y en su sitio, si ya no está en la lista.
  const shown =
    lost && !items.some((item) => item.time === lost)
      ? [...items, { time: lost, taken: true }].sort((a, b) => a.time.localeCompare(b.time))
      : items
  return { items, shown }
}

export function findSlot(data: Availability | undefined, time: string): Slot | undefined {
  return data?.slots.find((slot) => formatSlotTime(slot.starts_at, data.timezone) === time)
}
