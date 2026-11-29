// ---------------------------------------------------------------------------
// Supabase Edge Function: bogabot-chat
// Proxies chat requests to OpenRouter so the API key never leaves the server.
// Deploy with JWT verification enabled.
// Set secret: supabase secrets set OPENROUTER_API_KEY=sk-or-...
// ---------------------------------------------------------------------------

import { corsHeaders } from '../_shared/cors.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
import { MODELO, RAZONAMIENTO_BAJO } from '../_shared/modelos-ia.ts'
import { fetchOpenRouter } from '../_shared/openrouter.ts'

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const DEFAULT_MODEL = MODELO.liviano
const FUNCTION_NAME = 'bogabot-chat'

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'No autorizado' }),
        { status: 401, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    const apiKey = Deno.env.get('OPENROUTER_API_KEY')
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: 'OPENROUTER_API_KEY not configured on server' }),
        { status: 500, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'Token inválido' }),
        { status: 401, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    const rawBody = await req.text()
    const inputBytes = new TextEncoder().encode(rawBody).length
    let body: any
    try {
      body = JSON.parse(rawBody)
    } catch {
      return new Response(
        JSON.stringify({ error: 'Body inválido' }),
        { status: 400, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }
    const { messages, model, temperature, max_tokens, stream } = body

    if (!messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: 'messages array is required' }),
        { status: 400, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    // LLM guard: tamaño de input + rate limit por usuario
    const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? anonKey)
    const guard = await checkLlmGuard(admin, user.id, FUNCTION_NAME, inputBytes)
    if (!guard.ok) {
      return new Response(
        JSON.stringify({ error: guard.error }),
        { status: guard.status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    // Enforce limits
    const safeMaxTokens = Math.min(max_tokens ?? 1024, 2048)
    const safeTemp = Math.max(0, Math.min(temperature ?? 0.3, 1))

    const openRouterRes = await fetchOpenRouter('bogabot-chat', OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://marcorossi.vercel.app',
        'X-Title': 'Marco Rossi Estudio Jurídico',
      },
      body: JSON.stringify({
        model: model ?? DEFAULT_MODEL,
        messages,
        temperature: safeTemp,
        max_tokens: safeMaxTokens, reasoning: RAZONAMIENTO_BAJO,
        stream: !!stream,
      }),
    })

    if (!openRouterRes.ok) {
      return new Response(
        JSON.stringify({ error: `OpenRouter error ${openRouterRes.status}` }),
        { status: 502, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
      )
    }

    // Fire-and-forget log para rate limit
    logLlmCall(admin, user.id, FUNCTION_NAME, inputBytes)

    // If streaming, pipe the SSE response through
    if (stream) {
      return new Response(openRouterRes.body, {
        headers: {
          ...corsHeaders(req),
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        },
      })
    }

    // Non-streaming: return JSON
    const data = await openRouterRes.json()
    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(
      JSON.stringify({ error: 'Internal proxy error' }),
      { status: 500, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } }
    )
  }
})
