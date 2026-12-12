// Vigía de MR Abogado System — /opt/mr-abogado-vigia/vigia-sistema.mjs (timer mr-abogado-vigia, cada hora).
//
// Revisa lo que puede fallar sin que nadie se entere y avisa a Marco por Telegram (bot del vigía de la web):
//   - functions con errores 5xx en las últimas 24 h (logs de Supabase);
//   - crons de pg_cron que fallaron o que dejaron de correr;
//   - el control del casillero SAE (sae_notif_corridas) sin una vuelta buena en 30 h;
//   - Storage y base cerca del tope del plan gratis;
//   - gasto de IA de las últimas 24 h por encima del tope;
//   - la publicación del frontend (GitHub Action) en rojo;
//   - la app que no responde;
//   - servicios de la VPS caídos y disco lleno;
//   - el respaldo de la base viejo o sin configurar.
//
// Un problema se avisa la primera vez y, si sigue, una vez por día; cuando se arregla, se avisa que se resolvió.
// Los lunes a las 9 (AR), si no hay nada, manda «todo en orden» para que se sepa que el vigía anda.
// Uso a mano: node vigia-sistema.mjs --sin-enviar (muestra lo que mandaría).
import { readFileSync, writeFileSync, renameSync, mkdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const SIN_ENVIAR = process.argv.includes('--sin-enviar')
const DIR_ESTADO = process.env.STATE_DIRECTORY || '/var/lib/mr-abogado-vigia'
const RESPALDO = '/var/lib/mr-abogado-respaldo/ultimo.json'
const REPO = 'Marcusa93/MR-Abogado'
const WORKFLOW = 'deploy-frontend-cloudflare.yml'
const APP = 'https://app.marcorossi.com.ar'
const SERVICIOS = ['fabrica-contenidos.service', 'fabrica-reels.service', 'claude-telegram-bot.service']
const TOPE = {
  erroresFuncion: Number(process.env.VIGIA_ERRORES_FUNCION || 3), // 5xx en 24 h para avisar
  storageMb: Number(process.env.VIGIA_STORAGE_MB || 850), // plan gratis: 1024
  baseMb: Number(process.env.VIGIA_BASE_MB || 400), // plan gratis: 500
  costoDia: Number(process.env.VIGIA_COSTO_DIA || 15), // US$ de IA en 24 h
  disco: Number(process.env.VIGIA_DISCO || 85), // % usado
  respaldoHoras: 30,
  saeHoras: 30,
}
const REPETIR_MS = 24 * 3600e3

// Las credenciales vienen de dos archivos: el del bot (Supabase) y el de la web (Telegram del vigía).
function leerEnv(ruta) {
  const out = {}
  try {
    for (const l of readFileSync(ruta, 'utf8').split('\n')) {
      const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
    }
  } catch { /* falta el archivo: el chequeo que lo necesite lo informa */ }
  return out
}
const SB = leerEnv(process.env.VIGIA_ENV_SUPABASE || '/home/botmrabogado/telegram-claude-bot/.env')
const TG = leerEnv(process.env.VIGIA_ENV_TELEGRAM || '/etc/marcorossi-web/app.env')
const REF = SB.SUPABASE_PROJECT_ID
const TOKEN = SB.SUPABASE_ACCESS_TOKEN

async function api(ruta, init = {}) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}${ruta}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(30e3),
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${txt.slice(0, 200)}`)
  return JSON.parse(txt)
}
const sql = (query) => api('/database/query', { method: 'POST', body: JSON.stringify({ query }) })

async function logs(query) {
  const fin = new Date()
  const ini = new Date(fin.getTime() - 23.5 * 3600e3)
  const q = new URLSearchParams({ sql: query, iso_timestamp_start: ini.toISOString(), iso_timestamp_end: fin.toISOString() })
  const r = await api(`/analytics/endpoints/logs?${q}`)
  if (r.error) throw new Error(`logs: ${JSON.stringify(r.error).slice(0, 200)}`)
  return r.result || []
}

// Cada chequeo devuelve una lista de problemas { clave, texto }.
const chequeos = {
  async functions() {
    const filas = await logs(`select log_attributes['function_id'] as fid,
        toInt32OrZero(log_attributes['response.status_code']) as st, count() as n
      from logs where source = 'function_edge_logs'
        and toInt32OrZero(log_attributes['response.status_code']) >= 500
      group by fid, st order by n desc limit 50`)
    if (!filas.length) return []
    const fns = await api('/functions')
    const nombre = Object.fromEntries(fns.map((f) => [f.id, f.slug]))
    const porFn = {}
    for (const f of filas) {
      const s = nombre[f.fid] || f.fid.slice(0, 8)
      porFn[s] ??= { n: 0, codigos: new Set() }
      porFn[s].n += Number(f.n)
      porFn[s].codigos.add(f.st)
    }
    return Object.entries(porFn)
      .filter(([, v]) => v.n >= TOPE.erroresFuncion)
      .map(([s, v]) => ({ clave: `fn:${s}`, texto: `La function ${s} dio ${v.n} errores (${[...v.codigos].join(', ')}) en 24 h` }))
  },

  async crons() {
    const fallas = await sql(`select j.jobname, count(*) n, max(d.return_message) msg
      from cron.job j join cron.job_run_details d on d.jobid = j.jobid
      where j.active and d.status = 'failed' and d.start_time > now() - interval '24 hours'
      group by 1`)
    const out = fallas.map((f) => ({
      clave: `cron:${f.jobname}`,
      texto: `El cron ${f.jobname} falló ${f.n} veces en 24 h: ${String(f.msg || '').slice(0, 120)}`,
    }))
    // contenido-cola corre cada 2 minutos: si no corrió en 30, pg_cron está parado.
    const [u] = await sql(`select extract(epoch from now() - max(d.start_time))::int s
      from cron.job j join cron.job_run_details d on d.jobid = j.jobid where j.jobname = 'contenido-cola'`)
    if (!u || u.s == null || u.s > 1800) out.push({ clave: 'cron:parado', texto: 'Los crons dejaron de correr (contenido-cola sin vuelta en 30 min)' })
    return out
  },

  async sae() {
    const [r] = await sql(`select
        extract(epoch from now() - max(inicio) filter (where ok))::int buena,
        (select count(*) from (select ok from sae_notif_corridas order by inicio desc limit 3) t where not ok) malas
      from sae_notif_corridas where inicio > now() - interval '7 days'`)
    const out = []
    if (!r || r.buena == null || r.buena > TOPE.saeHoras * 3600)
      out.push({ clave: 'sae:sin-control', texto: `El casillero SAE no tiene un control bueno hace más de ${TOPE.saeHoras} h` })
    if (r && Number(r.malas) >= 3) out.push({ clave: 'sae:fallas', texto: 'Los últimos 3 controles del casillero SAE fallaron' })
    return out
  },

  async espacio() {
    const [r] = await sql(`select
        (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) / 1048576 storage_mb,
        pg_database_size(current_database()) / 1048576 base_mb`)
    const out = []
    if (Number(r.storage_mb) > TOPE.storageMb)
      out.push({ clave: 'espacio:storage', texto: `Storage en ${r.storage_mb} MB (tope del plan: 1024). Pasar videos a R2 o borrar archivados` })
    if (Number(r.base_mb) > TOPE.baseMb)
      out.push({ clave: 'espacio:base', texto: `La base ocupa ${r.base_mb} MB (tope del plan: 500)` })
    return out
  },

  async costo() {
    const [r] = await sql(`select round(coalesce(sum(costo_usd), 0), 2) usd,
        (select uso from llm_costos where created_at > now() - interval '24 hours'
          group by uso order by sum(costo_usd) desc limit 1) uso
      from llm_costos where created_at > now() - interval '24 hours'`)
    if (Number(r.usd) <= TOPE.costoDia) return []
    return [{ clave: 'costo:dia', texto: `La IA gastó US$ ${r.usd} en 24 h (tope ${TOPE.costoDia}); lo que más gastó: ${r.uso}` }]
  },

  async frontend() {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=1&branch=main`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'vigia-sistema' },
      signal: AbortSignal.timeout(20e3),
    })
    if (!r.ok) throw new Error(`GitHub ${r.status}`)
    const run = (await r.json()).workflow_runs?.[0]
    if (!run || run.status !== 'completed' || run.conclusion === 'success') return []
    return [{ clave: `frontend:${run.id}`, texto: `La publicación del frontend falló (${run.display_title?.slice(0, 80)}): producción sigue con la versión anterior. ${run.html_url}` }]
  },

  async app() {
    try {
      const r = await fetch(APP, { signal: AbortSignal.timeout(20e3) })
      if (r.ok) return []
      return [{ clave: 'app', texto: `La app (${APP}) responde ${r.status}` }]
    } catch (e) {
      return [{ clave: 'app', texto: `La app (${APP}) no responde: ${e.message}` }]
    }
  },

  async vps() {
    const out = []
    for (const s of SERVICIOS) {
      let estado = 'desconocido'
      try { estado = execFileSync('systemctl', ['is-active', s], { encoding: 'utf8' }).trim() } catch (e) { estado = String(e.stdout || 'inactive').trim() }
      if (estado !== 'active') out.push({ clave: `vps:${s}`, texto: `En la VPS, ${s.replace('.service', '')} está ${estado}` })
    }
    const df = execFileSync('df', ['--output=pcent', '/'], { encoding: 'utf8' }).split('\n')[1]
    const uso = parseInt(df, 10)
    if (uso > TOPE.disco) out.push({ clave: 'vps:disco', texto: `El disco de la VPS está al ${uso} %` })
    return out
  },

  async respaldo() {
    let r
    try { r = JSON.parse(readFileSync(RESPALDO, 'utf8')) } catch {
      return [{ clave: 'respaldo', texto: 'El respaldo de la base todavía no corrió nunca (falta configurarlo en la VPS)' }]
    }
    const horas = (Date.now() - new Date(r.fecha).getTime()) / 3600e3
    if (!r.ok) return [{ clave: 'respaldo', texto: `El último respaldo de la base falló: ${r.detalle}` }]
    if (horas > TOPE.respaldoHoras) return [{ clave: 'respaldo', texto: `El último respaldo de la base tiene ${Math.round(horas)} h` }]
    if (!r.r2) return [{ clave: 'respaldo:r2', texto: 'El respaldo queda solo en la VPS: falta configurar la copia en R2' }]
    return []
  },
}

