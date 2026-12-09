import { useEffect, useRef } from 'react'
import { Link } from 'react-router'

import { Button } from '../../components/Button'
import { FormAlert } from '../../components/FormAlert'
import { Loadable } from '../../components/Loadable'
import { Notice } from '../../components/Notice'
import { Skeleton } from '../../components/Skeleton'
import { buttonClasses } from '../../components/buttonStyles'
import { AlertIcon } from '../../components/icons'
import { DANGER_ALERT } from '../../components/alertStyles'
import type { Session } from '../auth/useSession'
import { conflictStatus, isLimitError } from './errors'
import { ADMIN_NOTICE } from './messages'
import { CapReached } from './StateBlocks'
import type { useCreateBooking } from './useCreateBooking'

// Qué hace la persona bajo la ficha: iniciar sesión, (si es admin) volver al panel, o confirmar.
export function ConfirmActions({
  session,
  create,
  time,
  from,
  onConfirm,
  onChooseAnother,
}: {
  session: Session
  create: ReturnType<typeof useCreateBooking>
  time: string // "10:30"
  from: string // ruta a la que volver tras iniciar sesión
  onConfirm: () => void
  onChooseAnother: (conflictStatus: 409 | 422) => void
}) {
  const conflict = conflictStatus(create.error)
  const limitReached = isLimitError(create.error)

  // Tras un 409/422 el botón "Elegir otra hora" recibe el foco: es lo único útil que queda.
  const chooseAnother = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (conflict) chooseAnother.current?.focus()
  }, [conflict])

  if (session.status === 'loading') {
    return (
      <Loadable pending label="Comprobando tu sesión…" skeleton={<Skeleton className="h-11 w-full sm:w-56" />}>
        {null}
      </Loadable>
    )
  }

  if (session.status === 'anonymous') {
    return (
      <div className="grid gap-4">
        <Notice>Para apartar la hora necesitas una cuenta. Al volver, tu elección seguirá aquí.</Notice>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            to="/login"
            state={{ from, notice: 'Inicia sesión para confirmar tu cita.' }}
            className={buttonClasses('primary')}
          >
            Iniciar sesión para confirmar
          </Link>
          <Link to="/registro" state={{ from }} className={buttonClasses('secondary')}>
            Crear cuenta
          </Link>
        </div>
      </div>
    )
  }

  if (session.user.role === 'admin') {
    return (
      <div className="grid justify-items-start gap-4">
        <Notice>{ADMIN_NOTICE}</Notice>
        <Link to="/admin" className={buttonClasses('secondary')}>
          Ir al panel
        </Link>
      </div>
    )
  }

  return (
    <div className="grid gap-4">
      {limitReached ? (
        <CapReached />
      ) : conflict ? (
        <>
          {/* Un solo anuncio: el botón enfocado lleva este mensaje como descripción. */}
          <p
            id="booking-conflict"
            className={DANGER_ALERT}
          >
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
            <span>
              {conflict === 409
                ? `Alguien apartó las ${time} hace un momento. Elige otra hora: las demás siguen libres.`
                : 'Esa hora ya no se puede reservar; puede que el horario haya cambiado. Elige otra.'}
            </span>
          </p>
          <Button
            ref={chooseAnother}
            aria-describedby="booking-conflict"
            className="w-full sm:w-auto sm:justify-self-start"
            onClick={() => onChooseAnother(conflict)}
          >
            Elegir otra hora
          </Button>
        </>
      ) : (
        <>
          {/* Errores de red o del servidor: el botón sigue ahí para reintentar. */}
          <FormAlert message={create.error?.message} />
          <Button
            pending={create.isPending}
            pendingLabel="Apartando…"
            className="w-full sm:w-auto sm:justify-self-start sm:px-8"
            onClick={onConfirm}
          >
            Confirmar cita
          </Button>
        </>
      )}
      <p role="status" className="sr-only">
        {create.isPending ? 'Apartando tu hora…' : ''}
      </p>
    </div>
  )
}
