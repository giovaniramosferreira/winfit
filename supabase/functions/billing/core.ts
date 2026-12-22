/**
 * Regras da assinatura. Sem Deno e sem SDK: roda igual na Edge Function e nos testes.
 * Princípio: o aviso (webhook) só dispara uma consulta. O acesso sempre é calculado
 * a partir do que o Mercado Pago responde à nossa credencial, nunca do corpo do aviso.
 */
import { OFFER, TERMS_VERSION, type Access } from '../_shared/offer.ts'

const DAY = 86_400_000
/** Tempo para o Mercado Pago repetir uma cobrança recusada antes de o acesso parar. */
export const GRACE_MS = 5 * DAY
/** Entre autorizar o cartão e a primeira cobrança aparecer como aprovada. */
export const PROVISIONAL_MS = 2 * DAY
const SYNC_EVERY_MS = 10 * 60_000

export interface SubscriptionRow {
  preapproval_id: string
  user_id: string
  status: string
  amount_cents: number
  terms_version: string
  accepted_at: string
  start_at: string | null
  authorized_at: string | null
  next_payment_at: string | null
  first_payment_id: string | null
  first_payment_at: string | null
  paid_until: string | null
  withdrawn_at: string | null
  synced_at: string | null
}
export interface Db {
  user(token: string): Promise<{ id: string; email?: string } | null>
  byUser(userId: string): Promise<SubscriptionRow[]>
  byId(id: string): Promise<SubscriptionRow | null>
  insert(row: SubscriptionRow): Promise<void>
  /** Grava só os campos enviados: um aviso atrasado não desfaz uma desistência. */
  patch(id: string, fields: Partial<SubscriptionRow>): Promise<void>
  courtesyUntil(userId: string): Promise<string | null>
  deleteUser(userId: string): Promise<void>
}
export interface Deps {
  db: Db
  accessToken: string
  webhookSecret: string
  appUrl: string
  request?: typeof fetch
  now?: () => number
}

export class BillingError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

interface Preapproval { id: string; status: string; init_point?: string; external_reference?: string; next_payment_date?: string }
interface Invoice { debit_date?: string; date_created?: string; payment?: { id?: number | string; status?: string } }

/** Soma um mês sem pular fevereiro: 31/jan vira 28 ou 29/fev. */
export function addMonth(iso: string): string {
  const d = new Date(iso), day = d.getUTCDate()
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1)
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()))
  return d.toISOString()
}
const iso = (ms: number) => new Date(ms).toISOString()
const validIso = (v?: string | null) => v && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null

export function rowAccessUntil(row: SubscriptionRow): number | null {
  if (row.withdrawn_at) return null
  if (row.paid_until) return Date.parse(row.paid_until) + (row.status === 'authorized' ? GRACE_MS : 0)
  if (row.status === 'authorized' && row.authorized_at) return Math.max(Date.parse(row.authorized_at), row.start_at ? Date.parse(row.start_at) : 0) + PROVISIONAL_MS
  return null
}
function withdrawLimit(row: SubscriptionRow): number | null {
  return row.first_payment_at && row.first_payment_id && !row.withdrawn_at ? Date.parse(row.first_payment_at) + OFFER.withdrawalDays * DAY : null
}

export function computeAccess(rows: SubscriptionRow[], courtesy: string | null, now: number): Access {
  const ends = rows.map(rowAccessUntil).filter((v): v is number => v !== null)
  const courtesyMs = courtesy ? Date.parse(courtesy) : 0
  const until = Math.max(0, courtesyMs, ...ends)
  const live = rows.find((r) => r.status === 'authorized')
  const access = until > now
  const paidNow = live && (!live.paid_until || Date.parse(live.paid_until) > now) && (rowAccessUntil(live) ?? 0) > now
  const limits = rows.map(withdrawLimit).filter((v): v is number => v !== null && v > now)
  return {
    access,
    accessUntil: until ? iso(until) : null,
    state: live ? (paidNow ? 'active' : 'late') : ends.some((e) => e > now) ? 'canceled' : rows.some((r) => r.status === 'pending') ? 'pending' : 'none',
    nextChargeAt: live?.next_payment_at ?? null,
    withdrawUntil: limits.length ? iso(Math.max(...limits)) : null,
    priceCents: live?.amount_cents ?? OFFER.priceCents,
    courtesy: courtesyMs > now,
  }
}

