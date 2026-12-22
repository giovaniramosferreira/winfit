import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { cloudDestination, deleteCloudRecord, isAuthConfigured, loadCloudRecord, restoreSession, saveCloudRecord, signOut, type AuthSession } from '../lib/auth'
import { useStore } from '../lib/store'
import { applicationSnapshot, applyApplicationBackup, downloadBackup, mergeApplications, parseApplicationBackup } from '../lib/applicationBackup'
import type { CloudRecord } from '../lib/cloudTransport'
import { nutritionStore } from '../lib/nutritionStore'
import { usePelvicStore } from '../lib/pelvicStore'
import { useCircuitStore } from '../lib/circuitStore'
import { useRoutineStore } from '../lib/routineStore'
import { confirmDialog } from './ui'
import { hasAutoSaveChoice, readAutoSave, shouldAutoSave, writeAutoSave, type AutoSave } from '../lib/autoSave'

type Status = 'local' | 'checking' | 'review' | 'pending' | 'synced' | 'error'
type Review = { remote: CloudRecord; includeModules: boolean }
type Value = { configured: boolean; loading: boolean; session: AuthSession | null; destination: string | null;
  status: Status; error: string; review: boolean; syncNow: (includeModules?: boolean) => Promise<void>;
  resolve: (includeModules?: boolean) => Promise<void>; deleteRemote: () => Promise<void>; downloadRemote: () => void; logout: () => void; auto: AutoSave; setAuto: (value: AutoSave) => void }
const AuthContext = createContext<Value>({ configured: false, loading: false, session: null, destination: null,
  status: 'local', error: '', review: false, syncNow: async () => {}, resolve: async () => {}, deleteRemote: async () => {}, downloadRemote: () => {}, logout: () => {}, auto: { on: false, modules: false }, setAuto: () => {} })
