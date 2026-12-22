import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { accessStore, isBillingEnabled, refreshAccess, takeAfterLogin } from '../lib/billing'
import { useAuth } from './AuthProvider'

/** Mantém a situação da assinatura em dia e leva a pessoa de volta ao ponto certo após login ou pagamento. */
export default function BillingWatcher() {
  const nav = useNavigate()
  const { session } = useAuth()

  // O Mercado Pago volta para /?assinatura=retorno (sem #, que ele não preserva).
  useEffect(() => {
    if (!isBillingEnabled || new URLSearchParams(window.location.search).get('assinatura') !== 'retorno') return
    window.history.replaceState(null, '', window.location.pathname)
    nav('/assinatura?retorno=1', { replace: true })
  }, [nav])

  useEffect(() => {
    if (!isBillingEnabled || !session?.user) return
    const to = takeAfterLogin()
    if (to) nav(to, { replace: true })
    const check = () => { if (navigator.onLine !== false) void refreshAccess(session).catch(() => { /* vale a última situação confirmada */ }) }
    check()
    // Quem pagou no navegador e voltou ao app instalado vê a mudança sem reabrir.
    const visible = () => { if (!document.hidden && Date.now() - (accessStore.getState()?.checkedAt ?? 0) > 60_000) check() }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [session, nav])
  return null
}
