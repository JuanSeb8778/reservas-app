import { useMemo } from 'react'

import type { BusinessHoursRange } from '../business/types'
import { addDays, bookableDays, MAX_DAYS_AHEAD, todayInTimezone, weekdayOf } from './format'

// El calendario reservable: qué días se pueden elegir. Todo se calcula en la zona del negocio.
// Es null mientras no se conozcan la zona y el horario.
export type BookingCalendar = {
  today: string
  lastDay: string // hoy + MAX_DAYS_AHEAD
  openWeekdays: ReadonlySet<number> // 0 = lunes … 6 = domingo
  openDays: string[] // días reservables y abiertos, en orden
  hasHours: boolean // el negocio publicó algún horario
}

export function useBookingCalendar(
  timezone: string | undefined,
  ranges: BusinessHoursRange[] | undefined,
): BookingCalendar | null {
  const today = timezone ? todayInTimezone(timezone) : null
  return useMemo(() => {
    if (!timezone || !today || !ranges) return null
    const openWeekdays = new Set(ranges.map((range) => range.weekday))
    const openDays = bookableDays(timezone).filter((day) => openWeekdays.has(weekdayOf(day)))
    return {
      today,
      lastDay: addDays(today, MAX_DAYS_AHEAD),
      openWeekdays,
      openDays,
      hasHours: ranges.length > 0,
    }
    // `today` en las dependencias: si la página queda abierta pasada la medianoche, el
    // calendario se recalcula en el siguiente render.
  }, [timezone, today, ranges])
}
