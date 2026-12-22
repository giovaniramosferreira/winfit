// Salvamento automático na conta: escolha por conta, guardada neste aparelho. Desligado até a pessoa ligar.
export interface AutoSave { on: boolean; modules: boolean }
const KEY = 'winfit-cloud-auto-v1'
type Port = Pick<Storage, 'getItem' | 'setItem'>
export function readAutoSave(userId: string | undefined, storage: Port = localStorage): AutoSave {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? 'null')
    if (userId && v?.userId === userId) return { on: v.on === true, modules: v.modules === true }
  } catch { /* sem escolha salva */ }
  return { on: false, modules: false }
}
/** A pessoa já respondeu, neste aparelho, se quer salvar sozinho nesta conta? */
export function hasAutoSaveChoice(userId: string, storage: Port = localStorage): boolean {
  try { return JSON.parse(storage.getItem(KEY) ?? 'null')?.userId === userId } catch { return false }
}
export function writeAutoSave(userId: string, value: AutoSave, storage: Port = localStorage) { storage.setItem(KEY, JSON.stringify({ userId, ...value })) }

/** Só age sozinho com dados que já são desta conta e nunca no meio de um treino. */
export function shouldAutoSave(input: { auto: AutoSave; status: string; owner: string | null; userId?: string; training: boolean }): boolean {
  return input.auto.on && !!input.userId && input.owner === input.userId && !input.training && (input.status === 'pending' || input.status === 'review')
}
