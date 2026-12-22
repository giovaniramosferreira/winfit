import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { byId, MUSCLE_LABEL } from '../data/exercises'
import { sessionsThisWeek, startOfWeek } from '../lib/helpers'
import { fmtKg, lastPerformance, suggestFor } from '../lib/progression'
import { policyFor } from '../lib/progressionPolicyStore'
import ExerciseThumb from '../components/ExerciseThumb'
import CountUp from '../components/CountUp'
import type { PlanExercise } from '../types'
import { homeWorkout } from '../lib/homeWorkout'
import { startTraining, type TrainingMode } from '../data/sessionModules'
import Icon from '../components/Icon'
import { isTimedExercise } from '../lib/exerciseRules'
import { useCircuitStore } from '../lib/circuitStore'
import { Sheet } from '../components/ui'

export default function Training({ mode = 'gym' }: { mode?: TrainingMode }) {
  const nav = useNavigate()
  const plan = useStore(s => s.plan)!
  const profile = useStore(s => s.profile)!
  const sessions = useStore(s => s.sessions)
  const active = useStore(s => s.activeSession)
  const prs = useStore(s => s.prs)
  const seed = useStore(s => s.seed)
  const saveExpired = useStore(s => s.saveExpiredAsPartial)
  const [expired, setExpired] = useState(false)
  const [pickDay, setPickDay] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const circuitActive = useCircuitStore(s => s.active !== null)
  const home = useMemo(() => homeWorkout(profile,plan,seed,sessions),[profile,plan,seed,sessions])
  const nextGymDay = useMemo(() => {
    const done = sessions.filter(s => s.planId === plan.id).sort((a,b) => b.startedAt - a.startedAt)
    if (!done.length) return plan.days[0]
    const position = plan.days.findIndex(d => d.id === done[0].dayId)
    return plan.days[(position + 1) % plan.days.length] ?? plan.days[0]
  },[sessions,plan])
  const day = mode === 'home' ? home.day : nextGymDay
  const weekSessions = sessionsThisWeek(sessions)
  const goal = Math.min(profile.frequency,plan.days.length)
  const week = useMemo(() => {
    const start = startOfWeek(); const labels = ['S','T','Q','Q','S','S','D']
    const today = new Date(); today.setHours(0,0,0,0)
    return labels.map((label,i) => { const date = new Date(start); date.setDate(start.getDate()+i)
      return { label, today:date.getTime() === today.getTime(), done:weekSessions.some(s => { const d = new Date(s.startedAt); d.setHours(0,0,0,0); return d.getTime() === date.getTime() }) }
    })
  },[weekSessions])
  const start = (dayId = day.id) => {
    const result = startTraining(mode,dayId)
    if (result === 'expired') { setExpired(true); setPickDay(false) }
    else if (result === 'locked') nav('/assinatura')
    else if (result === 'unavailable') setUnavailable(true)
    else nav('/player')
  }
  const toc = useMemo(() => active ? active.exercises.map(e => ({ id:e.planExerciseId, exerciseId:e.exerciseId, sets:e.sets, repMin:e.repMin, repMax:e.repMax })) : day.exercises,[active,day])
  const origin = active ? active.source === 'home' ? 'Calistenia' : 'Academia' : mode === 'home' ? 'Calistenia' : 'Academia'
  const lastPR = mode === 'gym' ? prs[0] : null
  const preview = useMemo(() => {
    const rows = toc.flatMap(pe => {
      const ex = byId.get(pe.exerciseId); if (!ex) return []
      const sug = suggestFor({ ...pe, restSec: 0, optional: false } as unknown as PlanExercise, ex, sessions, { policy: policyFor(ex.id) })
      const prev = lastPerformance(ex.id, sessions)
      const timed = isTimedExercise(ex.id)
      const external = ex.loadType === 'external'
      const prevBest = prev?.length ? external ? fmtKg(Math.max(...prev.map(l => l.weight))) : `${Math.max(...prev.map(l => l.reps))}${timed ? ' s' : ' reps'}` : null
      const target = sug.weight === null ? 'Calibrar' : external && sug.weight > 0 ? fmtKg(sug.weight) : `${sug.targetReps}${timed ? ' s' : ' reps'}`
      const last = sug.weight === null ? 'primeira vez' : sug.isIncrease && prevBest ? `antes ${prevBest}` : prevBest ? 'repetir' : ''
      const done = !!active && active.logs.filter(l => l.planExerciseId === pe.id).length >= pe.sets
      const volume = external && sug.weight ? sug.weight * sug.targetReps * pe.sets : 0
      return [{ pe, ex, target, last, increase: sug.isIncrease, done, volume }]
    })
    const muscles = [...new Set(rows.map(r => MUSCLE_LABEL[r.ex.primary]))]
    return { rows, muscles, sets: rows.reduce((n,r) => n + r.pe.sets, 0), volume: Math.round(rows.reduce((n,r) => n + r.volume, 0)) }
  },[toc,sessions,active])
  const title = active ? active.dayLabel : day.label.replace(/^Em casa · /, '')
  return <div className="page training-page">
    <h1 className="sr-only">Treinar</h1>
    <nav className="seg" aria-label="Modalidade">
      <Link to="/training" aria-current={mode === 'gym' ? 'page' : undefined}>Academia</Link>
      <Link to="/calisthenics" aria-current={mode === 'home' ? 'page' : undefined}>Calistenia</Link>
    </nav>
    <section className="hero-card training-session wf-preview" aria-labelledby="preview-title">
      <div className="wf-cover">
        <p className="wf-cover-kicker">{active ? `${origin} em andamento` : `Próximo treino · ${origin}`}</p>
        <h2 id="preview-title" className="train-title">{title}</h2>
        <dl className="wf-stats">
          {active
            ? <div><dt>séries feitas</dt><dd className="num"><CountUp value={active.logs.length} /></dd></div>
            : <div><dt>min</dt><dd className="num">~<CountUp value={day.estMin} /></dd></div>}
          <div><dt>séries</dt><dd className="num"><CountUp value={preview.sets} /></dd></div>
          {preview.volume > 0
            ? <div><dt>volume previsto</dt><dd className="num">{preview.volume >= 1000 ? <><CountUp value={preview.volume / 1000} decimals={1} />t</> : <><CountUp value={preview.volume} />kg</>}</dd></div>
            : <div><dt>exercícios</dt><dd className="num"><CountUp value={preview.rows.length} /></dd></div>}
        </dl>
      </div>
      {preview.muscles.length > 0 && <ul className="wf-muscles" aria-label="Músculos do dia">{preview.muscles.map((m,i) => <li key={m} className={i < 2 ? 'hot' : undefined}>{m}</li>)}</ul>}
      <ol className="train-list wf-stagger">{preview.rows.map((row,i) => {
        const { pe, ex, target, last, increase, done } = row
        return <li key={pe.id} style={{ ['--i' as string]: i }} className={done ? 'is-done' : undefined}><Link to={`/exercise/${ex.id}`}>
          <ExerciseThumb exerciseId={ex.id} size={48} />
          <span className="train-t">{ex.name}<small>{MUSCLE_LABEL[ex.primary]} · <span className="num">{pe.sets}×{pe.repMin}–{pe.repMax}{isTimedExercise(ex.id) ? ' s' : ''}</span></small></span>
          <span className="wf-load num">{done ? <b>Feito</b> : target}<small className={increase ? 'up' : undefined}>{done ? `${pe.sets} séries` : last}</small></span>
        </Link></li>
      })}</ol>
      {active || day.exercises.length ? <button className="btn btn-primary train-cta" onClick={() => start()}><Icon name="play" />{active ? 'Retomar treino' : 'Começar treino'}</button> : <p className="note">Nenhum exercício sem equipamento combina com suas limitações.</p>}
      {!active && mode === 'gym' && plan.days.length > 1 && <button className="btn btn-quiet" onClick={() => setPickDay(true)}>Escolher outro dia</button>}
      {unavailable && <p className="note" role="alert">Não foi possível iniciar. Revise o plano no Perfil.</p>}
    </section>
    <Link to="/circuit" className="hub-row hub-quick">
      <span className="hub-row-icon"><Icon name="timer" /></span>
      <span className="hub-row-copy"><b>Circuito cardio e core</b><small>{circuitActive ? 'Pausado · toque para retomar' : '~9 min por volta · sem equipamento'}</small></span>
      <Icon name="chevron" />
    </Link>
    <section className="card training-week" style={{ marginTop:12 }}><div className="between"><h2>Semana</h2><span className="small muted num">{weekSessions.length} de {goal}</span></div>
      <div className="week-dots" style={{ marginTop:8 }}>{week.map((d,i) => <div key={i} className={`week-dot ${d.done ? 'done' : ''} ${d.today ? 'today' : ''}`}><div className="dot">{d.done ? '✓' : ''}</div><div className="lbl">{d.label}</div></div>)}</div>
    </section>
    {lastPR && <Link to={`/exercise/${lastPR.exerciseId}`} className="note" style={{ display:'block', marginTop:14, color:'inherit', textDecoration:'none' }}><b>Último recorde.</b> {byId.get(lastPR.exerciseId)?.name}: <span className="mono num">{fmtKg(lastPR.value)} × {lastPR.reps}</span></Link>}
    {pickDay && <Sheet onClose={() => setPickDay(false)} labelledBy="choose-training"><div>
      <h2 id="choose-training">Escolher dia</h2>{plan.days.map(d => <button key={d.id} className="list-item" onClick={() => start(d.id)}><div className="grow"><h3>{d.label}</h3><span className="small muted num">{d.exercises.length} exercícios · ~{d.estMin} min</span></div><span className="chev">›</span></button>)}
      <button className="btn btn-quiet" onClick={() => setPickDay(false)}>Voltar</button>
    </div></Sheet>}
    {expired && active && <Sheet dismissible={false} labelledBy="training-expired" onClose={() => setExpired(false)}><div>
      <h2 id="training-expired">Treino inacabado</h2><p className="small muted">{active.dayLabel}: {active.logs.length} séries registradas.</p>
      <button className="btn btn-primary" onClick={() => { setExpired(false); nav('/player') }}>Continuar treino</button>
      <button className="btn btn-ghost" style={{ marginTop:10 }} onClick={() => { saveExpired(); setExpired(false) }}>Salvar como parcial</button>
      <button className="btn btn-quiet" onClick={() => setExpired(false)}>Voltar</button>
    </div></Sheet>}
  </div>
}
