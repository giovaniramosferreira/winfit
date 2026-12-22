import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from './AuthProvider'
import { Button, Sheet } from './ui'
import { deleteAccount, isBillingEnabled, useAccess } from '../lib/billing'

export default function DeleteAccount() {
  const nav = useNavigate()
  const { session, logout } = useAuth()
  const access = useAccess()
  const [open, setOpen] = useState(false)
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!isBillingEnabled || !session?.user) return null
  const refundable = access?.value.withdrawUntil && Date.parse(access.value.withdrawUntil) > Date.now()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await deleteAccount(session); logout(); nav('/', { replace: true }) }
    catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível excluir. Tente de novo.'); setBusy(false) }
  }
  return <>
    <Button variant="quiet" onClick={() => setOpen(true)}>Excluir minha conta</Button>
    {open && <Sheet onClose={() => { if (!busy) setOpen(false) }} labelledBy="delete-account-title"><form onSubmit={(e) => void submit(e)}>
      <h2 id="delete-account-title">Excluir sua conta?</h2>
      <p className="small muted" style={{ marginTop: 8 }}>Cancela a assinatura e apaga a conta e o backup na nuvem. Não dá para desfazer. Os treinos salvos neste aparelho continuam aqui.</p>
      {refundable && <p className="note">Você ainda pode desistir e receber o valor de volta. Faça isso em Assinatura antes de excluir.</p>}
      <label className="field" htmlFor="delete-word" style={{ marginTop: 14 }}>Digite EXCLUIR para confirmar</label>
      <input id="delete-word" className="input" autoComplete="off" autoCapitalize="characters" value={word} onChange={(e) => setWord(e.target.value)} />
      {error && <p role="alert" className="small">{error}</p>}
      <Button type="submit" variant="danger" disabled={busy || word.trim().toUpperCase() !== 'EXCLUIR'} style={{ marginTop: 14 }}>{busy ? 'Excluindo…' : 'Excluir conta'}</Button>
      <Button variant="quiet" disabled={busy} onClick={() => setOpen(false)}>Voltar</Button>
    </form></Sheet>}
  </>
}
