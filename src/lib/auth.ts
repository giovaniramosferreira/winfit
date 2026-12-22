/**
 * Cliente mínimo do Supabase REST/Auth. Não traz SDK para manter o PWA leve.
 * Sem as variáveis VITE_SUPABASE_* o produto continua utilizável localmente.
 */
import { cloudTransport } from './cloudTransport'
import { exchangeGoogleCode, googleOAuthReady, prepareGoogleOAuth, readGoogleCallback, GOOGLE_VERIFIER_KEY } from './googleOAuth'
const url = import.meta.env?.VITE_SUPABASE_URL?.replace(/\/$/, '')
const key = import.meta.env?.VITE_SUPABASE_ANON_KEY
const SESSION_KEY = 'winfit-auth-session'
let authEpoch = 0
let restoring: Promise<AuthSession | null> | null = null

export interface AuthSession { access_token: string; refresh_token: string; expires_at?: number; user?: { id: string; email?: string; user_metadata?: { full_name?: unknown; name?: unknown } } }
export const isAuthConfigured = Boolean(url && key)
const googleConfig = { url, key, enabled: import.meta.env?.VITE_GOOGLE_AUTH_ENABLED === 'true' }
export const isGoogleAuthConfigured = googleOAuthReady(googleConfig)
export async function signInWithGoogle() {
  const target = await prepareGoogleOAuth(googleConfig, `${window.location.origin}${window.location.pathname}`, window.sessionStorage)
  window.location.assign(target)
}
export const cloudDestination = url ? new URL(url).hostname : null
export const loadCloudRecord = async (session: AuthSession) => cloudTransport(url!, key!).load(await freshSession(session))
export const saveCloudRecord = async (session: AuthSession, data: Record<string, unknown>, expected: string | null) => cloudTransport(url!, key!).save(await freshSession(session), data, expected)
export const deleteCloudRecord = async (session: AuthSession, expected: string) => cloudTransport(url!, key!).remove(await freshSession(session), expected)

function headers(token?: string) {
  return { apikey: key!, Authorization: `Bearer ${token ?? key!}`, 'Content-Type': 'application/json' }
}
function readSession(): AuthSession | null {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') } catch { return null }
}
function saveSession(session: AuthSession | null) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  else localStorage.removeItem(SESSION_KEY)
}

/** Só estas respostas querem dizer "sessão inválida". Falha do servidor ou da rede não desloga ninguém. */
const rejected = (status: number) => status === 400 || status === 401 || status === 403
const expiring = (session: AuthSession) => !!session.expires_at && session.expires_at < Date.now() / 1000 + 60 && !!session.refresh_token
let refreshing: Promise<AuthSession> | null = null
async function refreshRequest(session: AuthSession): Promise<AuthSession> {
  const run = authEpoch
  const response = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: headers(), body: JSON.stringify({ refresh_token: session.refresh_token }) })
  if (run !== authEpoch) throw new Error('Sessão encerrada.')
  if (!response.ok) {
    if (rejected(response.status)) { saveSession(null); throw new Error('Sua sessão expirou. Entre de novo.') }
    throw new Error('Não foi possível renovar o acesso agora. Tente de novo.')
  }
  const next: AuthSession = await response.json()
  if (run !== authEpoch) throw new Error('Sessão encerrada.')
  next.user = next.user ?? session.user
  saveSession(next)
  return next
}
/** Token válido para a próxima chamada; o de quem abriu o app há mais de uma hora já venceu. */
export async function freshSession(session: AuthSession): Promise<AuthSession> {
  const saved = readSession()
  const current = saved?.user && saved.user.id === session.user?.id ? saved : session
  if (!expiring(current)) return current
  refreshing ??= refreshRequest(current).finally(() => { refreshing = null })
  return refreshing
}
/** Chama uma função do servidor em nome de quem está logado. */
export async function callFunction<T>(name: string, session: AuthSession, body: Record<string, unknown>): Promise<T> {
  const current = await freshSession(session)
  const response = await fetch(`${url}/functions/v1/${name}`, { method: 'POST', headers: headers(current.access_token), body: JSON.stringify(body) })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof data?.message === 'string' ? data.message : 'Não foi possível concluir. Tente de novo em alguns minutos.')
  return data as T
}

