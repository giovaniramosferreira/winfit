import { Link } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import { useStore } from '../lib/store'

type Row = { to: string; title: string; caption: string; icon: IconName }
const groups: { title: string; rows: Row[] }[] = [
  { title: 'Treino', rows: [
    { to: '/library', title: 'Exercícios', caption: 'Biblioteca com instruções e trocas', icon: 'book' },
    { to: '/assistant', title: 'Adaptar treino', caption: 'Pouco tempo ou pouco equipamento hoje', icon: 'spark' },
    { to: '/tools', title: 'Ferramentas', caption: '1RM, anilhas e aquecimento', icon: 'bolt' },
  ] },
  { title: 'Bem-estar', rows: [
    { to: '/nutrition', title: 'Alimentação', caption: 'Diário de refeições e meta do dia', icon: 'meal' },
    { to: '/routine', title: 'Rotina', caption: 'Lembretes e checklist da mochila', icon: 'calendar' },
    { to: '/pelvic', title: 'Saúde pélvica', caption: 'Pausa guiada de 1 minuto', icon: 'breath' },
  ] },
]

/** Mais: tudo que não é o treino do dia, num lugar só. */
export default function More() {
  const profile = useStore(s => s.profile)
  return <main className="page more-page fade-in">
    <header className="more-top"><h1>Mais</h1></header>
    {groups.map(g => <section key={g.title} className="more-group" aria-labelledby={`more-${g.title}`}>
      <h2 id={`more-${g.title}`}>{g.title}</h2>
      <ul className="wf-stagger">{g.rows.map((r, i) => <li key={r.to} style={{ ['--i' as string]: i }}><Link to={r.to} className="more-row">
        <span className="more-icon"><Icon name={r.icon} /></span>
        <span className="more-copy"><b>{r.title}</b><small>{r.caption}</small></span>
        <Icon name="chevron" size={18} />
      </Link></li>)}</ul>
    </section>)}
    <section className="more-group" aria-labelledby="more-conta">
      <h2 id="more-conta">Você</h2>
      <ul><li><Link to="/profile" className="more-row">
        <span className="more-icon"><Icon name="user" /></span>
        <span className="more-copy"><b>Perfil e plano</b><small>{profile ? `${profile.frequency} treinos por semana · ${profile.sessionTimeMin} min` : 'Objetivo, plano, dados e conta'}</small></span>
        <Icon name="chevron" size={18} />
      </Link></li></ul>
    </section>
  </main>
}
