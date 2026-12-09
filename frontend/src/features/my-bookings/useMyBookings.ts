import { useQuery } from '@tanstack/react-query'

import { myBookingsQueryKey } from '../auth/session'
import { fetchMyBookings } from '../booking/bookingApi'
import type { BookingScope } from '../booking/types'

// La clave empieza por 'me': al cerrar sesión, clearSessionData borra las citas de la caché.
export function useMyBookings(scope: BookingScope) {
  return useQuery({
    queryKey: [...myBookingsQueryKey, scope],
    queryFn: ({ signal }) => fetchMyBookings(scope, signal),
  })
}
