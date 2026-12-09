import { useEffect, useRef } from 'react'
import { Link } from 'react-router'

import { Button } from '../../components/Button'
import { buttonClasses } from '../../components/buttonStyles'
import { AlertIcon } from '../../components/icons'
import { DANGER_ALERT } from '../../components/alertStyles'
import { UPCOMING_CAP } from '../my-bookings/view'
import { PICKER_PATH } from './params'

// Mismo texto que el de la API (BookingLimitError), con "esta hora" en vez de "otra".
export const CAP_REACHED_MESSAGE = `Ya tienes ${UPCOMING_CAP} citas por venir, el máximo por persona. Para apartar esta hora, cancela una de ellas.`

// El cliente ya tiene el máximo de citas por venir. La hora sigue libre: la ficha se queda a la
// vista y la salida útil es "Mis citas", que recibe el foco (como en SlotGone).
export function CapReached() {
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => link.current?.focus(), [])
  return (
    <div className="grid justify-items-start gap-4">
      <p
        id="cap-reached"
        className={`${DANGER_ALERT} w-full`}
      >
        <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
        <span>{CAP_REACHED_MESSAGE}</span>
      </p>
      <Link ref={link} to="/mis-citas" aria-describedby="cap-reached" className={buttonClasses('primary')}>
        Ir a mis citas
      </Link>
    </div>
  )
}

// El servicio se archivó (o nunca existió) mientras la persona elegía.
export function ServiceGone() {
  return (
    <div className="grid justify-items-start gap-3">
      <p>Este servicio ya no está disponible.</p>
      <Link to={PICKER_PATH} className={buttonClasses('secondary')}>
        Elegir otro servicio
      </Link>
    </div>
  )
}

// La hora elegida ya no se puede reservar (el horario cambió) antes de intentar confirmar. El
// botón recibe el foco: es lo único útil que queda. Un solo anuncio: el botón lleva el mensaje
// como descripción (aria-describedby), así que el párrafo no necesita role="alert".
export function SlotGone({ onChoose }: { onChoose: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus(), [])
  return (
    <div className="grid justify-items-start gap-4">
      <p
        id="slot-gone"
        className={`${DANGER_ALERT} w-full`}
      >
        <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
        <span>Esa hora ya no se puede reservar; puede que el horario haya cambiado. Elige otra.</span>
      </p>
      <Button ref={button} aria-describedby="slot-gone" onClick={onChoose}>
        Elegir otra hora
      </Button>
    </div>
  )
}
