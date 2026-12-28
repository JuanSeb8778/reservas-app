import { useMutation, useQueryClient } from '@tanstack/react-query'

import { myBookingsQueryKey } from '../auth/session'
import { rescheduleBooking } from '../booking/bookingApi'
import type { MyBooking } from '../booking/types'
import { availabilityQueryKey } from '../booking/useAvailability'
import { bookingAvailabilityQueryKey } from './useBookingAvailability'

const upcomingKey = [...myBookingsQueryKey, 'upcoming'] as const

// Como la cancelación, sin actualización optimista: la cita cambia de hora solo cuando el
// servidor lo confirma.
export function useRescheduleBooking() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: rescheduleBooking,
    // En el hook (y no en el `mutate` de la página) para que corra aunque la página ya no esté.
    // La respuesta sustituye a la cita y la lista se reordena: "Mis citas" no enseña la hora vieja.
    onSuccess: (booking) => {
      queryClient.setQueryData<MyBooking[]>(upcomingKey, (list) =>
        list
          ?.map((item) => (item.id === booking.id ? booking : item))
          .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id - b.id),
      )
    },
    // Con éxito o con error (un 409 o un 404 significan que lo que se veía estaba desfasado): se
    // refrescan las citas (también las inactivas), las horas públicas y las de esta cita. Sin
    // `return`: la mutación no debe seguir "pendiente" mientras se recargan las listas.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: myBookingsQueryKey, refetchType: 'all' })
      void queryClient.invalidateQueries({ queryKey: availabilityQueryKey })
      void queryClient.invalidateQueries({ queryKey: bookingAvailabilityQueryKey })
    },
  })
}
