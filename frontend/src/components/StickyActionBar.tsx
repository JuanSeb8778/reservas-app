import { useEffect, type ReactNode } from 'react'

// Solo se reserva sitio (scroll-padding) cuando la barra está fija: en móvil y con altura
// suficiente. En escritorio no se ve; en pantallas muy bajas (móvil en horizontal) ocuparía
// media pantalla, así que pasa a ir al final del contenido.
const FIXED_BAR = '(max-width: 63.99rem) and (min-height: 30.01rem)'

// Barra de acción fija al borde inferior, solo en móvil (en escritorio la acción vive en la
// ficha lateral). Respeta el área segura de los móviles con "notch" o barra de gestos.
// `scrollPadding`: alto que reserva el scroll-padding; una barra más alta (p. ej. con dos líneas de
// texto) necesita más.
export function StickyActionBar({
  children,
  scrollPadding = '7rem',
}: {
  children: ReactNode
  scrollPadding?: string
}) {
  // Sin scroll-padding, al tabular hacia un elemento que queda detrás de la barra el navegador
  // no lo desplazaría lo bastante y el foco quedaría oculto. scroll-padding debe ir en el
  // contenedor que se desplaza (el documento), no en la página; por eso se pone aquí y se quita
  // al salir o al dejar de estar fija.
  useEffect(() => {
    const root = document.documentElement
    const query = window.matchMedia(FIXED_BAR)
    const previous = root.style.scrollPaddingBottom
    const apply = () => {
      root.style.scrollPaddingBottom = query.matches ? scrollPadding : previous
    }
    apply()
    query.addEventListener('change', apply)
    // La barra aparece al elegir una hora: la ficha que se acaba de pulsar puede quedar justo
    // debajo de ella. Se vuelve a mostrar el elemento con foco.
    if (query.matches) document.activeElement?.scrollIntoView({ block: 'nearest' })
    return () => {
      query.removeEventListener('change', apply)
      root.style.scrollPaddingBottom = previous
    }
  }, [scrollPadding])

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden [@media(max-height:30rem)]:static">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        {children}
      </div>
    </div>
  )
}
