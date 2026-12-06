import assert from 'node:assert/strict'
import { checkPR, fmtKg, roundLoad, suggestFor, LOAD_STEP_KG } from '../src/lib/progression'
import { dialValue } from '../src/lib/numberDial'
import type { Exercise, PlanExercise, Session, SetLog } from '../src/types'

// --- Entrada: a régua de carga preserva anilhas de 0,5 e 1,25 kg
assert.equal(LOAD_STEP_KG, 0.25)
assert.equal(dialValue(17.5, 0, false, Infinity, LOAD_STEP_KG), 17.5, '17,5 kg sobrevive à entrada')
assert.equal(dialValue(22.5, 0, false, Infinity, LOAD_STEP_KG), 22.5)
assert.equal(dialValue(18.75, 0, false, Infinity, LOAD_STEP_KG), 18.75, 'passo de 1,25 kg')
assert.equal(dialValue(20.5, 0, false, Infinity, LOAD_STEP_KG), 20.5, 'passo de 0,5 kg')
assert.equal(dialValue(17.4, 0, false, Infinity, LOAD_STEP_KG), 17.5, 'valor digitado encaixa na grade de 0,25')
assert.equal(dialValue(17.1, 0, false, Infinity, LOAD_STEP_KG), 17)
assert.equal(dialValue(0.1 + 0.2, 0, false, Infinity, 0.1), 0.3, 'sem ruído de ponto flutuante')
assert.equal(dialValue(30, 0, false, 25, LOAD_STEP_KG), 25, 'teto respeitado')

// --- Registro: roundLoad não arredonda mais para inteiro
assert.equal(roundLoad(17.5), 17.5)
assert.equal(roundLoad(22.5), 22.5)
assert.equal(roundLoad(18.75), 18.75)
assert.equal(roundLoad(18.8), 18.75)
assert.equal(roundLoad(-3), 0)
assert.equal(roundLoad(NaN), 0)

// --- Exibição
assert.equal(fmtKg(20), '20 kg')
assert.equal(fmtKg(17.5), '17,5 kg')
assert.equal(fmtKg(18.75), '18,75 kg', 'não perde a segunda casa (antes virava 18,8)')

// --- Progressão com cargas fracionadas
const plan: PlanExercise = { id: 'p', exerciseId: 'x', slotType: 'iso_biceps', sets: 3, repMin: 8, repMax: 12, restSec: 60, optional: false }
const log = (weight: number, reps: number, n: number): SetLog => ({ id: `l${n}`, exerciseId: 'x', planExerciseId: 'p', setNumber: n, weight, reps, ts: 0, isPR: false })
const topped = (weight: number): Session[] => [{ id: 's', planId: 'p', dayId: 'd', dayLabel: 'A', startedAt: 1, status: 'completed', exercises: [], logs: [1, 2, 3].map((n) => log(weight, 12, n)), currentIndex: 0, timer: null }]
const ex = (inc: number) => ({ id: 'x', loadType: 'external', minIncrementKg: inc } as Exercise)

assert.equal(suggestFor(plan, ex(2.5), topped(17.5)).weight, 20, '17,5 + 2,5')
assert.equal(suggestFor(plan, ex(1.25), topped(17.5)).weight, 18.75, '17,5 + 1,25 não pula para 20')
assert.equal(suggestFor(plan, ex(0.5), topped(22.5)).weight, 23, '22,5 + 0,5')
assert.equal(suggestFor(plan, ex(1), topped(10)).weight, 11, 'incremento de 1 kg não é mais engolido pelo arredondamento de 2,5')
assert.equal(suggestFor(plan, ex(2.5), topped(17.5)).note.includes('17,5 kg'), true)
assert.equal(suggestFor(plan, ex(2.5), [{ ...topped(17.5)[0], logs: [log(17.5, 10, 1)] }]).weight, 17.5, 'mantém a carga fracionada')

// --- Recorde reconhece meio quilo
assert.equal(checkPR('x', 18, topped(17.5)), true)
assert.equal(checkPR('x', 17.5, topped(17.5)), false)

console.log('cargas decimais: entrada, registro, exibição, progressão e recorde OK')
