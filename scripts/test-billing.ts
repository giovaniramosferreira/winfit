import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { BillingError, addMonth, computeAccess, createBilling, createHandler, validSignature, type Db, type SubscriptionRow } from '../supabase/functions/billing/core.ts'
import { restDb } from '../supabase/functions/billing/db.ts'
import { OFFER, TERMS_VERSION } from '../supabase/functions/_shared/offer.ts'
import { gate, parseCachedAccess, workoutsDone } from '../src/lib/billing'
import { hasAutoSaveChoice, shouldAutoSave, readAutoSave, writeAutoSave } from '../src/lib/autoSave'

const DAY = 86_400_000
let clock = Date.parse('2026-12-21T12:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()

function world() {
  const rows = new Map<string, SubscriptionRow>(), deleted: string[] = [], calls: string[] = []
  const subs = new Map<string, any>(), pays = new Map<string, any[]>(), courtesy = new Map<string, string>()
  let n = 0, down = false
  const db: Db = {
    user: async (t) => t.startsWith('tok-') ? { id: t.slice(4) } : null,
    byUser: async (u) => [...rows.values()].filter((r) => r.user_id === u), byId: async (i) => rows.get(i) ?? null,
    insert: async (r) => { assert.ok(!rows.has(r.preapproval_id)); rows.set(r.preapproval_id, r) },
    patch: async (i, f) => { rows.set(i, { ...rows.get(i)!, ...f }) },
    courtesyUntil: async (u) => courtesy.get(u) ?? null, deleteUser: async (u) => { deleted.push(u) },
  }
  const request = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input), method = init.method ?? 'GET', body = init.body ? JSON.parse(String(init.body)) : null
    calls.push(`${method} ${url.pathname}`)
    if (down) return new Response('{}', { status: 500 })
    const ok = (v: unknown) => new Response(JSON.stringify(v), { status: 200 })
    if (method === 'POST' && url.pathname === '/preapproval') { const id = `Sub${++n}`; subs.set(id, { ...body, id }); pays.set(id, []); return ok({ id, status: 'pending', init_point: `https://www.mercadopago.com.br/subscriptions/checkout?preapproval_id=${id}` }) }
    let m = url.pathname.match(/^\/preapproval\/(.+)$/)
    if (m) { const s = subs.get(m[1]); if (method === 'PUT') Object.assign(s, body); return ok(s) }
    if (url.pathname === '/authorized_payments/search') { const all = pays.get(url.searchParams.get('preapproval_id')!)!; const o = Number(url.searchParams.get('offset')); return ok({ paging: { total: all.length }, results: all.slice(o, o + 15) }) }
    m = url.pathname.match(/^\/authorized_payments\/(.+)$/)
    if (m) return ok({ preapproval_id: [...pays].find(([, p]) => p.some((x) => x.id === m![1]))?.[0] })
    m = url.pathname.match(/^\/v1\/payments\/(.+)\/refunds$/)
    if (m) { assert.ok((init.headers as any)['X-Idempotency-Key']); for (const p of pays.values()) for (const x of p) if (String(x.payment.id) === m[1]) x.payment.status = 'refunded'; return ok({ status: 'approved' }) }
    return new Response('{}', { status: 404 })
  }) as typeof fetch
  const deps = { db, request, now: () => clock, accessToken: 't', webhookSecret: 'segredo', appUrl: 'https://app.example' }
  return { rows, subs, pays, deleted, calls, courtesy, billing: createBilling(deps), handler: createHandler(deps), setDown: (v: boolean) => { down = v },
    authorize: (id: string) => Object.assign(subs.get(id), { status: 'authorized', next_payment_date: iso(clock + 30 * DAY) }),
    pay: (id: string, status = 'approved', at = clock) => pays.get(id)!.push({ id: `inv${pays.get(id)!.length}-${id}`, debit_date: iso(at), payment: { id: 900 + pays.get(id)!.length, status } }) }
}
const input = { payerEmail: 'a@b.co', accepted: true, termsVersion: TERMS_VERSION }

assert.equal(addMonth('2027-01-31T10:00:00.000Z'), '2027-02-28T10:00:00.000Z')
assert.equal(addMonth('2026-12-21T10:00:00.000Z'), '2027-01-21T10:00:00.000Z')

