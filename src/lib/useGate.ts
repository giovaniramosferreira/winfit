import { useCircuitStore } from './circuitStore'
import { useStore } from './store'
import { accessStore, gate, isBillingEnabled, useAccess, workoutsDone } from './billing'

const count = () => workoutsDone(useStore.getState().sessions, useCircuitStore.getState().history)
/** Para usar no toque do botão, fora da renderização. */
export const canStartWorkout = () => gate(isBillingEnabled, count(), accessStore.getState()).allowed
export function useGate() {
  const sessions = useStore((s) => s.sessions)
  const circuits = useCircuitStore((s) => s.history)
  return gate(isBillingEnabled, workoutsDone(sessions, circuits), useAccess())
}
