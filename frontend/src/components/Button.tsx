import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react'

import { buttonClasses, type ButtonVariant } from './buttonStyles'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  pending?: boolean
  pendingLabel?: string
  // En React 19 `ref` llega como una prop más: permite mover el foco al botón.
  ref?: Ref<HTMLButtonElement>
}

// Mientras `pending`, el botón no usa `disabled`: con disabled el foco se pierde y los
// lectores de pantalla dejan de encontrarlo. Se marca aria-disabled y se ignoran los clics
// (también el envío con Enter, que el navegador convierte en un clic en el botón).
export function Button({
  variant = 'primary',
  pending = false,
  pendingLabel,
  className = '',
  type = 'button',
  onClick,
  children,
  ...props
}: ButtonProps) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (pending) {
      event.preventDefault()
      return
    }
    onClick?.(event)
  }

  return (
    <button
      {...props}
      type={type}
      aria-disabled={pending || undefined}
      onClick={handleClick}
      className={buttonClasses(variant, className)}
    >
      {/* Las dos etiquetas ocupan la misma celda: el botón no cambia de ancho al cambiar el
          texto. La de "pendiente" es solo visual (aria-hidden) y la normal se oculta con
          opacity (no con visibility), así el nombre del botón para lectores de pantalla no
          cambia; el progreso lo anuncia un role="status" de la página. */}
      <span className="grid">
        <span className={`col-start-1 row-start-1 ${pending && pendingLabel ? 'opacity-0' : ''}`}>
          {children}
        </span>
        {pendingLabel && (
          <span aria-hidden="true" className={`col-start-1 row-start-1 ${pending ? '' : 'invisible'}`}>
            {pendingLabel}
          </span>
        )}
      </span>
      {pending && (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
          <span className="block h-full w-full bg-linear-to-r from-transparent via-white/90 to-transparent motion-safe:animate-shimmer" />
        </span>
      )}
    </button>
  )
}
