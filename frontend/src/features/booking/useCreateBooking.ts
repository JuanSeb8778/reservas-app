import { useMutation, useQueryClient } from '@tanstack/react-query'

import { userDataKey } from '../auth/session'
import { createBooking } from './bookingApi'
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
    // Para la futura lista "Mis citas" (las claves de datos del usuario empiezan por 'me').
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...userDataKey, 'bookings'] })
    },
  })
}