// ---- estado y avisos ----
const ARCHIVO = `${DIR_ESTADO}/estado.json`
function leerEstado() {
  try { return JSON.parse(readFileSync(ARCHIVO, 'utf8')) } catch { return { abiertos: {}, ultimoOk: 0 } }
}
function guardarEstado(e) {
  mkdirSync(DIR_ESTADO, { recursive: true })
  writeFileSync(`${ARCHIVO}.tmp`, JSON.stringify(e, null, 1))
  renameSync(`${ARCHIVO}.tmp`, ARCHIVO)
}

async function telegram(texto) {
  if (SIN_ENVIAR) { console.log('--- mandaría ---\n' + texto); return }
  if (!TG.TELEGRAM_BOT_TOKEN || !TG.TELEGRAM_CHAT_ID) throw new Error('Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID')
  const r = await fetch(`https://api.telegram.org/bot${TG.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: TG.TELEGRAM_CHAT_ID, text: texto, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(20e3),
  })
  if (!r.ok) throw new Error(`Telegram ${r.status}: ${(await r.text()).slice(0, 200)}`)
}

function horaAR() {
  const p = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Tucuman', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date())
  return { dia: p.find((x) => x.type === 'weekday')?.value, hora: Number(p.find((x) => x.type === 'hour')?.value) }
}

async function main() {
  const estado = leerEstado()
  const ahora = Date.now()
  const actuales = {}
  const fallasVigia = []

  for (const [nombre, fn] of Object.entries(chequeos)) {
    try {
      for (const p of await fn()) actuales[p.clave] = p.texto
    } catch (e) {
      fallasVigia.push(`${nombre}: ${e.message}`)
    }
  }
  // Si un chequeo no pudo correr, no se dan por resueltos sus problemas abiertos.
  const fallidos = new Set(fallasVigia.map((f) => f.split(':')[0]))
  const grupo = (clave) => ({ fn: 'functions', cron: 'crons', sae: 'sae', espacio: 'espacio', costo: 'costo', frontend: 'frontend', app: 'app', vps: 'vps', respaldo: 'respaldo' })[clave.split(':')[0]]

  const nuevos = []
  const siguen = []
  for (const [clave, texto] of Object.entries(actuales)) {
    const previo = estado.abiertos[clave]
    if (!previo) { nuevos.push(texto); estado.abiertos[clave] = { desde: ahora, avisado: ahora, texto } }
    else {
      previo.texto = texto
      if (ahora - previo.avisado > REPETIR_MS) { siguen.push(texto); previo.avisado = ahora }
    }
  }
  const resueltos = []
  for (const [clave, p] of Object.entries(estado.abiertos)) {
    if (actuales[clave] || fallidos.has(grupo(clave))) continue
    resueltos.push(p.texto)
    delete estado.abiertos[clave]
  }
  // El vigía mismo con problemas (token vencido, API caída) también se avisa, una vez por día.
  if (fallasVigia.length && ahora - (estado.vigiaAvisado || 0) > REPETIR_MS) {
    siguen.push(`El vigía no pudo revisar: ${fallasVigia.join(' · ')}`)
    estado.vigiaAvisado = ahora
  }

  const partes = []
  if (nuevos.length) partes.push(nuevos.map((t) => `- ${t}`).join('\n'))
  if (siguen.length) partes.push('Sigue pendiente:\n' + siguen.map((t) => `- ${t}`).join('\n'))
  if (resueltos.length) partes.push('Se resolvió:\n' + resueltos.map((t) => `- ${t}`).join('\n'))

  if (partes.length) {
    const titulo = nuevos.length || siguen.length ? 'SISTEMA · Alerta' : 'SISTEMA · Resuelto'
    await telegram(`${titulo}\n\n${partes.join('\n\n')}`)
  } else {
    const { dia, hora } = horaAR()
    const abiertos = Object.keys(estado.abiertos).length
    if (dia?.startsWith('lun') && hora === 9 && !abiertos && ahora - (estado.ultimoOk || 0) > 20 * 3600e3) {
      let resp = ''
      try { const r = JSON.parse(readFileSync(RESPALDO, 'utf8')); resp = ` Último respaldo: ${r.fecha.slice(0, 10)}${r.bytes ? `, ${Math.round(r.bytes / 1048576)} MB` : ''}.` } catch {}
      await telegram(`SISTEMA · Todo en orden\n\nFunctions, crons, casillero SAE, espacio, gasto de IA, publicación, app y VPS sin problemas.${resp}`)
      estado.ultimoOk = ahora
    }
  }
  if (SIN_ENVIAR) {
    console.log(JSON.stringify({ actuales, fallasVigia }, null, 1))
    return // a mano no se toca el estado
  }
  guardarEstado(estado)
}

main().catch((e) => { console.error(e); process.exit(1) })
