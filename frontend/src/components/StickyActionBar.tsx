import { useEffect, useRef, type ReactNode } from 'react'

// Solo se reserva sitio (scroll-padding) cuando la barra está fija: en móvil y con altura
// suficiente. En escritorio no se ve; en pantallas muy bajas (móvil en horizontal) ocuparía
// media pantalla, así que pasa a ir al final del contenido.
const FIXED_BAR = '(max-width: 63.99rem) and (min-height: 30.01rem)'

// Lo que se deja libre sobre la barra, como mínimo (7 rem, lo que ya se reservaba), y el aire
// extra que se suma a su altura real.
const MIN_PADDING = 112
const BREATHING_ROOM = 16

// Barra de acción fija al borde inferior, solo en móvil (en escritorio la acción vive en la
// ficha lateral). Respeta el área segura de los móviles con "notch" o barra de gestos.
//
// Su altura cambia (dos líneas de texto, un aviso de error, otra anchura de pantalla): en vez de
// adivinar un valor fijo se mide con un ResizeObserver y se publica en dos sitios del documento:
// - scroll-padding-bottom: sin él, al tabular hacia un elemento que queda detrás de la barra el
//   navegador no lo desplazaría lo bastante y el foco quedaría oculto. Debe ir en el contenedor que
//   se desplaza (el documento), no en la página; por eso se pone aquí y se quita al salir.
// - --sticky-bar-height: para que la página pueda dejar relleno inferior suficiente (si no, lo
//   último de la página no podría subir por encima de una barra alta).
export function StickyActionBar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = document.documentElement
    const element = bar.current
    if (!element) return
    const query = window.matchMedia(FIXED_BAR)
    const previous = root.style.scrollPaddingBottom

    const apply = () => {
      if (!query.matches) {
        root.style.scrollPaddingBottom = previous
        root.style.removeProperty('--sticky-bar-height')
        return
      }
      const height = element.getBoundingClientRect().height
      root.style.scrollPaddingBottom = `${Math.max(MIN_PADDING, height + BREATHING_ROOM)}px`
      root.style.setProperty('--sticky-bar-height', `${height}px`)
    }

    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(element)
    query.addEventListener('change', apply)
    // La barra aparece al elegir una hora: la ficha que se acaba de pulsar puede quedar justo
    // debajo de ella. Se vuelve a mostrar el elemento con foco.
    if (query.matches) document.activeElement?.scrollIntoView({ block: 'nearest' })
    return () => {
      observer.disconnect()
      query.removeEventListener('change', apply)
      root.style.scrollPaddingBottom = previous
      root.style.removeProperty('--sticky-bar-height')
    }
  }, [])

  return (
    <div
      ref={bar}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden [@media(max-height:30rem)]:static"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        {children}
      </div>
    </div>
  )
}