{ // compra, aviso, renovação recusada e cancelamento
  const w = world()
  await assert.rejects(w.billing.checkout({ id: 'u1' }, { ...input, accepted: false }), /Termos/)
  await assert.rejects(w.billing.checkout({ id: 'u1' }, { ...input, payerEmail: 'x' }), /e-mail/)
  const { url } = await w.billing.checkout({ id: 'u1' }, input)
  assert.match(url, /mercadopago\.com\.br/)
  assert.equal(w.subs.get('Sub1').auto_recurring.transaction_amount, 49)
  assert.equal((await w.billing.status('u1', true)).state, 'pending')
  assert.equal((await w.billing.status('u1', true)).access, false)
  w.authorize('Sub1')
  assert.equal(await w.billing.webhook('subscription_preapproval', 'Sub1'), 'synced')
  assert.equal((await w.billing.status('u1')).access, true, 'acesso provisório até a primeira cobrança aparecer')
  w.pay('Sub1')
  await w.billing.webhook('subscription_authorized_payment', 'inv0-Sub1')
  let a = await w.billing.status('u1')
  assert.equal(a.state, 'active'); assert.ok(a.withdrawUntil)
  await assert.rejects(w.billing.checkout({ id: 'u1' }, input), (e: BillingError) => e.status === 409)
  const start = clock
  clock = Date.parse('2027-01-22T12:00:00Z'); w.pay('Sub1', 'rejected')
  a = await w.billing.status('u1', true); assert.equal(a.state, 'late'); assert.equal(a.access, true)
  clock = Date.parse('2027-01-27T12:00:00Z')
  assert.equal((await w.billing.status('u1', true)).access, false, 'acabou a tolerância')
  clock += 60_000 // consultas repetidas em menos de 3 s não vão ao Mercado Pago
  w.pay('Sub1'); a = await w.billing.status('u1', true); assert.equal(a.state, 'active'); assert.equal(a.withdrawUntil, null)
  await assert.rejects(w.billing.withdraw('u1'), /7 dias/)
  a = await w.billing.cancel('u1')
  assert.equal(w.subs.get('Sub1').status, 'cancelled'); assert.equal(a.state, 'canceled'); assert.equal(a.access, true)
  assert.equal(a.accessUntil, '2027-02-27T12:01:00.000Z')
  // reassinar com dias pagos não cobra em dobro
  await w.billing.checkout({ id: 'u1' }, input)
  assert.equal(w.subs.get('Sub2').auto_recurring.start_date, '2027-02-27T12:01:00.000Z')
  w.authorize('Sub2'); a = await w.billing.status('u1', true); assert.equal(a.state, 'active')
  clock = start
}
{ // arrependimento devolve tudo; um aviso atrasado não reabre o acesso
  const w = world(); await w.billing.checkout({ id: 'u2' }, input); w.authorize('Sub1'); w.pay('Sub1')
  await w.billing.status('u2', true); clock += 6 * DAY
  const a = await w.billing.withdraw('u2')
  assert.equal(a.access, false); assert.equal(a.withdrawUntil, null); assert.equal(w.subs.get('Sub1').status, 'cancelled')
  assert.equal(w.pays.get('Sub1')![0].payment.status, 'refunded')
  await w.billing.webhook('subscription_preapproval', 'Sub1')
  assert.equal((await w.billing.status('u2')).access, false)
  assert.ok(w.rows.get('Sub1')!.withdrawn_at)
  clock -= 6 * DAY
}
{ // contestação tira o acesso; checkout antigo é encerrado; mais de 15 cobranças
  const w = world(); await w.billing.checkout({ id: 'u3' }, input); await w.billing.checkout({ id: 'u3' }, input)
  assert.equal(w.subs.get('Sub1').status, 'cancelled')
  w.authorize('Sub2'); w.pay('Sub2', 'charged_back')
  assert.equal((await w.billing.status('u3', true)).access, false)
  for (let i = 0; i < 20; i++) w.pay('Sub2', 'approved', clock - (20 - i) * 30 * DAY)
  clock += 60_000
  assert.equal((await w.billing.status('u3', true)).access, true, 'lê além da primeira página')
}
{ // fora do ar: mantém o acesso já confirmado, mas não apaga a conta
  const w = world(); await w.billing.checkout({ id: 'u4' }, input); w.authorize('Sub1'); w.pay('Sub1'); await w.billing.status('u4', true)
  clock += 3_600_000; w.setDown(true)
  assert.equal((await w.billing.status('u4')).access, true)
  await assert.rejects(w.billing.deleteAccount('u4')); assert.deepEqual(w.deleted, [])
  await assert.rejects(w.billing.webhook('subscription_preapproval', 'Sub1'), 'erro faz o Mercado Pago repetir o aviso')
  w.setDown(false); await w.billing.deleteAccount('u4')
  assert.deepEqual(w.deleted, ['u4']); assert.equal(w.subs.get('Sub1').status, 'cancelled')
}
{ // outra conta não herda assinatura; cortesia
  const w = world(); await w.billing.checkout({ id: 'u5' }, input); w.subs.get('Sub1').external_reference = 'outro'; w.authorize('Sub1')
  assert.equal((await w.billing.status('u5', true)).access, false)
  w.courtesy.set('u6', iso(clock + DAY)); const a = await w.billing.status('u6'); assert.equal(a.access, true); assert.equal(a.courtesy, true)
  assert.equal(computeAccess([], null, clock).state, 'none')
}
{ // HTTP: login, assinatura do aviso e CORS
  const w = world(); await w.billing.checkout({ id: 'u7' }, input)
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => w.handler(new Request(`https://x.co/functions/v1/billing${path}`, { method: 'POST', headers, body: JSON.stringify(body) }))
  assert.equal((await post('', { action: 'status' })).status, 401)
  const ok = await post('', { action: 'status' }, { authorization: 'Bearer tok-u7' })
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('access-control-allow-origin'), 'https://app.example')
  assert.equal((await post('', { action: 'delete_account' }, { authorization: 'Bearer tok-u7' })).status, 400)
  assert.equal((await post('', { action: 'x' }, { authorization: 'Bearer tok-u7' })).status, 400)
  const notice = { type: 'subscription_preapproval', data: { id: 'Sub1' } }
  assert.equal((await post('/webhook?data.id=Sub1&type=subscription_preapproval', notice)).status, 401)
  const v1 = createHmac('sha256', 'segredo').update('id:sub1;request-id:r1;ts:1;').digest('hex')
  const good = await post('/webhook?data.id=Sub1&type=subscription_preapproval', notice, { 'x-signature': `ts=1,v1=${v1}`, 'x-request-id': 'r1' })
  assert.equal(good.status, 200); assert.equal((await good.json()).result, 'synced')
  assert.equal(await validSignature('segredo', `ts=1,v1=${v1.replace(/.$/, (c) => c === '0' ? '1' : '0')}`, 'r1', 'Sub1'), false)
  assert.equal(await validSignature('', `ts=1,v1=${v1}`, 'r1', 'Sub1'), false)
}
{ // banco: chave secreta fora das chamadas de usuário, filtros codificados
  const seen: [string, any][] = []
  const db = restDb('https://p.co', 'pub', 'sb_secret_x', (async (u: string, i: any) => { seen.push([u, i]); return new Response(u.includes('/user') ? '{"id":"u"}' : '[]') }) as any)
  await db.user('tok'); assert.equal(seen[0][1].headers.apikey, 'pub')
  await db.byId('a&b=1'); assert.ok(seen[1][0].endsWith('preapproval_id=eq.a%26b%3D1')); assert.equal(seen[1][1].headers.Authorization, undefined)
}
{ // regra no app
  const s = (status: any, logs = 1) => ({ status, logs: Array(logs).fill({}) as any })
  assert.equal(workoutsDone([s('completed'), s('partial'), s('partial', 0), s('active')], [{ status: 'completed' }, { status: 'interrupted' }]), 3)
  assert.equal(gate(false, 99, null).allowed, true); assert.equal(gate(true, OFFER.freeWorkouts - 1, null).allowed, true); assert.equal(gate(true, OFFER.freeWorkouts, null).allowed, false)
  const cached = { userId: 'u', checkedAt: 0, value: { ...computeAccess([], iso(clock + DAY), clock) } }
  assert.equal(gate(true, 99, cached, clock).allowed, true, 'vale sem internet até a data'); assert.equal(gate(true, 99, cached, clock + 2 * DAY).allowed, false)
  assert.equal(parseCachedAccess('{'), null); assert.equal(parseCachedAccess('{"userId":"u"}'), null)
}
{ // salvamento automático
  const auto = { on: true, modules: false }, base = { auto, status: 'pending', owner: 'u', userId: 'u', training: false }
  assert.equal(shouldAutoSave(base), true)
  for (const patch of [{ auto: { on: false, modules: false } }, { owner: null }, { owner: 'outro' }, { training: true }, { status: 'synced' }, { status: 'error' }]) assert.equal(shouldAutoSave({ ...base, ...patch }), false)
  const m = new Map<string, string>(), port = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } }
  assert.equal(hasAutoSaveChoice('u', port), false)
  writeAutoSave('u', auto, port); assert.equal(hasAutoSaveChoice('u', port), true); assert.equal(hasAutoSaveChoice('v', port), false); assert.equal(readAutoSave('u', port).on, true); assert.equal(readAutoSave('v', port).on, false)
}
console.log('Assinatura: compra, avisos, renovação, cancelamento, devolução, exclusão, bloqueio e salvamento automático OK')