async function hmacHex(secret: string, text: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')
}
export async function validSignature(secret: string, header: string | null, requestId: string | null, dataId: string): Promise<boolean> {
  const parts = Object.fromEntries((header ?? '').split(',').map((p) => p.trim().split('=', 2)))
  if (!secret || !parts.ts || !parts.v1) return false
  const manifest = `id:${dataId.toLowerCase()};${requestId ? `request-id:${requestId};` : ''}ts:${parts.ts};`
  const expected = await hmacHex(secret, manifest)
  if (expected.length !== parts.v1.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ parts.v1.charCodeAt(i)
  return diff === 0
}
export const isCheckoutUrl = (value: unknown): value is string => {
  try { const u = new URL(String(value)); return u.protocol === 'https:' && /(^|\.)mercadopago\.com(\.br)?$/.test(u.hostname) } catch { return false }
}

export function createBilling(deps: Deps) {
  const { db } = deps
  const request = deps.request ?? fetch
  const now = deps.now ?? Date.now

  async function mp<T>(path: string, init: { method?: string; body?: unknown; idempotency?: string } = {}): Promise<T> {
    const response = await request(`https://api.mercadopago.com${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${deps.accessToken}`, 'Content-Type': 'application/json', ...(init.idempotency ? { 'X-Idempotency-Key': init.idempotency } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) {
      console.error(`Mercado Pago ${init.method ?? 'GET'} ${path.split('?')[0]}: HTTP ${response.status}`)
      throw new BillingError(502, 'provider', 'O Mercado Pago não respondeu como esperado. Tente de novo em alguns minutos.')
    }
    return await response.json() as T
  }
  async function invoices(id: string): Promise<Invoice[]> {
    const all: Invoice[] = []
    for (let page = 0; page < 20; page++) {
      const r = await mp<{ paging?: { total?: number }; results?: Invoice[] }>(`/authorized_payments/search?preapproval_id=${encodeURIComponent(id)}&offset=${all.length}&limit=15`)
      if (!Array.isArray(r.results)) throw new BillingError(502, 'provider', 'Resposta de cobranças inválida.')
      all.push(...r.results)
      if (!r.results.length || all.length >= (r.paging?.total ?? 0)) break
    }
    return all
  }

  /** Refaz a situação a partir do Mercado Pago. Repetir ou trocar a ordem dos avisos dá o mesmo resultado. */
  async function sync(row: SubscriptionRow): Promise<SubscriptionRow> {
    const remote = await mp<Preapproval>(`/preapproval/${encodeURIComponent(row.preapproval_id)}`)
    if (remote.external_reference !== row.user_id) throw new BillingError(502, 'provider', 'Assinatura não corresponde à conta.')
    const charges = (await invoices(row.preapproval_id))
      .map((i) => ({ at: validIso(i.debit_date) ?? validIso(i.date_created), id: i.payment?.id, status: i.payment?.status }))
      .filter((c): c is { at: string; id: string | number; status: string } => !!c.at && c.id != null && !!c.status)
      .sort((a, b) => a.at.localeCompare(b.at))
    const approved = charges.filter((c) => c.status === 'approved')
    // Estorno ou contestação não reabre o prazo de arrependimento na cobrança seguinte.
    const first = charges.find((c) => ['approved', 'refunded', 'charged_back'].includes(c.status))
    const fields = {
      status: remote.status,
      next_payment_at: remote.status === 'authorized' ? validIso(remote.next_payment_date) : null,
      authorized_at: row.authorized_at ?? (remote.status === 'authorized' ? iso(now()) : null),
      first_payment_id: first ? (first.status === 'approved' ? String(first.id) : null) : row.first_payment_id,
      first_payment_at: first?.at ?? row.first_payment_at,
      paid_until: approved.length ? addMonth(approved[approved.length - 1].at) : null,
      synced_at: iso(now()),
    }
    // Cobrança devolvida ou contestada: não vale o acesso provisório.
    if (!approved.length && first) fields.authorized_at = null
    await db.patch(row.preapproval_id, fields)
    return { ...row, ...fields }
  }
  const setCancelled = async (row: SubscriptionRow) => {
    await mp(`/preapproval/${encodeURIComponent(row.preapproval_id)}`, { method: 'PUT', body: { status: 'cancelled' } })
    const fields = { status: 'cancelled', next_payment_at: null }
    await db.patch(row.preapproval_id, fields)
    return { ...row, ...fields }
  }
  const open = (r: SubscriptionRow) => r.status !== 'cancelled'
  const access = async (userId: string, rows?: SubscriptionRow[]) => computeAccess(rows ?? await db.byUser(userId), await db.courtesyUntil(userId), now())

  return {
    sync,
    async status(userId: string, force = false): Promise<Access> {
      const rows = await Promise.all((await db.byUser(userId)).map(async (row) => {
        const age = now() - (row.synced_at ? Date.parse(row.synced_at) : 0)
        if (!open(row) || age < (force ? 3000 : SYNC_EVERY_MS)) return row
        // Fora do ar, o app segue com a última situação confirmada.
        try { return await sync(row) } catch { return row }
      }))
      return access(userId, rows)
    },
    async checkout(user: { id: string }, input: { payerEmail?: unknown; accepted?: unknown; termsVersion?: unknown }): Promise<{ url: string }> {
      const payer = typeof input.payerEmail === 'string' ? input.payerEmail.trim().toLowerCase() : ''
      if (payer.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payer)) throw new BillingError(400, 'email', 'Confira o e-mail da sua conta Mercado Pago.')
      if (input.accepted !== true || input.termsVersion !== TERMS_VERSION) throw new BillingError(400, 'terms', 'Aceite os Termos atuais para assinar. Recarregue o app se eles mudaram.')
      const rows: SubscriptionRow[] = []
      for (const row of await db.byUser(user.id)) rows.push(open(row) ? await sync(row) : row)
      if (rows.some((r) => ['authorized', 'paused'].includes(r.status))) throw new BillingError(409, 'exists', 'Você já tem uma assinatura. Atualize a tela para vê-la.')
      // Um checkout antigo ainda aberto poderia gerar uma segunda cobrança.
      for (const row of rows.filter((r) => r.status === 'pending')) await setCancelled(row)
      // Reassinou com dias pagos sobrando: a nova cobrança começa quando eles acabam.
      const paid = Math.max(0, ...rows.filter((r) => !r.withdrawn_at && r.paid_until).map((r) => Date.parse(r.paid_until!)))
      const startAt = paid > now() + 60_000 ? iso(paid) : null
      const created = await mp<Preapproval>('/preapproval', { method: 'POST', body: {
        reason: OFFER.reason, external_reference: user.id, payer_email: payer, status: 'pending',
        back_url: `${deps.appUrl}/?assinatura=retorno`,
        auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: OFFER.priceCents / 100, currency_id: OFFER.currency, ...(startAt ? { start_date: startAt } : {}) },
      } })
      if (!created.id || !isCheckoutUrl(created.init_point)) throw new BillingError(502, 'provider', 'O Mercado Pago não abriu o pagamento. Tente de novo.')
      await db.insert({ preapproval_id: created.id, user_id: user.id, status: 'pending', amount_cents: OFFER.priceCents, terms_version: TERMS_VERSION, accepted_at: iso(now()),
        start_at: startAt, authorized_at: null, next_payment_at: null, first_payment_id: null, first_payment_at: null, paid_until: null, withdrawn_at: null, synced_at: null })
      return { url: created.init_point }
    },
    /** Para as próximas cobranças; o período pago continua valendo. */
    async cancel(userId: string): Promise<Access> {
      for (const row of (await db.byUser(userId)).filter(open)) {
        const fresh = await sync(row)
        if (open(fresh)) await setCancelled(fresh)
      }
      return access(userId)
    },
    /** Arrependimento: cancela, devolve tudo e encerra o acesso. */
    async withdraw(userId: string): Promise<Access> {
      const rows: SubscriptionRow[] = []
      for (const row of await db.byUser(userId)) rows.push(row.withdrawn_at ? row : await sync(row))
      const row = rows.find((r) => (withdrawLimit(r) ?? 0) > now())
      if (!row) throw new BillingError(409, 'window', 'O prazo de 7 dias para devolução já passou. Você ainda pode cancelar as próximas cobranças.')
      if (open(row)) await setCancelled(row)
      await mp(`/v1/payments/${encodeURIComponent(row.first_payment_id!)}/refunds`, { method: 'POST', body: {}, idempotency: `winfit-withdraw-${row.first_payment_id}` })
      await db.patch(row.preapproval_id, { withdrawn_at: iso(now()) })
      return access(userId)
    },
    /** Só apaga a conta depois que nenhuma cobrança pode mais acontecer. */
    async deleteAccount(userId: string): Promise<void> {
      for (const row of (await db.byUser(userId)).filter(open)) {
        const fresh = await sync(row)
        if (open(fresh)) await setCancelled(fresh)
      }
      await db.deleteUser(userId)
    },
    async webhook(topic: string, dataId: string): Promise<'synced' | 'ignored'> {
      let id = dataId
      if (topic === 'subscription_authorized_payment') id = (await mp<{ preapproval_id?: string }>(`/authorized_payments/${encodeURIComponent(dataId)}`)).preapproval_id ?? ''
      else if (topic !== 'subscription_preapproval') return 'ignored'
      const row = id ? await db.byId(id) : null
      if (!row) return 'ignored'
      await sync(row)
      return 'synced'
    },
  }
}

