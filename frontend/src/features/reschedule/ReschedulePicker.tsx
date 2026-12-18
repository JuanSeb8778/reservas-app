import type { RefObject } from 'react'

import { Notice } from '../../components/Notice'
import { DaySection } from '../booking/DaySection'
import { formatDayLong, formatSlotTime, splitShiftStarts } from '../booking/format'
import { TimeSection } from '../booking/TimeSection'
import type { RescheduleFlow } from './useRescheduleFlow'
import { RescheduleBar, RescheduleSlip, SUMMARY_ID } from './RescheduleSlip'

// La pantalla principal: la hoja con "Nuevo día" y "Nueva hora" y, al lado (escritorio) o abajo
// (móvil), la cita con su renglón corregido y el botón de confirmar.
export function ReschedulePicker({
  flow,
  dayHeading,
}: {
  flow: RescheduleFlow
  dayHeading: RefObject<HTMLHeadingElement | null>
}) {
  const { picker, calendar, calendarZone } = flow
  const { view, booking, day, zone, chosen, values, busy, rejection } = picker
  if (!calendar || !view || !booking || !day || !values || !zone) return null

  const action = { ...picker.action, late: picker.late }
  const notice = rejection ? (
    <Notice className="mb-4">
      {rejection.kind === 'taken'
        ? `Alguien apartó las ${rejection.time} hace un momento. Tu cita sigue el ${view.dayLong} a las ${view.start}. Elige otra hora.`
        : 'Esa hora ya no se puede reservar; puede que el horario haya cambiado. Elige otra.'}
    </Notice>
  ) : undefined

  return (
    <>
      <p className="max-w-prose text-muted">
        {view.serviceName} · Ahora: {view.dayLong}, {view.range}
      </p>
      {/* El relleno inferior deja sitio a la barra fija del móvil: su altura real la publica
          StickyActionBar en --sticky-bar-height. */}
      <div
        className={`mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-12 lg:pb-0 xl:gap-16 ${
          chosen ? 'pb-[calc(var(--sticky-bar-height,11rem)+1rem)]' : ''
        }`}
      >
        {/* Mientras se envía, nada de lo elegido puede cambiar (inert: ni ratón ni teclado). */}
        <div
          inert={busy}
          className={`self-start overflow-hidden rounded-panel border border-line bg-surface max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0 ${
            busy ? 'opacity-60' : ''
          }`}
        >
          <DaySection
            calendar={calendar}
            day={day}
            zone={calendarZone}
            headingRef={dayHeading}
            currentDay={view.day}
            label="Nuevo día"
            onSelect={picker.selectDay}
          />
          <TimeSection
            serviceId={booking.service.id}
            day={day}
            timezone={zone}
            availability={picker.availability}
            items={picker.items}
            shown={picker.shown}
            selected={picker.selectedTime}
            shiftBreaks={splitShiftStarts(picker.hoursRanges, day)}
            lost={undefined}
            notice={notice}
            label="Nueva hora"
            nextOpenDay={calendar.openDays.find((candidate) => candidate > day)}
            onSelectTime={picker.selectTime}
            onSelectDay={picker.selectDay}
            onPickDefaultDay={picker.pickDefaultDay}
          />
        </div>

        <RescheduleSlip view={view} values={values} {...action} />
      </div>

      {chosen && values.afterTime && (
        <>
          <p id={SUMMARY_ID} className="sr-only">
            Del {view.dayLong} a las {view.start} al {formatDayLong(chosen.day)} a las{' '}
            {formatSlotTime(chosen.slot.starts_at, zone)}
          </p>
          <RescheduleBar values={{ ...values, afterTime: values.afterTime }} {...action} />
        </>
      )}
      <p role="status" className="sr-only">
        {busy ? 'Cambiando tu cita…' : ''}
      </p>
    </>
  )
}
