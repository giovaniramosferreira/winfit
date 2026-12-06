/**
 * WinFit Apple Watch Sync Relay — Cloudflare Worker
 *
 * Relay serverless ultraleve que conecta os Atalhos do Apple Watch
 * ao PWA WinFit no iPhone via Server-Sent Events (SSE) + Fallback Polling.
 *
 * Rotas:
 * - GET  /events/:token           -> Conexão SSE aberta para o PWA WinFit
 * - GET  /poll/:token             -> Polling de comandos pendentes
 * - POST /cmd/:token              -> Recebe comando do Apple Watch e transmite via SSE/Fila
 * - GET  /cmd/:token?action=...   -> Atalho rápido via GET do Apple Watch
 * - POST /status/:token           -> PWA publica o estado do treino em andamento
 * - GET  /status/:token           -> Apple Watch / Siri lê o estado atual
 */

/** Aceita vírgula decimal do PT-BR ("17,5") vinda do Atalho do relógio. */
function parseLoad(value: unknown): number {
  return Number(String(value).trim().replace(',', '.'))
}

interface ClientStream {
  id: string
  writer: WritableStreamDefaultWriter<Uint8Array>
  encoder: TextEncoder
}

interface QueuedCommand {
  id: string
  action: string
  weight?: number
  reps?: number
  ts: number
}

interface WatchStatusCache {
  active: boolean
  sessionLabel?: string
  exerciseName?: string
  exerciseIdx?: number
  totalExercises?: number
  currentSet?: number
  totalSets?: number
  suggestedWeight?: number
  suggestedReps?: number
  unit?: string
  loadType?: string
  isResting?: boolean
  restRemainingSec?: number
  totalRestSec?: number
  doneSets?: number
  totalPlannedSets?: number
  summaryText?: string
  updatedAt: number
}

// In-memory hub por instância do Worker
const tokenClients = new Map<string, Set<ClientStream>>()
const tokenStatus = new Map<string, WatchStatusCache>()
const tokenQueues = new Map<string, QueuedCommand[]>()

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  })
}

function textResponse(text: string, status = 200): Response {
  return new Response(text, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      ...CORS_HEADERS,
    },
  })
}

