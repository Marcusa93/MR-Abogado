# Plazos procesales — tabla validada (29/11/2026)

Armado a partir del texto oficial de los códigos. **Validado por Marco el 29/11/2026** y cargado en
`plazos_procesales` (migración 20261129221608). La IA solo identifica el acto; días y artículo salen de
esta tabla (rastreador de notificaciones, procuración y calculadora).

Fuentes:
- **CPCyC Tucumán, Ley 9.531, texto modificado por Ley 9.989 (B.O. 02/07/2026)**: PDF del Poder Judicial
  (`justucuman.gov.ar/storage/adjuntos/documents/jurisprudencia/leyes/1783515607.pdf`). Reemplazó en
  Normativa la versión anterior, que no tenía la reforma de la 9.989. Los artículos de la tabla son
  idénticos en las dos versiones.
- **Código Procesal Laboral de Tucumán, Ley 6.204, texto consolidado**: PDF del Poder Judicial de
  Tucumán (`justucuman.gov.ar/storage/adjuntos/documents/jurisprudencia/leyes/1761827451.pdf`,
  subido en octubre de 2025). Cargado en Normativa el 29/11/2026.

## Cómputo (vale para los dos fueros)

- **CPCyC art. 199**: «los plazos procesales se computarán a partir del siguiente día hábil de su
  notificación. La notificación se tendrá por producida al momento de su depósito en el domicilio
  digital respectivo. Si el depósito se produjere en día u hora inhábil, la notificación se tendrá por
  producida en la primera hora hábil siguiente.»
- **CPCyC art. 154**: los plazos corren desde el día siguiente a la notificación, se cuenta el día del
  vencimiento y no se cuentan los inhábiles.
- **CPL arts. 15, 16 y 18**: términos perentorios desde el día siguiente a la notificación; las
  notificaciones son digitales según el CPCyC (art. 197 y siguientes).
- **CPL art. 14**: el CPCyC es supletorio.

Ya aplicado en el sistema (29/11/2026): depósito → primer día hábil subsiguiente es el día 1; si el
depósito cae en día inhábil, se toma notificado el primer hábil y el plazo empieza el siguiente.
Limitación: el portal da solo la fecha del depósito, no la hora, así que un depósito en hora inhábil
de un día hábil no se detecta.

## Civil y comercial — CPCyC Ley 9.531

| Acto | Plazo | Artículo | Texto | Hoy el sistema sugiere |
|---|---|---|---|---|
| Contestar la demanda (proceso común) | 15 días | art. 422 | «emplazándolo para que la conteste dentro del término de quince (15) días» | 15 días, art. 362 Ley 6176 |
| Contestar la demanda (proceso sumario) | hasta 10 días hábiles **antes** de la Primera Audiencia | art. 469 (texto Ley 9.989) | «deberá contestar la demanda hasta diez (10) días hábiles previos a la fecha de celebración de la primera audiencia» | — (nuevo; se cuenta hacia atrás desde la audiencia) |
| Defensas previas | mismo plazo que la contestación (15) | art. 426 | «se opondrán … dentro del mismo término para contestar la demanda» | — |
| Contestar defensas previas | 10 días | art. 429 | «se correrá traslado a la contraparte para que las conteste en el plazo de diez (10) días» | 5 días, art. 392 Ley 6176 |
| Contestar la reconvención | 15 días | art. 437 | «se correrá traslado al actor por el término de quince (15) días» | — |
| Ofrecer prueba | 10 días comunes | art. 445 inc. 2 | «ofrezcan toda la prueba … en el plazo común de diez (10) días» | 10 días, art. 442 Ley 6176 |
| Autenticidad de documentos | 10 días | art. 445 inc. 1 | «correr traslado por diez (10) días … para que se expidan sobre su autenticidad» | — |
| Revocatoria | 5 días (dentro del quinto día) | art. 761 | «Se interpondrá y fundará por escrito dentro del quinto día de ser notificada» | **3 días, art. 273 Ley 6176** |
| Apelación (fuera de audiencia) | 10 días, interpuesta y fundada | art. 770 | «se interpondrá por escrito debidamente fundado … dentro del plazo de diez (10) días» | **5 días, art. 278 Ley 6176** |
| Aclaratoria | 5 días | art. 767 | «formulado dentro de los cinco (5) días de la notificación» | — |
| Queja por apelación denegada | 5 días | art. 774 | «dentro de los cinco (5) días de notificada» | — |
| Reclamo por el modo de concesión | 2 días | art. 778 | «dentro de los dos (2) días de notificada la primera providencia dictada en la instancia» | — |
| Casación | 10 días | art. 811 | «se interpondrá dentro de los diez (10) días de notificada la sentencia» | — |
| Oposición a la sentencia monitoria (ejecutivo) | 5 días | art. 590 | «Dentro de los cinco (5) días siguientes a la citación, el ejecutado podrá oponerse» | 5 días, art. 553 Ley 6176 |
| Revocatoria contra la cautelar (traslado al peticionante) | 5 días | art. 283 | «previo traslado por cinco (5) días o por un tiempo menor» | 5 días, art. 208 Ley 6176 |
| Incidente fuera de audiencia (contestar) | 5 días | art. 230 | «Del incidente se dará traslado a la contraria por cinco (5) días» | — |
| Contestar informe (oficio) | 10 días | art. 411 | «dentro del término de diez (10) días» | — |
| Traslado o vista sin plazo fijado | 5 días | art. 189 | «se entenderá que dicho término es de cinco (5) días» | — |

