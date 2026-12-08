// Lo que la página de confirmación pasa a la de "cita apartada" al navegar. Llega como
// `unknown` (el historial puede traer cualquier cosa), así que se valida antes de usarlo.
import type { Booking } from './types'

export type DoneState = {
  booking: Pick<Booking, 'id' | 'starts_at' | 'ends_at'>
  serviceName: string
  serviceSummary: string // "45 min · $25.000"
}

export function readDoneState(state: unknown): DoneState | null {
  if (typeof state !== 'object' || state === null) return null
  const { booking, serviceName, serviceSummary } = state as Record<string, unknown>
  if (typeof booking !== 'object' || booking === null) return null
  const { id, starts_at, ends_at } = booking as Record<string, unknown>
  if (
    typeof id !== 'number' ||
    typeof starts_at !== 'string' ||
    typeof ends_at !== 'string' ||
    Number.isNaN(Date.parse(starts_at)) ||
    Number.isNaN(Date.parse(ends_at)) ||
    typeof serviceName !== 'string' ||
    typeof serviceSummary !== 'string'
  ) {
    return null
  }
  return { booking: { id, starts_at, ends_at }, serviceName, serviceSummary }
}
