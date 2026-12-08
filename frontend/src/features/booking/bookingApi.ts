// Llamadas a la disponibilidad (pública) y a la creación de citas (solo clientes).
import { apiFetch } from '../../lib/api'
import type { Availability, Booking, BookingInput } from './types'

export function fetchAvailability(serviceId: number, date: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ service_id: String(serviceId), date })
  return apiFetch<Availability>(`/availability?${params}`, { signal })
}

export function createBooking(input: BookingInput) {
  return apiFetch<Booking>('/bookings', { method: 'POST', body: JSON.stringify(input) })
}
