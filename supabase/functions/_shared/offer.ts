/** Oferta única, usada pelo app e pelo servidor. Mudar o preço aqui vale para novas assinaturas. */
export const OFFER = {
  priceCents: 4900,
  currency: 'BRL',
  reason: 'WinFit: assinatura mensal',
  /** Treinos completos antes de pedir assinatura. */
  freeWorkouts: 3,
  /** Direito de arrependimento (CDC, art. 49). */
  withdrawalDays: 7,
} as const

/** Atualize quando os Termos ou a Política mudarem: o aceite guarda esta versão. */
export const TERMS_VERSION = '2026-12-21'

export type AccessState = 'none' | 'pending' | 'active' | 'late' | 'canceled'
export interface Access {
  access: boolean
  accessUntil: string | null
  state: AccessState
  nextChargeAt: string | null
  /** Até quando dá para desistir com devolução integral; null quando não se aplica. */
  withdrawUntil: string | null
  priceCents: number
  courtesy: boolean
}
