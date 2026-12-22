import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../components/AuthProvider'
import { isGoogleAuthConfigured } from '../lib/auth'
import { useStore } from '../lib/store'
import GoogleSignInButton, { GoogleMark } from '../components/GoogleSignInButton'
import { EXERCISES } from '../data/exercises'
import SellerInfo from '../components/SellerInfo'
import { isBillingEnabled, money, OFFER } from '../lib/billing'
import './landing.css'

const headline = ['Cada', 'treino', 'sabe', 'quanto', 'você', 'vai', 'levantar.']

const steps = [
  { title: 'Responda 9 perguntas', detail: 'Objetivo, dias por semana, tempo e equipamento. O plano sai na hora.' },
  { title: 'Veja o treino antes', detail: 'Exercícios, carga da última vez, meta de hoje e quanto tempo leva.' },
  { title: 'Suba com prova', detail: 'Fechou todas as séries? O app sobe a carga. Não fechou? Repete. Sem achismo.' },
]

const modules = [
  { name: 'Academia', detail: 'Plano para o seu objetivo, séries registradas e cargas que evoluem.' },
  { name: 'Calistenia', detail: 'Treino em casa com o peso do corpo, sem equipamento.' },
  { name: 'Circuito', detail: 'Cardio e core por tempo, em voltas de cerca de 9 minutos.' },
  { name: 'Alimentação', detail: 'Diário de refeições com o total do dia e a sua meta.' },
]

/* Prévia animada do app (dados de exemplo) */
const demoRows = [
  { name: 'Leg press', meta: '3×10', load: '180 kg', note: 'antes 170', up: true },
  { name: 'Supino reto', meta: '3×8', load: '62,5 kg', note: 'antes 60', up: true },
  { name: 'Remada curvada', meta: '3×10', load: '50 kg', note: 'repetir', up: false },
  { name: 'Prancha', meta: '2×45 s', load: '45 s', note: 'antes 40', up: true },
]