async function restoreSessionRequest(): Promise<AuthSession | null> {
  const run = authEpoch
  if (!isAuthConfigured) return null
  const callback = readGoogleCallback(window.location.href)
  if (callback) {
    history.replaceState(null, '', callback.cleanUrl)
    // HashRouter listens to popstate; replaceState alone does not notify it.
    window.dispatchEvent(new PopStateEvent('popstate'))
    if (callback.error) {
      sessionStorage.removeItem(GOOGLE_VERIFIER_KEY)
      throw new Error('O acesso não foi concluído. Tente novamente ou continue sem conta.')
    }
    const session = await exchangeGoogleCode(googleConfig, callback.code!, sessionStorage)
    if (run !== authEpoch) return null
    saveSession(session)
  }
  // Magic-link callbacks arrive in the URL fragment.
  const hash = new URLSearchParams(window.location.hash.slice(1))
  if (hash.get('error_description') || hash.get('error_code')) {
    history.replaceState(null, '', `${location.pathname}${location.search}`)
    throw new Error('Este link expirou ou já foi usado. Peça um novo.')
  }
  const access = hash.get('access_token')
  if (access) {
    const session: AuthSession = { access_token: access, refresh_token: hash.get('refresh_token') || '', expires_at: Number(hash.get('expires_at')) || undefined }
    saveSession(session)
    history.replaceState(null, '', `${location.pathname}${location.search}`)
  }
  let session = readSession()
  if (!session) return null
  const known = session.user
  try {
    if (expiring(session)) session = await refreshRequest(session)
    const user = await fetch(`${url}/auth/v1/user`, { headers: headers(session.access_token) })
    if (run !== authEpoch) return null
    if (rejected(user.status)) { saveSession(null); return null }
    if (!user.ok) throw new Error('Não foi possível verificar sua conta agora.')
    session.user = await user.json()
  } catch (error) {
    // Sem conexão (na academia, por exemplo): continua com a conta já conhecida deste aparelho.
    if (run !== authEpoch || !readSession()) return null
    if (known) return { ...session, user: known }
    throw error
  }
  if (run !== authEpoch) return null
  saveSession(session)
  return session
}
export function restoreSession(): Promise<AuthSession | null> {
  if (!restoring) restoring = restoreSessionRequest().finally(() => { restoring = null })
  return restoring
}

export async function sendMagicLink(email: string) {
  if (!isAuthConfigured) throw new Error('Autenticação ainda não foi configurada.')
  // redirect_to vai na URL: no corpo, o Supabase ignora e usa o endereço padrão do projeto.
  const response = await fetch(`${url}/auth/v1/otp?redirect_to=${encodeURIComponent(window.location.origin + window.location.pathname)}`, {
    method: 'POST', headers: headers(), body: JSON.stringify({ email, create_user: true }),
  })
  if (response.status === 429) throw new Error('Muitos pedidos seguidos. Espere um minuto e tente de novo.')
  if (!response.ok) throw new Error('Não foi possível enviar o e-mail. Tente novamente.')
}
/** Código do e-mail: necessário no app instalado do iPhone, onde o link abre no Safari e não no app. */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  if (!isAuthConfigured) throw new Error('Autenticação ainda não foi configurada.')
  const response = await fetch(`${url}/auth/v1/verify`, { method: 'POST', headers: headers(), body: JSON.stringify({ type: 'email', email, token: code.replace(/\s/g, '') }) })
  if (!response.ok) throw new Error(rejected(response.status) ? 'Código incorreto ou vencido. Confira ou peça outro.' : 'Não foi possível conferir o código. Tente novamente.')
  saveSession(await response.json())
}

const signOutListeners = new Set<() => void>()
export const onSignOut = (fn: () => void) => { signOutListeners.add(fn) }
export function signOut() {
  const session = readSession()
  authEpoch++; saveSession(null)
  signOutListeners.forEach((fn) => fn())
  // Invalida o token também no servidor; sem rede, a saída local já vale.
  if (session?.access_token && isAuthConfigured) void fetch(`${url}/auth/v1/logout?scope=local`, { method: 'POST', headers: headers(session.access_token) }).catch(() => {})
}
