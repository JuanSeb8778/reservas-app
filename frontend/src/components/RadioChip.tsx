import type { ReactNode } from 'react'

type RadioChipProps = {
  name: string
  value: string
  checked: boolean
  onChange: (value: string) => void
  disabled?: boolean
  // Aspecto de la ficha. El estado marcado se escribe con `has-[:checked]:` y el deshabilitado
  // con `has-[:disabled]:`: así el estilo vive junto al uso y este componente no sabe de colores.
  className?: string
  children: ReactNode
}

// Opción de un grupo de radios con aspecto de ficha. El radio nativo queda oculto solo para la
// vista (sr-only), no para el teclado ni los lectores de pantalla: se obtienen gratis las flechas,
// la pertenencia al grupo y el anuncio "1 de 7". El anillo de foco va en la etiqueta, que es lo
// que se ve. En modo de alto contraste (forced-colors) los fondos desaparecen, así que la opción
// marcada se señala con un contorno del color del sistema.
export function RadioChip({
  name,
  value,
  checked,
  onChange,
  disabled = false,
  className = '',
  children,
}: RadioChipProps) {
  return (
    <label
      className={`relative flex cursor-pointer items-center justify-center has-[:disabled]:cursor-not-allowed forced-colors:has-[:checked]:-outline-offset-1 forced-colors:has-[:checked]:outline-3 forced-colors:has-[:checked]:outline-[Highlight] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-tinta ${className}`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onChange(value)}
        className="sr-only"
      />
      {children}
    </label>
  )
}
