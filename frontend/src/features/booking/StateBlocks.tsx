import { useEffect, useRef } from 'react'
import { Link } from 'react-router'

import { Button } from '../../components/Button'
import { buttonClasses } from '../../components/buttonStyles'
import { AlertIcon } from '../../components/icons'
import { PICKER_PATH } from './params'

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
        className="flex w-full items-start gap-2.5 rounded-control border-l-4 border-danger bg-danger-soft px-3.5 py-3 text-sm text-ink"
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