export default function Landing() {
  const { session, configured } = useAuth()
  const onboarded = useStore(s => s.profile !== null && s.plan !== null)
  const start = onboarded ? '/home' : '/onboarding'
  const cta = session?.user || onboarded ? 'Abrir meu app' : 'Montar meu plano'
  const root = useRef<HTMLDivElement>(null)

  // Seções aparecem ao rolar. Sem suporte ou com movimento reduzido, tudo já fica visível.
  useEffect(() => {
    const el = root.current
    if (!el || typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.classList.add('reveal-on')
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
    }, { threshold: .18 })
    el.querySelectorAll('[data-reveal]').forEach(n => io.observe(n))
    return () => io.disconnect()
  }, [])

  const names = EXERCISES.map(e => e.name)
  return <div className="landing welcome" ref={root}>
    <header className="landing-nav">
      <nav className="landing-wrap between" aria-label="Navegação principal">
        <Link to="/" className="wordmark" aria-label="WinFit início"><span className="wf-mark" aria-hidden="true">W</span>Win<em>Fit</em></Link>
        <div className="welcome-nav-links">
          <button className="welcome-how-link" onClick={() => document.getElementById('como-funciona')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>Como funciona</button>
          {(session?.user || configured) && <Link to={session?.user ? start : '/login'} className="welcome-nav-login">{!session?.user && isGoogleAuthConfigured && <GoogleMark />}{session?.user ? 'Abrir meu app' : 'Entrar'}</Link>}
        </div>
      </nav>
    </header>

    <main id="conteudo">
      <section className="welcome-hero" aria-labelledby="welcome-title">
        <div className="landing-wrap welcome-hero-grid">
          <div className="welcome-copy">
            <h1 id="welcome-title">{headline.map((w, i) => <span key={i} className="word" style={{ ['--i' as string]: i }}>{w} </span>)}</h1>
            <p className="welcome-lead">O WinFit monta seu plano, mostra a carga da última vez e avisa quando subir. Na academia ou em casa, sem cadastro.</p>
            <div className="welcome-actions">
              <Link className="btn welcome-cta" to={start}>{cta}<span aria-hidden="true">→</span></Link>
              {!session?.user && <GoogleSignInButton />}
            </div>
            {isBillingEnabled && <p className="landing-price">{OFFER.freeWorkouts} treinos grátis, sem cartão. Depois, {money(OFFER.priceCents)} por mês.</p>}
            <p className="welcome-no-account">Seus dados ficam no seu aparelho.</p>
          </div>

          <figure className="welcome-device" aria-label="Prévia do app: treino do dia com cargas">
            <div className="device">
              <div className="device-top"><span>‹ Treinar</span><span className="num">exemplo</span></div>
              <div className="device-cover">
                <small>Próximo treino · Academia</small>
                <b>Corpo inteiro C</b>
                <div className="device-stats">
                  <span><i className="num">52</i>min</span><span><i className="num">14</i>séries</span><span><i className="num">6,8t</i>volume</span>
                </div>
              </div>
              <ol className="device-rows">{demoRows.map((r, i) => <li key={r.name} style={{ ['--i' as string]: i }}>
                <span className="device-thumb" aria-hidden="true" />
                <span className="device-name">{r.name}<small className="num">{r.meta}</small></span>
                <span className="device-load num">{r.load}<small className={r.up ? 'up' : undefined}>{r.note}</small></span>
              </li>)}</ol>
              <div className="device-cta">Começar treino</div>
              <div className="device-toast" role="presentation"><span>Recorde</span>Supino reto · 62,5 kg</div>
            </div>
          </figure>
        </div>
      </section>

      <div className="welcome-marquee" aria-hidden="true">
        <div className="marquee-track">{[...names, ...names].map((n, i) => <span key={i}>{n}</span>)}</div>
      </div>

      <section id="como-funciona" className="welcome-how" aria-labelledby="how-title">
        <div className="landing-wrap">
          <h2 id="how-title" data-reveal>Do zero ao primeiro treino em 2 minutos.</h2>
          <ol className="welcome-steps">{steps.map((s, i) => <li key={s.title} data-reveal style={{ ['--i' as string]: i }}>
            <span className="step-n num">{i + 1}</span><h3>{s.title}</h3><p>{s.detail}</p>
            {i === 2 && <div className="step-bars" aria-hidden="true">{[48, 52, 52, 58, 62, 70].map((h, j) => <i key={j} style={{ ['--h' as string]: `${h}%`, ['--j' as string]: j }} />)}</div>}
          </li>)}</ol>
        </div>
      </section>

      <section className="welcome-modules-band" aria-labelledby="modules-title">
        <div className="landing-wrap">
          <h2 id="modules-title" data-reveal>Um app para o treino inteiro.</h2>
          <ul className="welcome-modules">{modules.map((m, i) => <li key={m.name} data-reveal style={{ ['--i' as string]: i }}><b>{m.name}</b><p>{m.detail}</p></li>)}</ul>
          <p className="welcome-count" data-reveal><span className="num">{EXERCISES.length}</span> exercícios ilustrados, com instruções e substituições.</p>
        </div>
      </section>

      <section className="welcome-closing" aria-labelledby="closing-title">
        <div className="landing-wrap" data-reveal>
          <h2 id="closing-title">Seu próximo treino já está esperando.</h2>
          <Link className="btn welcome-cta invert" to={start}>{cta}<span aria-hidden="true">→</span></Link>
        </div>
      </section>
    </main>

    <footer className="landing-wrap welcome-footer">
      <Link to="/" className="wordmark"><span className="wf-mark" aria-hidden="true">W</span>Win<em>Fit</em></Link>
      <p className="welcome-footer-note">Conteúdo educativo. Não substitui orientação profissional.</p>
      <SellerInfo />
    </footer>
  </div>
}
