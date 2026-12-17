import { useQuery } from '@tanstack/react-query'

import { myBookingsQueryKey } from '../auth/session'
import { fetchMyBookings } from '../booking/bookingApi'
import type { BookingScope } from '../booking/types'

// La clave empieza por 'me': al cerrar sesión, clearSessionData borra las citas de la caché.
// `enabled` false: no se pide (p. ej. un administrador no tiene citas y la API respondería 403).
export function useMyBookings(scope: BookingScope, enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...myBookingsQueryKey, scope],
    queryFn: ({ signal }) => fetchMyBookings(scope, signal),
  })
}
