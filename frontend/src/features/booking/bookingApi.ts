// Llamadas a la disponibilidad (pública) y a la creación de citas (solo clientes).
import { apiFetch } from '../../lib/api'
import type { Availability, Booking, BookingInput, BookingScope, MyBooking } from './types'

export function fetchAvailability(serviceId: number, date: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ service_id: String(serviceId), date })
  return apiFetch<Availability>(`/availability?${params}`, { signal })
}

export function createBooking(input: BookingInput) {
  return apiFetch<Booking>('/bookings', { method: 'POST', body: JSON.stringify(input) })
}

// Cancela una cita propia. Cancelar una ya cancelada también responde 200.
export function cancelBooking(id: number) {
  return apiFetch<MyBooking>(`/bookings/${id}/cancel`, { method: 'POST' })
}

// Las citas del usuario de la sesión: próximas o historial (la API devuelve como mucho 50).
export function fetchMyBookings(scope: BookingScope, signal?: AbortSignal) {
  return apiFetch<MyBooking[]>(`/bookings/me?scope=${scope}`, { signal })
}
