# Auditoría del sistema: cómo estamos cargando y cómo usamos la IA (20/12/2026)

Medido sobre la base de producción. El objetivo: encontrar los vicios de carga que harían trabajar mal a los agentes.

## 1. Lo grave: cosas que hoy hacen fallar a los agentes

| # | Vicio | Dato | Qué rompe | Arreglo |
|---|-------|------|-----------|---------|
| 1 | **Clientes falsos de la importación del SAE** | 63 de 120 clientes se llaman «2853/26 Importado SAE» (el número del expediente) | Mensajes con «Hola 303/26», cobranza e informes sin destinatario real, embudo y métricas inflados | Reemplazar cada uno por el cliente real (desde la carátula) o fusionarlo con el que ya existe; cambiar la importación para que no los cree más |
| 2 | **Plazos que casi nunca se calculan** | 4 de 240 notificaciones tienen plazo; diciembre: 0 de 18 | La guardia procesal no tiene nada para cuidar | Cargar el fuero en los 48 expedientes que no lo tienen; ampliar la tabla de plazos (hoy solo civil 19 y laboral 14; faltan familia, mediación, documentos y locaciones, administrativo, penal) |
| 3 | **Tareas sin fecha** | 114 de 132 tareas abiertas no tienen vencimiento | Nadie las ve vencer: el ordenador de tareas no las mira | Fecha obligatoria al crear; el agente propone fecha a las existentes |
| 4 | **«Notificar al cliente sobre resolución» acumuladas** | 27 abiertas, todas iguales | Ruido: tapan lo importante | Que el agente de informes las resuelva (redacta el mensaje) o cerrarlas en lote |
| 5 | **Avisos que no llegan** | Ningún perfil salvo Claudio tiene Telegram vinculado (Marco tampoco: le llegaba por otro canal solo lo urgente) | Francisco y Facundo no se enteran de nada; los resúmenes de la bandeja no le llegaban a Marco | Corregido en el código (Marco recibe por su chat); falta que cada abogado vincule su Telegram |

## 2. Lo importante: datos incompletos

- **Expedientes (116):**
  - 57 sin parte (actora o demandada): el informe al cliente no puede decir de qué lado está y la clasificación de plazos lee peor.
  - 39 sin abogado responsable ni miembro: las tareas del agente caen en Marco.
  - 75 sin ficha.
  - 59 nunca tuvieron un movimiento del SAE vinculado.
  - 48 siguen en «Nueva consulta»: probablemente consultas que se cargaron como expediente.
- **Clientes:** 97 de 120 sin teléfono (mayormente los falsos del punto 1); duplicados: Bruno Rossi y Paula Moreno.
- **Consultas (90):**
  - 57 sin teléfono.
  - 64 sin origen: el embudo de redes y la web no puede medirse.
  - 18 abiertas sin asignar.
  - 33 abiertas quietas hace más de 30 días.
- **Caja:** 16 ingresos sin cliente ni expediente: no entran en cuentas corrientes ni en cobranza.
- **Audiencias:** 12 de los últimos 60 días; conviene anotar el resultado para que el informe al cliente lo cuente.
- **Tareas:**
  - Se crean más de las que se cierran: 110 creadas y 47 completadas en 30 días.
  - Carga abierta: Claudio 48, Francisco 45, Marco 29, Facundo Castillo 10.

## 3. IA: qué modelo usa cada cosa y cuánto cuesta

Gasto de los últimos 30 días: unos USD 41. Casi todo es contenido: GPU de video USD 15,8, voz USD 6,5, auditoría estética con Opus USD 5,1. Lo jurídico cuesta centavos.

**Criterio:** pagar el mejor modelo donde un error cuesta caro (plazos, lectura de resoluciones, mensajes a clientes) y el más barato donde no.

- **Pasan de Haiku a Sonnet** (código listo; falta publicar):
  - clasificación de cada notificación del SAE: de ahí sale el tipo de acto y el plazo;
  - resumen de cada movimiento y de cada adjunto: alimenta la ficha, el informe y el ordenador de tareas;
  - ordenador de tareas.
  - Costo extra estimado: USD 1 a 2 por mes.
- **Ya estaban bien:**
  - escritos de fondo con Opus y de trámite con Sonnet;
  - revisión con un modelo distinto del que redactó;
  - informe al cliente y recepción web con Sonnet.
- **Para mirar:** la auditoría estética de contenidos usa Opus (USD 5 por mes); con Sonnet costaría la quinta parte. Es decisión de calidad visual, no jurídica.

## 4. Orden sugerido

1. Clientes falsos del SAE (punto 1), porque contaminan todo lo demás.
2. Fuero y parte de los expedientes activos, porque destraban los plazos y los informes.
3. Fecha a las tareas abiertas y limpieza de las 27 «Notificar al cliente».
4. Telegram de cada abogado.
5. Origen y teléfono obligatorios en consultas nuevas.

Los puntos 1 a 3 los puede hacer un agente de saneamiento: propone cada corrección en la bandeja y Marco aprueba en lote.