export function createHandler(deps: Deps) {
  const billing = createBilling(deps)
  const origin = new URL(deps.appUrl).origin
  const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (req.method !== 'POST') return json(405, { error: 'method' })
    try {
      const text = await req.text()
      if (text.length > 20_000) return json(413, { error: 'size' })
      let body: Record<string, unknown> = {}
      try { const parsed = text ? JSON.parse(text) : {}; if (parsed && typeof parsed === 'object') body = parsed } catch { return json(400, { error: 'json' }) }

      if (url.pathname.endsWith('/webhook')) {
        const data = body.data as { id?: unknown } | undefined
        const dataId = url.searchParams.get('data.id') ?? (data?.id != null ? String(data.id) : '')
        const topic = url.searchParams.get('type') ?? String(body.type ?? '')
        if (!dataId || !(await validSignature(deps.webhookSecret, req.headers.get('x-signature'), req.headers.get('x-request-id'), dataId))) return json(401, { error: 'signature' })
        return json(200, { result: await billing.webhook(topic, dataId) })
      }

      const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
      const user = token ? await deps.db.user(token) : null
      if (!user) return json(401, { error: 'auth', message: 'Entre de novo na sua conta.' })
      switch (body.action) {
        case 'status': return json(200, await billing.status(user.id, body.force === true))
        case 'checkout': return json(200, await billing.checkout(user, body))
        case 'cancel': return json(200, await billing.cancel(user.id))
        case 'withdraw': return json(200, await billing.withdraw(user.id))
        case 'delete_account':
          if (body.confirm !== 'EXCLUIR') return json(400, { error: 'confirm' })
          await billing.deleteAccount(user.id)
          return json(200, { deleted: true })
        default: return json(400, { error: 'action' })
      }
    } catch (error) {
      if (error instanceof BillingError) return json(error.status, { error: error.code, message: error.message })
      console.error('billing:', error instanceof Error ? error.message : 'erro')
      return json(500, { error: 'internal', message: 'Algo falhou do nosso lado. Tente de novo em alguns minutos.' })
    }
  }
}
