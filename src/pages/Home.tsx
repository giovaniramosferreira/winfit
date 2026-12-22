import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { homeSummary } from '../lib/homeSummary'
import { useAuth } from '../components/AuthProvider'
import { startTraining } from '../data/sessionModules'
import HomeArtwork from '../components/HomeArtwork'
import { useCircuitStore } from '../lib/circuitStore'
import Icon from '../components/Icon'
import { Sheet } from '../components/ui'
import StreakCard from '../components/StreakCard'
import { byId, MUSCLE_LABEL } from '../data/exercises'
import { greeting, startOfWeek } from '../lib/helpers'
import { fmtKg } from '../lib/progression'

const DAYS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']

/** Hoje: uma decisão só. O treino do dia no topo, a semana logo abaixo, o resto num toque. */
export default function Home() {
  const nav = useNavigate()
  const active = useStore(s => s.activeSession)
  const sessions = useStore(s => s.sessions)
  const profile = useStore(s => s.profile)
  const plan = useStore(s => s.plan)
  const prs = useStore(s => s.prs)
  const circuitActive = useCircuitStore(s => s.active !== null)
  const { session } = useAuth()
  const metadata = session?.user?.user_metadata
  const name = typeof metadata?.full_name === 'string' ? metadata.full_name : typeof metadata?.name === 'string' ? metadata.name : undefined
  const { weekCount, weekGoal, next } = homeSummary({ profile, plan, sessions, active, name })
  const saveExpired = useStore(s => s.saveExpiredAsPartial)
  const [expired, setExpired] = useState(false)
  const homeOnly = profile?.location === 'home_none'
  const go = () => {
    const result = startTraining(active?.source === 'home' || (!active && homeOnly) ? 'home' : 'gym', active ? undefined : next?.id)
    if (result === 'expired') setExpired(true)
    else if (result === 'locked') nav('/assinatura')
    else if (result !== 'unavailable') nav('/player')
  }

  const firstName = name?.trim().split(/\s+/)[0]?.slice(0, 40)
  const title = active ? active.dayLabel : next?.label ?? 'Seu treino'
  const exerciseIds = active ? active.exercises.map(e => e.exerciseId) : next?.exercises.map(e => e.exerciseId) ?? []
  const muscles = [...new Set(exerciseIds.map(id => byId.get(id)).filter(Boolean).map(ex => MUSCLE_LABEL[ex!.primary]))].slice(0, 3)
  const doneSets = active?.logs.length ?? 0
  const totalSets = active?.exercises.reduce((n, e) => n + e.sets, 0) ?? 0
  const goalMet = !active && weekGoal > 0 && weekCount >= weekGoal
  const lastPR = prs[0]
  const prName = lastPR ? byId.get(lastPR.exerciseId)?.name : undefined

  const week = useMemo(() => {
    const start = startOfWeek()
    const today = new Date(); today.setHours(0, 0, 0, 0)
    return DAYS.map((label, i) => {
      const date = new Date(start); date.setDate(start.getDate() + i)
      const done = sessions.some(s => (s.status === 'completed' || s.status === 'partial') && new Date(s.startedAt).setHours(0, 0, 0, 0) === date.getTime())
      return { label, done, today: date.getTime() === today.getTime() }
    })
  }, [sessions])

  return <main className="page today fade-in">
    <header className="today-top">
      <span className="hub-brand"><span className="wf-mark" aria-hidden="true">W</span>Win<em>Fit</em></span>
      <span className="today-greet">{greeting()}{firstName ? `, ${firstName}` : ''}</span>
    </header>

    <section className="hub-hero today-hero" aria-labelledby="hub-title">
      <p className="today-kicker">{active ? `Em andamento · ${doneSets} de ${totalSets} séries` : goalMet ? 'Meta da semana batida' : 'Treino de hoje'}</p>
      <h1 id="hub-title">{title}</h1>
      {active
        ? <div className="today-progress" aria-hidden="true"><span style={{ width: `${totalSets ? doneSets / totalSets * 100 : 0}%` }} /></div>
        : next && <p className="hub-meta num">{next.exercises.length} exercícios · ~{next.estMin} min</p>}
      {muscles.length > 0 && <ul className="today-muscles" aria-label="Músculos do treino">{muscles.map(m => <li key={m}>{m}</li>)}</ul>}
      <button className="btn hub-cta home-resume" onClick={go}>
        <Icon name="play" />{active ? 'Retomar treino' : 'Começar treino'}
      </button>
      {!active && <Link to={homeOnly ? '/calisthenics' : '/training'} className="today-peek">Ver o treino antes<Icon name="chevron" size={18} /></Link>}
    </section>

    {weekGoal > 0 && <Link to="/progress" className="today-week" aria-label={`${weekCount} de ${weekGoal} treinos nesta semana. Ver progresso`}>
      <div className="today-week-head"><b>Semana</b><span className="num"><b>{weekCount}</b>/{weekGoal} treinos</span></div>
      <ol className="today-days" aria-hidden="true">{week.map((d, i) => <li key={i} className={`${d.done ? 'done' : ''}${d.today ? ' today' : ''}`}><i />{d.label}</li>)}</ol>
    </Link>}

    <StreakCard />

    {lastPR && prName && <Link to={`/exercise/${lastPR.exerciseId}`} className="today-pr">
      <span className="today-pr-tag">Recorde</span>
      <span className="grow">{prName}</span>
      <b className="num">{fmtKg(lastPR.value)} × {lastPR.reps}</b>
    </Link>}

    <h2 className="hub-section">Outros treinos</h2>
    <div className="hub-train" aria-label="Modalidades de treino">
      <Link to="/training" className="hub-card home-module"><HomeArtwork module="gym" /><span className="hub-card-copy"><b>Academia</b><small>Seu plano</small></span></Link>
      <Link to="/calisthenics" className="hub-card home-module"><HomeArtwork module="home" /><span className="hub-card-copy"><b>Calistenia</b><small>Sem equipamento</small></span></Link>
      <Link to="/circuit" className="hub-card hub-card-circuit"><span className="hub-card-icon"><Icon name="timer" size={30} /></span><span className="hub-card-copy"><b>Circuito</b><small>{circuitActive ? 'Pausado' : '~9 min'}</small></span></Link>
    </div>

    <Link to="/more" className="hub-row today-more">
      <span className="hub-row-icon"><Icon name="spark" /></span>
      <span className="hub-row-copy"><b>Bem-estar e ferramentas</b><small>Alimentação, rotina, pausas, 1RM</small></span>
      <Icon name="chevron" />
    </Link>

    {expired && active && <Sheet dismissible={false} labelledBy="hub-expired" onClose={() => setExpired(false)}><div>
      <h2 id="hub-expired">Treino inacabado</h2><p className="small muted">{active.dayLabel}: {active.logs.length} séries registradas.</p>
      <button className="btn btn-primary" onClick={() => { setExpired(false); nav('/player') }}>Continuar treino</button>
      <button className="btn btn-ghost" style={{ marginTop: 10 }} onClick={() => { saveExpired(); setExpired(false) }}>Salvar como parcial</button>
      <button className="btn btn-quiet" onClick={() => setExpired(false)}>Voltar</button>
    </div></Sheet>}
  </main>
}