## Laboral — CPL Ley 6.204 (texto consolidado)

| Acto | Plazo | Artículo | Texto | Hoy el sistema sugiere |
|---|---|---|---|---|
| Contestar la demanda | 15 días | art. 58 | «la conteste dentro del término de quince (15) días» | **10 días, art. 61 Ley 7816** |
| Contestar (fuera de la provincia o por edictos) | 20 días | art. 59 | «el término … será de veinte (20) días» | — |
| Citar a la aseguradora (suspende la contestación) | 10 días | art. 62 | «dentro de los diez (10) días de la notificación de la demanda» | — |
| Excepciones previas | con la contestación; trámite de incidente | arts. 60 y 66 | «debiendo oponerse con ella todas las defensas y excepciones» | — |
| Contestar un incidente | 3 días | art. 33 | «se correrá traslado a la contraparte por el término de tres (3) días» | — |
| Ofrecer prueba | 5 días comunes | art. 68 | «Las pruebas deberán ofrecerse dentro de los cinco (5) días, término que será común» | — |
| Aclaratoria | 3 días | art. 123 | «debiendo deducirse dentro de los tres (3) días de su notificación» | — |
| Revocatoria | según el CPCyC: 5 días | art. 126 → CPCyC 761 | «procederá en los casos previstos en el Código Procesal en lo Civil y Comercial y tramitará por las normas que en él se establecen» | **3 días, art. 100 Ley 7816** |
| Apelación: interponer | 3 días | art. 129 | «deberá interponerse por escrito, dentro de los tres (3) días» | **5 días, art. 105 Ley 7816** |
| Apelación: expresar agravios | 5 días desde que se notifica la concesión | art. 130 | «se notificará al apelante para que exprese agravios en el término de cinco (5) días» | — |
| Contestar agravios | 5 días | art. 130 | «se dará vista a la contraparte por el término de cinco (5) días» | — |
| Casación | 5 días | art. 137 | «El recurso se interpondrá dentro de los cinco (5) días de notificada la sentencia» | — |
| Agravamiento de la enfermedad (contestar) | 5 días | art. 64 | «se dará traslado a la contraparte por el término de cinco (5) días» | — |

## Para validar

1. Que los artículos y días de las dos tablas sean los que aplicás.
2. La **Ley 7816** que cita hoy el sistema para laboral: no corresponde al CPL (que es la Ley 6.204).
   ¿Hay algo de la 7816 que haya que tener en cuenta?
3. Apelación laboral: el CPL separa interponer (3 días) y expresar agravios (5 días desde la concesión).
   ¿Querés que el sistema sugiera las dos tareas?
4. Familia, previsional y federal quedan para otra tabla.

Una vez validado: se carga en `plazos_procesales`, la IA solo identifica el acto y los días y el
artículo salen de esta tabla (no del modelo).
