import type { To } from 'react-router'
import { Link } from 'react-router'

import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import { StickyActionBar } from '../../components/StickyActionBar'
import { buttonClasses } from '../../components/buttonStyles'
import { capitalize } from '../business/format'
import { BookingSlip } from './BookingSlip'
import { formatDayCompact, formatDayLong } from './format'
import { ADMIN_NOTICE } from './messages'

// Ficha lateral (solo escritorio): en móvil la acción vive en la barra inferior.
export function PickerSlip({
  service,
  chosenDay,
  time,
  continueTo,
  isAdmin,
}: {
  service: { name: string; meta: string } | null
  chosenDay: string | null
  time: string | null
  continueTo: To | null
  isAdmin: boolean
}) {
  return (
    <div className="hidden self-start lg:sticky lg:top-8 lg:block">
      <BookingSlip
        variant="picker"
        service={service}
        day={chosenDay ? capitalize(formatDayLong(chosenDay)) : null}
        time={time}
      >
        {isAdmin ? (
          <Notice>{ADMIN_NOTICE}</Notice>
        ) : continueTo ? (
          <Link to={continueTo} className={buttonClasses('primary', 'w-full')}>
            Continuar
          </Link>
        ) : (
          <>
            <p id="continue-hint" className="mb-2 text-sm text-muted">
              Elige día y hora
            </p>
            <Button
              disabled
              aria-describedby="continue-hint"
              className="w-full disabled:cursor-not-allowed disabled:bg-skeleton disabled:text-muted disabled:hover:bg-skeleton"
            >
              Continuar
            </Button>
          </>
        )}
      </BookingSlip>
    </div>
  )
}

// Barra fija inferior (solo móvil), una vez elegida la hora.
export function PickerBar({
  chosenDay,
  time,
  continueTo,
  isAdmin,
}: {
  chosenDay: string
  time: string
  continueTo: To
  isAdmin: boolean
}) {
  return (
    <StickyActionBar>
      {isAdmin ? (
        <p className="text-sm">{ADMIN_NOTICE}</p>
      ) : (
        <>
          <p className="min-w-0 text-sm tabular-nums">
            <span aria-hidden="true" className="font-semibold">
              {formatDayCompact(chosenDay)}
            </span>
            <span className="sr-only">{formatDayLong(chosenDay)}, </span>
            <span aria-hidden="true"> · </span>
            <span className="font-bold">{time}</span>
          </p>
          <Link to={continueTo} className={buttonClasses('primary', 'shrink-0 px-6')}>
            Continuar
          </Link>
        </>
      )}
    </StickyActionBar>
  )
}