export const useAuth = () => useContext(AuthContext)

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(isAuthConfigured)
  const [status, setStatus] = useState<Status>('local')
  const [error, setError] = useState('')
  const [review, setReview] = useState<Review | null>(null)
  const epoch = useRef(0)
  const busy = useRef(false)
  const changes = useRef(0)
  const [auto, setAutoState] = useState<AutoSave>({ on: false, modules: false })
  const failure = (err: unknown) => { setError(err instanceof Error ? err.message : 'Falha de sincronização.'); setStatus('error') }
  const markOwner = (s: AuthSession) => localStorage.setItem('winfit-data-owner', s.user!.id)
  const confirmOwner = async (s: AuthSession) => {
    const owner = localStorage.getItem('winfit-data-owner')
    return !owner || owner === s.user!.id || confirmDialog({ title: 'Transferir os dados locais para esta conta?', message: 'Estes dados pertencem a outra conta. Exporte uma cópia antes se não tiver certeza.', confirmLabel: 'Transferir' })
  }

  useEffect(() => {
    const run = ++epoch.current
    restoreSession().then(async (next) => {
      if (run !== epoch.current) return
      setSession(next)
      if (!next) return
      setStatus('checking')
      try {
        const remote = await loadCloudRecord(next)
        if (run !== epoch.current) return
        if (!remote) { setStatus('pending'); return }
        const parsed = parseApplicationBackup(remote.data)
        const local = applicationSnapshot()
        const hasLocal = local.profile || local.sessions.length || local.activeSession || local.modules?.nutrition?.meals.length ||
          local.modules?.nutrition?.goals.length || local.modules?.nutrition?.deleted.length || local.modules?.pelvic?.history.length ||
          local.modules?.pelvic?.active || local.modules?.circuit?.history.length || local.modules?.circuit?.active || localStorage.getItem('winfit-routine-v1')
        const owner = localStorage.getItem('winfit-data-owner')
        if (!hasLocal && (!owner || owner === next.user!.id)) {
          applyApplicationBackup(parsed, parsed); markOwner(next); setStatus('synced')
        } else { setReview({ remote, includeModules: false }); setStatus('review') }
      } catch (err) { if (run === epoch.current) failure(err) }
    }).catch((err) => { if (run === epoch.current) failure(err) })
      .finally(() => { if (run === epoch.current) setLoading(false) })
    return () => { epoch.current++ }
  }, [])

  useEffect(() => {
    const changed = () => { changes.current++; setStatus((current) => current === 'synced' ? 'pending' : current) }
    const subscriptions = [useStore.subscribe(changed), nutritionStore.subscribe(changed), usePelvicStore.subscribe(changed), useCircuitStore.subscribe(changed), useRoutineStore.subscribe(changed)]
    return () => subscriptions.forEach((unsubscribe) => unsubscribe())
  }, [])

  const userId = session?.user?.id
  useEffect(() => { setAutoState(readAutoSave(userId)) }, [userId])
  const training = useStore((s) => s.activeSession !== null)
  const inCircuit = useCircuitStore((s) => s.active !== null)
  // Automático: une com a nuvem pelo mesmo caminho da revisão manual, sem apagar registros de nenhum lado.
  useEffect(() => {
    if (!session?.user || !shouldAutoSave({ auto, status, owner: localStorage.getItem('winfit-data-owner'), userId, training: training || inCircuit })) return
    const timer = setTimeout(async () => {
      if (busy.current) return
      const run = epoch.current; busy.current = true; setStatus('checking'); setError('')
      try {
        const record = await loadCloudRecord(session)
        if (run !== epoch.current) return
        // Um treino pode ter começado enquanto a nuvem respondia: deixa para depois dele.
        if (useStore.getState().activeSession || useCircuitStore.getState().active) { setStatus('pending'); return }
        const remote = record ? parseApplicationBackup(record.data) : null
        const local = applicationSnapshot(auto.modules)
        const merged = remote ? mergeApplications(local, remote) : local
        if (remote) applyApplicationBackup(mergeApplications(applicationSnapshot(), remote), remote)
        const seen = changes.current
        if (!remote || JSON.stringify(merged) !== JSON.stringify(remote)) await saveCloudRecord(session, merged as unknown as Record<string, unknown>, record?.updatedAt ?? null)
        if (run === epoch.current) { setReview(null); setStatus(changes.current === seen ? 'synced' : 'pending') }
      } catch (err) { if (run === epoch.current) failure(err) }
      finally { busy.current = false }
    }, 1500)
    return () => clearTimeout(timer)
  }, [auto, status, session, userId, training, inCircuit])
  // Falhou por falta de internet: tenta de novo quando ela voltar ou quando o app reabrir.
  useEffect(() => {
    if (!auto.on) return
    const retry = () => { if (!document.hidden) setStatus((current) => current === 'error' ? 'pending' : current) }
    window.addEventListener('online', retry); document.addEventListener('visibilitychange', retry)
    return () => { window.removeEventListener('online', retry); document.removeEventListener('visibilitychange', retry) }
  }, [auto.on])
  const setAuto = (value: AutoSave) => {
    if (!userId) return
    try { writeAutoSave(userId, value) } catch { setError('Não foi possível guardar esta escolha neste aparelho.'); return }
    setAutoState(value)
    if (!value.on) return
    // Na primeira vez, passa pela conferência de sempre antes de agir sozinho.
    if (localStorage.getItem('winfit-data-owner') !== userId) { if (!review) void syncNow(value.modules) }
    else setStatus((current) => current === 'synced' || current === 'error' ? 'pending' : current)
  }

  const syncNow = async (includeModules = false) => {
    if (!session?.user || busy.current) return
    if (!(await confirmOwner(session))) { setStatus('pending'); return }
    const run = epoch.current; busy.current = true; setStatus('checking'); setError('')
    try {
      const local = applicationSnapshot(includeModules)
      const remote = await loadCloudRecord(session)
      if (run !== epoch.current) return
      if (remote) { parseApplicationBackup(remote.data); setReview({ remote, includeModules }); setStatus('review'); return }
      await saveCloudRecord(session, local as unknown as Record<string, unknown>, null)
      if (run === epoch.current) { markOwner(session); setStatus('synced') }
    } catch (err) { if (run === epoch.current) failure(err) }
    finally { busy.current = false }
  }
  const resolve = async (includeModules = review?.includeModules ?? false) => {
    if (!session?.user || !review || busy.current) return
    if (!(await confirmOwner(session))) return
    const run = epoch.current; busy.current = true; setStatus('checking'); setError('')
    try {
      const remote = parseApplicationBackup(review.remote.data)
      const local = applicationSnapshot(includeModules)
      const merged = mergeApplications(local, remote)
      // Private local modules are uploaded only when explicitly selected.
      applyApplicationBackup(mergeApplications(applicationSnapshot(), remote), remote)
      await saveCloudRecord(session, merged as unknown as Record<string, unknown>, review.remote.updatedAt)
      if (run === epoch.current) { markOwner(session); setReview(null); setStatus('synced') }
    } catch (err) { if (run === epoch.current) failure(err) }
    finally { busy.current = false }
  }
  const deleteRemote = async () => {
    if (!session?.user || busy.current) return
    const run = epoch.current; busy.current = true; setStatus('checking'); setError('')
    try {
      const remote = await loadCloudRecord(session)
      if (run !== epoch.current) return
      if (remote) await deleteCloudRecord(session, remote.updatedAt)
      if (run === epoch.current) { setReview(null); setStatus('pending') }
    } catch (err) { if (run === epoch.current) failure(err) }
    finally { busy.current = false }
  }
  // Logo após entrar, pergunta uma vez. Treino é dado de saúde: nada sobe sem um "sim" explícito.
  const { pathname } = useLocation()
  const onboarded = useStore((s) => s.profile !== null && s.plan !== null)
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (loading || !userId || !onboarded || training || inCircuit || pathname !== '/home') return
    if (!['pending', 'review', 'synced'].includes(status) || asked.current === userId || hasAutoSaveChoice(userId)) return
    asked.current = userId
    const run = epoch.current
    void confirmDialog({
      title: 'Salvar seus treinos nesta conta?',
      message: `${review ? 'Esta conta já tem treinos salvos. Vamos juntá-los aos deste aparelho, sem apagar nenhum. ' : ''}Seu perfil, plano e treinos ficam na nuvem e são atualizados a cada treino terminado. Você pode desligar em Perfil.`,
      confirmLabel: 'Salvar automaticamente', cancelLabel: 'Agora não',
    }).then((ok) => {
      if (run !== epoch.current) return
      setAuto({ on: ok, modules: false })
      if (ok && review && localStorage.getItem('winfit-data-owner') !== userId) void resolve(false)
    })
  }, [loading, userId, onboarded, training, inCircuit, pathname, status, review])
  const logout = () => { epoch.current++; asked.current = null; busy.current = false; signOut(); setSession(null); setReview(null); setStatus('local'); setError('') }
  return <AuthContext.Provider value={{ configured: isAuthConfigured, loading, session, destination: cloudDestination, status, error, review: !!review,
    syncNow, resolve, deleteRemote, downloadRemote: () => { if (review) downloadBackup(review.remote.data, 'winfit-backup-nuvem.json') }, logout, auto, setAuto }}>{children}</AuthContext.Provider>
}
