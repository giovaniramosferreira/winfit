// Assinatura no app: configuração, última situação confirmada pelo servidor e a regra de quando pedir assinatura.
import { useSyncExternalStore } from 'react'
import { OFFER, type Access } from '../../supabase/functions/_shared/offer'
import type { Session } from '../types'
import { callFunction, isAuthConfigured, onSignOut, type AuthSession } from './auth'

export { OFFER, TERMS_VERSION, type Access } from '../../supabase/functions/_shared/offer'

const env = import.meta.env ?? {} as ImportMetaEnv
/** Quem vende. O Decreto 7.962/2013 exige nome, CPF/CNPJ, endereço e contato visíveis no site. */
export const SELLER = {
  name: env.VITE_SELLER_NAME?.trim() ?? '',
  document: env.VITE_SELLER_DOCUMENT?.trim() ?? '',
  address: env.VITE_SELLER_ADDRESS?.trim() ?? '',
  email: env.VITE_SELLER_EMAIL?.trim() ?? '',
}
export const sellerComplete = (s: typeof SELLER) => Object.values(s).every(Boolean)
/** Só vende com tudo pronto: chave ligada, contas funcionando e vendedor identificado. */
export const isBillingEnabled = env.VITE_BILLING_ENABLED === 'true' && isAuthConfigured && sellerComplete(SELLER)

export const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: cents % 100 ? 2 : 0 })

const CACHE_KEY = 'winfit-access-v1'
export interface CachedAccess { userId: string; checkedAt: number; value: Access }
export function parseCachedAccess(raw: string | null): CachedAccess | null {
  try {
    const v = JSON.parse(raw ?? 'null') as CachedAccess | null
    return v && typeof v.userId === 'string' && v.value && typeof v.value.access === 'boolean' ? v : null
  } catch { return null }
}
const read = () => { try { return parseCachedAccess(localStorage.getItem(CACHE_KEY)) } catch { return null } }

let current: CachedAccess | null = isBillingEnabled ? read() : null
const listeners = new Set<() => void>()
function commit(next: CachedAccess | null) {
  current = next
  try { if (next) localStorage.setItem(CACHE_KEY, JSON.stringify(next)); else localStorage.removeItem(CACHE_KEY) } catch { /* vale até fechar o app */ }
  listeners.forEach((fn) => fn())
}
onSignOut(() => commit(null))
export const accessStore = {
  getState: () => current,
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
}
export const useAccess = () => useSyncExternalStore(accessStore.subscribe, accessStore.getState, accessStore.getState)

async function act(session: AuthSession, body: Record<string, unknown>): Promise<Access> {
  const value = await callFunction<Access>('billing', session, body)
  commit({ userId: session.user!.id, checkedAt: Date.now(), value })
  return value
}
export const refreshAccess = (session: AuthSession, force = false) => act(session, { action: 'status', force })
export const cancelSubscription = (session: AuthSession) => act(session, { action: 'cancel' })
export const withdrawSubscription = (session: AuthSession) => act(session, { action: 'withdraw' })
export const deleteAccount = (session: AuthSession) => callFunction<{ deleted: true }>('billing', session, { action: 'delete_account', confirm: 'EXCLUIR' })
export async function startCheckout(session: AuthSession, payerEmail: string, termsVersion: string): Promise<string> {
  const { url } = await callFunction<{ url: string }>('billing', session, { action: 'checkout', payerEmail, accepted: true, termsVersion })
  const target = new URL(url)
  if (target.protocol !== 'https:' || !/(^|\.)mercadopago\.com(\.br)?$/.test(target.hostname)) throw new Error('Endereço de pagamento inesperado. Nada foi cobrado.')
  return target.href
}

/** Treinos que contam para o período grátis: só os que tiveram alguma série, mais os circuitos concluídos. */
export function workoutsDone(sessions: Pick<Session, 'status' | 'logs'>[], circuits: { status: string }[]): number {
  return sessions.filter((s) => (s.status === 'completed' || s.status === 'partial') && s.logs.length > 0).length + circuits.filter((c) => c.status === 'completed').length
}
export interface Gate { allowed: boolean; freeLeft: number; subscribed: boolean }
/** A data de fim vale sem internet: quem pagou treina no subsolo da academia. */
export function gate(enabled: boolean, done: number, cached: CachedAccess | null, now = Date.now()): Gate {
  const until = cached?.value.accessUntil ? Date.parse(cached.value.accessUntil) : 0
  const subscribed = until > now
  const freeLeft = Math.max(0, OFFER.freeWorkouts - done)
  return { allowed: !enabled || subscribed || freeLeft > 0, freeLeft, subscribed }
}

const AFTER_LOGIN = 'winfit-after-login'
/** O link do e-mail abre outra aba: o destino fica no aparelho por uma hora. */
export function rememberAfterLogin(path: string) { try { localStorage.setItem(AFTER_LOGIN, JSON.stringify({ path, at: Date.now() })) } catch { /* cai no destino padrão */ } }
export function takeAfterLogin(): string | null {
  try {
    const raw = localStorage.getItem(AFTER_LOGIN)
    if (!raw) return null
    localStorage.removeItem(AFTER_LOGIN)
    const v = JSON.parse(raw)
    return v.path === '/assinatura' && Date.now() - v.at < 3_600_000 ? v.path : null
  } catch { return null }
}
