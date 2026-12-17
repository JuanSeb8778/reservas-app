// Clases de botón compartidas por <Button> y por enlaces que se ven como botones (<Link>).
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

const base =
  'relative inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-control px-4 text-[0.9375rem] font-semibold transition-colors duration-150 aria-disabled:cursor-progress forced-colors:border-[ButtonText]'

const variants: Record<ButtonVariant, string> = {
  // Borde transparente: sin fondos (modo de alto contraste) el botón conserva su contorno.
  primary: 'border border-transparent bg-tinta text-white hover:bg-tinta-hover',
  secondary: 'border border-field bg-surface text-ink hover:bg-paper',
  // Acción destructiva (p. ej. cancelar una cita). Texto blanco sobre danger: 6.5:1.
  // forced-colors:border-2: sin colores de fondo se distingue del secundario por el borde grueso.
  danger: 'border border-transparent bg-danger text-white hover:bg-danger-hover forced-colors:border-2',
  ghost: 'border border-transparent text-ink hover:bg-ink/5',
}

export function buttonClasses(variant: ButtonVariant = 'primary', className = '') {
  return `${base} ${variants[variant]} ${className}`
}

// Enlace de texto dentro de una frase o junto a un título.
export const linkClasses =
  'font-semibold text-tinta underline decoration-2 underline-offset-4 hover:text-tinta-hover'
