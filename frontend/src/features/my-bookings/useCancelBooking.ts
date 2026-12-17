import { useMutation, useQueryClient } from '@tanstack/react-query'

import { myBookingsQueryKey } from '../auth/session'
import { cancelBooking } from '../booking/bookingApi'
import type { MyBooking } from '../booking/types'
import { availabilityQueryKey } from '../booking/useAvailability'
import { API_LIMIT } from './view'

const upcomingKey = [...myBookingsQueryKey, 'upcoming'] as const
const pastKey = [...myBookingsQueryKey, 'past'] as const

// Sin actualización optimista: la cita solo cambia de lista cuando el servidor confirma. Si
// fallara (p. ej. "faltan menos de 2 horas"), la cita no se movería para luego volver.
export function useCancelBooking() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: cancelBooking,
    // Va aquí (en el hook) y no en el `mutate` del componente: así se ejecuta aunque la tarjeta
    // ya se haya desmontado al desaparecer de la lista.
    onSuccess: (booking) => {
      queryClient.setQueryData<MyBooking[]>(upcomingKey, (list) =>
        list?.filter((item) => item.id !== booking.id),
      )
      // Una cancelada es historial (aunque sea futura): se añade ya, para que no haya un
      // instante en que la cita no esté en ninguna lista. La recarga de onSettled lo corrige.
      queryClient.setQueryData<MyBooking[]>(pastKey, (list) =>
        list
          ? [booking, ...list.filter((item) => item.id !== booking.id)]
              .sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at) || b.id - a.id)
              .slice(0, API_LIMIT) // la API nunca devuelve más
          : list,
      )
    },
    // Con éxito o con error (un 404 o un 409 significan que la lista estaba desfasada). El
    // prefijo cubre las dos listas; 'all' también refresca las inactivas. La hora liberada vuelve
    // a aparecer en /reservar.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: myBookingsQueryKey, refetchType: 'all' })
      void queryClient.invalidateQueries({ queryKey: availabilityQueryKey })
    },
  })
}
