// Texto de las actuaciones del SAE para leer: sin el encabezado que se repite en todas
// ("PODER JUDICIAL DE TUCUMÁN … ACTUACIONES N° … *H…* … JUICIO: … San Miguel de Tucumán, <mes> de <año>.")
// ni el código de firma del final. No cambia lo que se guarda: solo cómo se muestra.

const RE_CODIGO_BARRAS = /\*H\d+\*\s*H\d+/g
const RE_LUGAR_FECHA = /San Miguel de Tucum[áa]n,?\s+(?:\d{1,2}\s+de\s+)?[a-záéíóúñ]+\s+de\s+\d{4}\s*[.,]?\s*-?\s*/i
const RE_PREFIJO = /^PODER JUDICIAL DE TUCUM[ÁA]N\s+CENTRO JUDICIAL\s+[A-ZÁÉÍÓÚÑ]+\s+.*?ACTUACIONES N[°º]?:\s*\d+\/\d+\s*/i
// "147/22 CMDB" · "1723/26.MEOZ Juzgado del Trabajo V nom" · "- MMC-1632/" al final.
const RE_FIRMA_FINAL = /\s+[-–]?\s*(?:\d{1,6}\/\d{2}\s*[.\-–]?\s*[A-Z]{2,6}|[A-Z]{2,6}\s*[-–]\s*\d{1,6}\/\d{0,2})\b[^.]{0,60}$/

export function limpiarTextoSae(cuerpo: string | null | undefined): string {
  if (!cuerpo) return ''
  let t = cuerpo.replace(RE_CODIGO_BARRAS, ' ').replace(/[ \t]{2,}/g, ' ').trim()
  const inicio = t.slice(0, 900)
  const m = RE_LUGAR_FECHA.exec(inicio)
  if (m && m.index + m[0].length < t.length - 20) {
    t = t.slice(m.index + m[0].length)
  } else {
    t = t.replace(RE_PREFIJO, '')
  }
  t = t.replace(RE_FIRMA_FINAL, '').replace(/^[\s.,:;\-–]+/, '').trim()
  return t
}

/** Vista previa de una línea o dos: el resumen de la IA si existe, si no el texto limpio. */
export function vistaPrevia(resumen: string | null | undefined, cuerpo: string | null | undefined, max = 280): string {
  const base = resumen?.trim() || limpiarTextoSae(cuerpo)
  const plano = base.replace(/\s+/g, ' ').trim()
  return plano.length > max ? `${plano.slice(0, max).trimEnd()}…` : plano
}
