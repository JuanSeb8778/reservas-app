// Lo que elige el usuario vive en la URL (?servicio=3&dia=2026-12-15&hora=10:30): se puede
// compartir, recargar, y al iniciar sesión se vuelve exactamente a la misma elección.
// La URL la puede escribir cualquiera: cada valor se sanea al leerlo y lo inválido es null.
import { isIsoDay, isTimeOfDay } from './format'

const MAX_SERVICE_ID = 2_147_483_647 // mismo tope que el backend (columna INTEGER)

export type BookingParams = {
  serviceId: number | null
  day: string | null // "AAAA-MM-DD"; aún sin comprobar que sea reservable
  time: string | null // "HH:MM" en la zona del negocio; aún sin comprobar que esté libre
}

export function readBookingParams(search: URLSearchParams): BookingParams {
  const rawService = search.get('servicio')
  const serviceId = rawService && /^\d{1,10}$/.test(rawService) ? Number(rawService) : null
  const rawDay = search.get('dia')
  const rawTime = search.get('hora')
  return {
    serviceId: serviceId !== null && serviceId >= 1 && serviceId <= MAX_SERVICE_ID ? serviceId : null,
    day: isIsoDay(rawDay) ? rawDay : null,
    time: isTimeOfDay(rawTime) ? rawTime : null,
  }
}

export function bookingSearch({ serviceId, day, time }: Partial<BookingParams>): string {
  const params = new URLSearchParams()
  if (serviceId) params.set('servicio', String(serviceId))
  if (day) params.set('dia', day)
  if (time) params.set('hora', time)
  const text = params.toString()
  return text ? `?${text}` : ''
}

export const PICKER_PATH = '/reservar'
export const CONFIRM_PATH = '/reservar/confirmar'
export const DONE_PATH = '/reservar/listo'
