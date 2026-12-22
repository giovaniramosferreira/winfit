import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../components/AuthProvider'
import PageTop from '../components/PageTop'
import Icon from '../components/Icon'
import SellerInfo from '../components/SellerInfo'
import { Alert, Button, Field, confirmDialog } from '../components/ui'
import { useGate } from '../lib/useGate'
import { OFFER, TERMS_VERSION, cancelSubscription, isBillingEnabled, money, refreshAccess, rememberAfterLogin, startCheckout, useAccess, withdrawSubscription } from '../lib/billing'

const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
const PAID = ['Quantos treinos quiser: academia, calistenia e circuito', 'Carga de cada exercício calculada pelo seu último treino', 'Troca de exercício e descanso cronometrado durante o treino']
const ALWAYS = ['Ver histórico, recordes e progresso', 'Exportar ou apagar seus dados', 'Alimentação, rotina e ferramentas']

export default function Subscription() {
  const nav = useNavigate()
  const { session, loading } = useAuth()
  const [params, setParams] = useSearchParams()
  const returning = params.get('retorno') === '1'
  const cached = useAccess()
  const gate = useGate()
  const mine = session?.user && cached?.userId === session.user.id ? cached.value : null
  const [payer, setPayer] = useState<string | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [waiting, setWaiting] = useState(returning)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // Volta do pagamento: o Mercado Pago pode levar alguns segundos para confirmar.
  useEffect(() => {
    if (!returning || !session?.user) return
    let stop = false
    const run = async () => {
      for (let i = 0; i < 10 && !stop; i++) {
        try { if ((await refreshAccess(session, true)).state === 'active') break } catch { /* tenta de novo */ }
        await new Promise((r) => setTimeout(r, 4000))
      }
      if (!stop) { setWaiting(false); setParams({}, { replace: true }) }
    }
    void run()
    return () => { stop = true }
  }, [returning, session, setParams])

  if (!isBillingEnabled) return <Navigate to="/" replace />

  const run = async (name: string, action: () => Promise<unknown>, done = '') => {
    setBusy(name); setError(''); setNotice('')
    try { await action(); if (alive.current) setNotice(done) }
    catch (e) { if (alive.current) setError(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.') }
    finally { if (alive.current) setBusy('') }
  }
  const login = () => { rememberAfterLogin('/assinatura'); nav('/login') }
  const subscribe = (e: React.FormEvent) => {
    e.preventDefault()
    if (session) void run('checkout', async () => { window.location.assign(await startCheckout(session, payer ?? session.user?.email ?? '', TERMS_VERSION)) })
  }
  const cancel = async () => {
    if (!session || !(await confirmDialog({ title: 'Cancelar a assinatura?', message: mine?.accessUntil ? 'Não haverá novas cobranças. Você continua treinando até o fim do período pago.' : 'Não haverá novas cobranças.', confirmLabel: 'Cancelar assinatura', cancelLabel: 'Voltar', destructive: true }))) return
    void run('cancel', () => cancelSubscription(session), 'Assinatura cancelada. Não haverá novas cobranças.')
  }
  const withdraw = async () => {
    if (!session || !(await confirmDialog({ title: `Desistir e receber ${money(mine?.priceCents ?? OFFER.priceCents)} de volta?`, message: 'A assinatura termina agora e o valor volta pelo mesmo meio de pagamento. Seus treinos registrados continuam aqui.', confirmLabel: 'Desistir e receber de volta', cancelLabel: 'Voltar', destructive: true }))) return
    void run('withdraw', () => withdrawSubscription(session), 'Desistência confirmada. Pedimos a devolução ao Mercado Pago; o prazo para aparecer depende do seu banco ou cartão.')
  }

  const live = mine?.state === 'active' || mine?.state === 'late'
  const status = waiting && !live
    ? <section className="card" role="status"><span className="spinner" aria-hidden="true" /><h2 style={{ marginTop: 12 }}>Confirmando com o Mercado Pago</h2><p className="muted small">Leva alguns segundos. Se você não concluiu o pagamento, nada foi cobrado.</p></section>
    : live && mine ? <section className="card sub-status" aria-labelledby="sub-status">
      <h2 id="sub-status">{mine.state === 'late' ? 'Cobrança não aprovada' : 'Assinatura ativa'}</h2>
      {mine.state === 'late'
        ? <p className="small">{mine.access && mine.accessUntil ? `Seu acesso continua até ${day(mine.accessUntil)}. ` : ''}Confira o cartão ou o saldo na sua conta do Mercado Pago; ele tenta cobrar de novo.</p>
        : <dl className="kv"><dt>Valor</dt><dd className="num">{money(mine.priceCents)} por mês</dd>{mine.nextChargeAt && <><dt>Próxima cobrança</dt><dd>{day(mine.nextChargeAt)}</dd></>}</dl>}
      <Button variant="secondary" disabled={!!busy} onClick={() => void cancel()} style={{ marginTop: 14 }}>{busy === 'cancel' ? 'Cancelando…' : 'Cancelar assinatura'}</Button>
    </section> : null
  const left = mine?.state === 'canceled' && mine.accessUntil
    ? <Alert>Assinatura cancelada. Você treina até {day(mine.accessUntil)}, sem novas cobranças.</Alert>
    : mine?.courtesy && mine.accessUntil && !live ? <Alert>Você tem acesso de cortesia até {day(mine.accessUntil)}.</Alert> : null
  const withdrawBlock = mine?.withdrawUntil && Date.parse(mine.withdrawUntil) > Date.now()
    ? <section className="card" style={{ marginTop: 12 }}><h2 className="field-title">Mudou de ideia?</h2><p className="small muted">Até {day(mine.withdrawUntil)} você pode desistir e receber tudo de volta, sem explicar o motivo.</p>
      <Button variant="secondary" disabled={!!busy} onClick={() => void withdraw()} style={{ marginTop: 12 }}>{busy === 'withdraw' ? 'Pedindo a devolução…' : 'Desistir e receber de volta'}</Button></section> : null

  return <main className="page subscription-page fade-in">
    <PageTop title="Assinatura" back="/profile" />
    {error && <Alert tone="danger">{error}</Alert>}
    {notice && <Alert>{notice}</Alert>}
    {status}{left}{withdrawBlock}

    {!live && !waiting && <>
      <section className="sub-offer" aria-labelledby="sub-title">
        <p className="sub-free">{gate.subscribed ? 'Para continuar depois dessa data' : gate.freeLeft > 0 ? `${gate.freeLeft === 1 ? 'Falta 1 treino' : `Faltam ${gate.freeLeft} treinos`} do seu período grátis` : `Você fez seus ${OFFER.freeWorkouts} treinos grátis`}</p>
        <h2 id="sub-title">Continue treinando com o seu plano</h2>
        <p className="sub-price"><b className="num">{money(OFFER.priceCents)}</b> por mês</p>
        <ul className="sub-list">{PAID.map((t) => <li key={t}><Icon name="check" size={18} />{t}</li>)}</ul>
      </section>

      {loading ? <p className="muted" role="status">Verificando sua conta…</p> : !session?.user
        ? <section className="card" style={{ marginTop: 12 }}><Button onClick={login} style={{ width: '100%' }}>Entrar para assinar</Button><p className="small muted" style={{ marginTop: 10 }}>A assinatura fica na sua conta. Seus treinos deste aparelho continuam aqui.</p></section>
        : <form className="card sub-form" onSubmit={subscribe} style={{ marginTop: 12 }}>
          <Field label="E-mail da sua conta Mercado Pago" hint="Precisa ser o mesmo usado para pagar; se for diferente, o Mercado Pago recusa." type="email" autoComplete="email" required maxLength={254} value={payer ?? session.user.email ?? ''} onChange={(e) => setPayer(e.target.value)} />
          <label className="sub-agree"><input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>Tenho 18 anos ou mais e aceito os <Link to="/termos">Termos</Link> e a <Link to="/privacidade">Política de Privacidade</Link>.</span></label>
          <Button type="submit" disabled={!agreed || !!busy} style={{ width: '100%' }}>{busy === 'checkout' ? 'Abrindo o Mercado Pago…' : `Assinar por ${money(OFFER.priceCents)} por mês`}</Button>
          <p className="small muted">Renova todo mês até você cancelar, aqui mesmo. Nos primeiros {OFFER.withdrawalDays} dias, você pode desistir e receber tudo de volta.</p>
        </form>}

      <section className="sub-always" aria-labelledby="sub-always"><h2 id="sub-always">Continua grátis</h2><ul>{ALWAYS.map((t) => <li key={t}>{t}</li>)}</ul></section>
    </>}
    <SellerInfo />
  </main>
}
