import { useQuery } from '@tanstack/react-query'

import { userDataKey } from '../auth/session'
import { fetchBookingAvailability } from '../booking/bookingApi'

// Empieza por 'me' (son horas de una cita propia): al cerrar sesión se borran de la caché.
export const bookingAvailabilityQueryKey = [...userDataKey, 'booking-availability'] as const

// Horas libres de un día para mover la cita `bookingId`. Como useAvailability, no usa
// placeholderData: al cambiar de día las horas del anterior serían engañosas.
export function useBookingAvailability(bookingId: number | null, date: string | null) {
  return useQuery({
    queryKey: [...bookingAvailabilityQueryKey, bookingId, date],
    queryFn: ({ signal }) => fetchBookingAvailability(bookingId!, date!, signal),
    enabled: bookingId !== null && date !== null,
  })
}
