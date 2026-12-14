import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'



import { useStore } from '../src/lib/store'
import { generatePlan } from '../src/lib/generator'
import type { TrainingProfile } from '../src/types'
const { sessionModules, startTraining } = await import('../src/data/sessionModules')
const { default: Training } = await import('../src/pages/Training')
const { default: Home } = await import('../src/pages/Home')
const { default: More } = await import('../src/pages/More')
const profile: TrainingProfile = { goal:'health', experience:'none', currentState:'sometimes', location:'gym_full', equipment:['halteres','barra','banco','maquinas','polia','peso_corporal'], frequency:3, sessionTimeMin:30, limitations:[], biometrics:{}, version:1 }
const plan = generatePlan(profile,'module-test')
useStore.setState({ profile,plan,sessions:[],activeSession:null,prs:[],seed:'module-test' })
const render = (el: ReturnType<typeof createElement>) => {
  const initial = useStore.getInitialState(); const previous = { ...initial }
  Object.assign(initial,useStore.getState())
  try { return renderToStaticMarkup(createElement(StaticRouter,{ location:'/home' },el)) }
  finally { Object.assign(initial,previous) }
}
assert.equal(sessionModules.length,4)
const hub = render(createElement(Home))
for (const path of ['/training','/calisthenics','/circuit','/more']) assert.ok(hub.includes(`href="${path}"`),path)
const more = render(createElement(More))
for (const path of ['/library','/pelvic','/nutrition','/routine','/assistant','/tools','/profile']) assert.ok(more.includes(`href="${path}"`),`Mais: ${path}`)
assert.ok(!hub.includes('href="/pelvic"'), 'Wellbeing lives in Mais, keeping Home to one decision')
assert.match(hub,/Começar treino/, 'Home starts the next workout directly')
assert.match(hub,/class="hub-train"/, 'Training modes lead the page')
assert.equal((hub.match(/class="home-module-art /g) || []).length, 2, 'Gym and calisthenics keep their illustrations')
assert.ok(!hub.includes('Kegel'), 'Unavailable features are not advertised on Home')
assert.ok(!hub.includes('Instalar o WinFit'), 'Installation stays available in Profile instead of stretching Home')
assert.match(hub,/0 de 3 treinos/, 'Weekly summary shows actual recorded sessions against the local goal')
const gym = render(createElement(Training,{ mode:'gym' }))
assert.match(gym,/Academia/)
assert.match(gym,/Começar treino/)
const home = render(createElement(Training,{ mode:'home' }))
assert.match(home,/Calistenia/)
assert.match(home,/Casa A/)
assert.ok(!home.includes('Escolher outro dia'))
assert.ok(!home.includes('Último recorde'))
assert.equal(startTraining('gym',plan.days[0].id),'started')
const first = useStore.getState().activeSession!
const resumeHub = render(createElement(Home))
assert.match(resumeHub,/Retomar treino/)
assert.match(resumeHub,/home-resume/, 'Active workout resumes from the main action')
useStore.setState({ sessions: [{ ...first, status: 'completed', endedAt: Date.now() }] })
assert.match(render(createElement(Home)), /1 de 3 treinos/, 'Completed sessions update the weekly summary')
useStore.setState({ sessions: [] })
useStore.getState().setCurrentIndex(1)
assert.equal(startTraining('home'),'resumable')
assert.equal(useStore.getState().activeSession!.id,first.id)
assert.equal(useStore.getState().activeSession!.currentIndex,1)
useStore.setState({activeSession:{...useStore.getState().activeSession!,startedAt:1}})
assert.equal(startTraining('gym',plan.days[1].id),'expired')
assert.equal(useStore.getState().activeSession!.id,first.id)
const activeHome = render(createElement(Training,{ mode:'home' }))
assert.match(activeHome,/Academia em andamento/)
assert.ok(activeHome.includes(first.dayLabel))
console.log('Session modules: four links, separate training modes, active session and index preserved OK')

// A session from another module remains separate from the requested proposal.
useStore.setState({ activeSession: { ...first, source: 'gym' } })
const crossMode = render(createElement(Training, { mode: 'home' }))
assert.match(crossMode, /Calistenia/)
assert.match(crossMode, /Retomar treino/)
assert.equal((crossMode.match(/Retomar treino/g) || []).length, 1)
assert.ok(!crossMode.includes('Pectoralis major'), 'Training uses familiar muscle labels')
