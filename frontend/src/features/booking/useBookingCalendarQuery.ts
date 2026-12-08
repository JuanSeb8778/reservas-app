import type { RefObject } from 'react'

import { useZoneError } from '../../lib/useZoneError'
import { useBusinessHours, useBusinessSettings } from '../business/useBusiness'
import { useBookingCalendar } from './useBookingCalendar'

// Lo que necesitan las dos pantallas de la reserva para saber qué días se pueden elegir: la
// configuración (zona horaria), el horario semanal, el calendario resultante y el error de esa
// zona con su botón "Reintentar" (el foco vuelve a `heading` si el reintento sale bien).
export function useBookingCalendarQuery(heading: RefObject<HTMLHeadingElement | null>) {
  const settings = useBusinessSettings()
  const hours = useBusinessHours()
  const timezone = settings.data?.timezone
  const calendar = useBookingCalendar(timezone, hours.data?.ranges)

  const zone = useZoneError(
    {
      data: calendar ?? undefined,
      error: hours.error ?? settings.error,
      isFetching: hours.isFetching || settings.isFetching,
    },
    heading,
    async () => {
      const results = await Promise.all([
        hours.data ? null : hours.refetch(),
        settings.data ? null : settings.refetch(),
      ])
      return { isSuccess: results.every((result) => !result || result.isSuccess) }
    },
  )

  return { settings, hours, timezone, calendar, zone }
}
