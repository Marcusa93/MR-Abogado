// Formularios en el celular, para toda la app sin tocar cada pantalla:
// 1. Teclado en pantalla: --vv-top y --teclado dicen qué parte de la pantalla queda libre; los cuadros de carga se
//    acomodan arriba del teclado (CSS en index.css, «Formularios sobre el teclado») y el campo tocado se lleva a la vista.
// 2. Teclado que corresponde: antes de que se abra (al tocar), un campo de texto de teléfono pide el teclado de teléfono;
//    el de correo, el de la @; DNI y los números, el numérico. Si el campo ya dice su inputmode, se respeta.

const TACTIL = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

function medirTeclado() {
  const vv = window.visualViewport
  if (!vv) return
  const abajo = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
  const root = document.documentElement.style
  // Por debajo de 80 px es la barra del navegador, no el teclado.
  root.setProperty('--teclado', abajo > 80 ? `${Math.round(abajo)}px` : '0px')
  root.setProperty('--vv-top', `${Math.round(Math.max(0, vv.offsetTop))}px`)
}

function etiqueta(el: HTMLInputElement): string {
  const propia = el.labels?.[0]?.textContent
  if (propia) return propia
  const prev = el.previousElementSibling
  if (prev?.tagName === 'LABEL') return prev.textContent ?? ''
  return el.parentElement?.querySelector('label')?.textContent ?? ''
}

const RE_MAIL = /\b(e-?mail|correo)\b/
const RE_TEL = /(tel[eé]fono|celular|whats ?app|\btel\b)/
const RE_DNI = /\b(dni|documento)\b/

function ponerPista(el: HTMLInputElement) {
  if (el.dataset.pista) return
  el.dataset.pista = '1'
  if (el.hasAttribute('inputmode') || el.readOnly || el.disabled) return

  if (el.type === 'number') {
    el.inputMode = /^(any|\d*\.\d+)$/.test(el.step) ? 'decimal' : 'numeric'
    return
  }
  if (el.type !== 'text') return
  if (/^buscar/i.test(el.placeholder.trim())) return

  const ctx = [el.name, el.id, el.placeholder, el.getAttribute('aria-label') ?? '', etiqueta(el)].join(' ').toLowerCase().slice(0, 300)
  if (RE_MAIL.test(ctx)) {
    el.inputMode = 'email'
    el.autocapitalize = 'off'
    el.spellcheck = false
    el.setAttribute('autocorrect', 'off')
    if (!el.autocomplete) el.autocomplete = 'email'
  } else if (RE_TEL.test(ctx)) {
    el.inputMode = 'tel'
    if (!el.autocomplete) el.autocomplete = 'tel'
  } else if (RE_DNI.test(ctx)) {
    el.inputMode = 'numeric'
  }
}

function llevarALaVista(el: Element) {
  // Solo dentro de cuadros de carga (fixed): la página común ya la acomoda el navegador.
  if (!el.closest('.fixed')) return
  setTimeout(() => {
    if (document.activeElement === el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, 320)
}

let iniciado = false

export function iniciarCelularTeclado() {
  if (iniciado || !TACTIL) return
  iniciado = true
  const vv = window.visualViewport
  if (vv) {
    vv.addEventListener('resize', medirTeclado)
    vv.addEventListener('scroll', medirTeclado)
    medirTeclado()
  }
  // touchstart llega antes que el foco: el inputmode ya está puesto cuando el teléfono elige el teclado.
  document.addEventListener('touchstart', (e) => {
    const t = e.target
    if (t instanceof HTMLInputElement) ponerPista(t)
    else if (t instanceof HTMLLabelElement && t.control instanceof HTMLInputElement) ponerPista(t.control)
  }, { capture: true, passive: true })
  document.addEventListener('focusin', (e) => {
    const t = e.target
    if (t instanceof HTMLInputElement) ponerPista(t)
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) llevarALaVista(t)
  })
}
