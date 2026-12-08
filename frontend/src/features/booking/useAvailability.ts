import { useQuery } from '@tanstack/react-query'

import { fetchAvailability } from './bookingApi'

// Prefijo común: al reservar se invalida todo lo que cuelgue de aquí (ver useCreateBooking).
export const availabilityQueryKey = ['availability'] as const

// Datos públicos: la clave no empieza por 'me', así que se conservan al cerrar sesión.
// `date` es null cuando no hay día reservable (negocio cerrado). No se usa placeholderData: al
// cambiar de día las horas del día anterior serían engañosas, mejor mostrar el skeleton.
export function useAvailability(serviceId: number | null, date: string | null) {
  return useQuery({
    queryKey: [...availabilityQueryKey, serviceId, date],
    // La señal cancela la petición al cambiar de día o salir de la página.
    queryFn: ({ signal }) => fetchAvailability(serviceId!, date!, signal),
    enabled: serviceId !== null && date !== null,
    // Las horas libres cambian cuando alguien reserva, pero no hace falta pedirlas en cada
    // visita: 30 s evitan peticiones repetidas al ir y volver entre elegir y confirmar.
    staleTime: 30_000,
  })
}