async function broadcastEvent(token: string, eventName: string, data: unknown): Promise<number> {
  const clients = tokenClients.get(token.toUpperCase())
  if (!clients || clients.size === 0) return 0

  const encoder = new TextEncoder()
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`
  const bytes = encoder.encode(payload)

  let sent = 0
  const promises: Promise<void>[] = []

  for (const client of Array.from(clients)) {
    const p = client.writer.write(bytes).then(() => {
      sent++
    }).catch(() => {
      clients.delete(client)
    })
    promises.push(p)
  }

  await Promise.allSettled(promises)
  return sent
}

export default {
  async fetch(request: Request, env: unknown, ctx: { waitUntil: (p: Promise<unknown>) => void }): Promise<Response> {
    const url = new URL(request.url)
    const method = request.method

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    const path = url.pathname

    // Health check
    if (path === '/' || path === '/health') {
      return jsonResponse({
        ok: true,
        service: 'winfit-watch-relay',
        version: '1.1.0',
        activeTokens: tokenClients.size,
        time: Date.now(),
      })
    }

    const matchEvents = path.match(/^\/events\/([^/]+)$/)
    const matchPoll = path.match(/^\/poll\/([^/]+)$/)
    const matchCmd = path.match(/^\/cmd\/([^/]+)$/)
    const matchStatus = path.match(/^\/status\/([^/]+)$/)

    // 1. SSE Stream: GET /events/:token
    if (method === 'GET' && matchEvents) {
      const token = decodeURIComponent(matchEvents[1]).trim().toUpperCase()

      const { readable, writable } = new TransformStream()
      const writer = writable.getWriter()
      const encoder = new TextEncoder()

      const client: ClientStream = {
        id: crypto.randomUUID(),
        writer,
        encoder,
      }

      if (!tokenClients.has(token)) {
        tokenClients.set(token, new Set())
      }
      tokenClients.get(token)!.add(client)

      // Envia evento inicial de boas-vindas
      const welcome = `event: connected\ndata: ${JSON.stringify({
        token,
        clientId: client.id,
        ts: Date.now(),
      })}\n\n`
      writer.write(encoder.encode(welcome))

      // Keepalive ping a cada 20s
      const interval = setInterval(() => {
        try {
          writer.write(encoder.encode(': ping\n\n')).catch(() => {
            clearInterval(interval)
            tokenClients.get(token)?.delete(client)
          })
        } catch {
          clearInterval(interval)
          tokenClients.get(token)?.delete(client)
        }
      }, 20000)

      request.signal.addEventListener('abort', () => {
        clearInterval(interval)
        tokenClients.get(token)?.delete(client)
        try {
          writer.close()
        } catch {
          // ignore
        }
      })

      return new Response(readable, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
          ...CORS_HEADERS,
        },
      })
    }

    // 2. Poll Endpoint: GET /poll/:token?since=123456789
    if (method === 'GET' && matchPoll) {
      const token = decodeURIComponent(matchPoll[1]).trim().toUpperCase()
      const since = Number(url.searchParams.get('since') || 0)
      const queue = tokenQueues.get(token) || []
      const pending = queue.filter((c) => c.ts > since)

      return jsonResponse({
        ok: true,
        commands: pending,
        serverTime: Date.now(),
      })
    }

    // 3. Command Endpoint: POST ou GET /cmd/:token
    if ((method === 'POST' || method === 'GET') && matchCmd) {
      const token = decodeURIComponent(matchCmd[1]).trim().toUpperCase()
      let action = 'quick_log'
      let weight: number | undefined
      let reps: number | undefined

      if (method === 'POST') {
        try {
          const body = (await request.json()) as Record<string, unknown>
          action = String(body.action || 'quick_log')
          if (body.weight !== undefined && body.weight !== null) weight = parseLoad(body.weight)
          if (body.reps !== undefined && body.reps !== null) reps = Number(body.reps)
        } catch {
          action = url.searchParams.get('action') || 'quick_log'
          if (url.searchParams.has('weight')) weight = parseLoad(url.searchParams.get('weight'))
          if (url.searchParams.has('reps')) reps = Number(url.searchParams.get('reps'))
        }
      } else {
        action = url.searchParams.get('action') || 'quick_log'
        if (url.searchParams.has('weight')) weight = parseLoad(url.searchParams.get('weight'))
        if (url.searchParams.has('reps')) reps = Number(url.searchParams.get('reps'))
      }

      const commandPayload: QueuedCommand = {
        id: crypto.randomUUID(),
        action,
        weight,
        reps,
        ts: Date.now(),
      }

      // Adiciona à fila de comandos com TTL de 60 segundos
      if (!tokenQueues.has(token)) {
        tokenQueues.set(token, [])
      }
      const q = tokenQueues.get(token)!
      q.push(commandPayload)
      const cutoff = Date.now() - 60000
      tokenQueues.set(token, q.filter((c) => c.ts > cutoff))

      // Dispara broadcast SSE assíncrono
      if (ctx?.waitUntil) {
        ctx.waitUntil(broadcastEvent(token, 'command', commandPayload))
      } else {
        await broadcastEvent(token, 'command', commandPayload)
      }

      const cached = tokenStatus.get(token)
      const restSec = cached?.totalRestSec || 90
      const summary = cached?.summaryText || 'Comando enviado ao WinFit.'

      // Formato amigável para resposta de atalhos da Apple
      if (url.searchParams.get('format') === 'text') {
        return textResponse(`✓ ${summary} (Descanso: ${restSec}s)`)
      }

      return jsonResponse({
        ok: true,
        action,
        weight,
        reps,
        restSec,
        summaryText: summary,
        status: cached || null,
      })
    }

    // 4. Status Publisher: POST /status/:token
    if (method === 'POST' && matchStatus) {
      const token = decodeURIComponent(matchStatus[1]).trim().toUpperCase()
      try {
        const payload = (await request.json()) as WatchStatusCache
        tokenStatus.set(token, { ...payload, updatedAt: Date.now() })
        return jsonResponse({ ok: true })
      } catch (err) {
        return jsonResponse({ ok: false, error: 'JSON inválido' }, 400)
      }
    }

    // 5. Status Reader: GET /status/:token
    if (method === 'GET' && matchStatus) {
      const token = decodeURIComponent(matchStatus[1]).trim().toUpperCase()
      const cached = tokenStatus.get(token)

      if (!cached || !cached.active) {
        if (url.searchParams.get('format') === 'text') {
          return textResponse('Nenhum treino ativo no WinFit no momento.')
        }
        return jsonResponse({
          ok: true,
          active: false,
          summaryText: 'Nenhum treino ativo no WinFit.',
          restSec: 90,
        })
      }

      if (url.searchParams.get('format') === 'text') {
        return textResponse(cached.summaryText || 'Treino em andamento')
      }

      return jsonResponse({
        ok: true,
        ...cached,
        restSec: cached.isResting ? cached.restRemainingSec : cached.totalRestSec || 90,
      })
    }

    return jsonResponse({ ok: false, error: 'Rota não encontrada' }, 404)
  },
}
