import { useMutation, useQueryClient } from '@tanstack/react-query'

import { myBookingsQueryKey } from '../auth/session'
import { createBooking } from './bookingApi'
import { isLimitError } from './errors'
import { availabilityQueryKey } from './useAvailability'

export function useCreateBooking() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createBooking,
    // Con éxito o con error (un 409 significa que alguien llegó antes): las horas libres
    // cambiaron. Hay un solo profesional, así que una cita ocupa esa hora para todos los
    // servicios: se invalida el prefijo entero y no solo el servicio reservado.
    // No se espera a la recarga (sin `return`): si no, la mutación seguiría "pendiente" mientras
    // la hora desaparece de la lista, y la pantalla de confirmar creería que la hora se perdió
    // antes de mostrar el resultado del POST.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: availabilityQueryKey })
    },
    // "Mis citas": el prefijo cubre las dos listas (próximas e historial). refetchType 'all':
    // durante la reserva esa página no está montada (consultas inactivas) y por defecto solo se
    // refrescan las activas; sin esto "Ver mis citas" pintaría primero la lista vieja.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: myBookingsQueryKey, refetchType: 'all' })
    },
    // Si el tope saltó, la lista en caché estaba desfasada (tenía menos de 3): se refresca para
    // que /reservar y "Mis citas" muestren el tope.
    onError: (error) => {
      if (isLimitError(error)) {
        void queryClient.invalidateQueries({ queryKey: myBookingsQueryKey, refetchType: 'all' })
      }
    },
  })
}
