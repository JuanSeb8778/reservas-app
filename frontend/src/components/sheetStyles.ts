// El foco por programa no muestra anillo (regla global de [tabindex='-1']); donde sí hace falta
// verlo (filas, avisos) se añade este. Inset: las hojas recortan (overflow-hidden) lo que sobresale.
export const FOCUS_RING = 'focus:outline-2 focus:outline-solid focus:outline-tinta focus:-outline-offset-2'

// Igual, pero el anillo se dibuja fuera del elemento (offset positivo): para cajas con texto,
// donde un anillo inset taparía los primeros caracteres.
export const FOCUS_RING_OUTSET =
  'focus:outline-2 focus:outline-solid focus:outline-tinta focus:outline-offset-2'

// Título de cada hoja: una etiqueta pequeña dentro del panel, como el encabezado de una agenda.
export const SHEET_HEADING =
  'scroll-mt-6 font-sans text-xs font-semibold tracking-[0.14em] text-muted uppercase'
