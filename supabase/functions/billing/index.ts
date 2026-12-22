import { createHandler } from './core.ts'
import { restDb } from './db.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void }

function need(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw Error(`Falta configurar ${name}`)
  return value
}
/** Chaves novas chegam num JSON; projetos antigos ainda usam a variável simples. */
function key(json: string, legacy: string): string {
  try { const value = JSON.parse(Deno.env.get(json) ?? '{}').default; if (value) return value } catch { /* usa a antiga */ }
  return need(legacy)
}

Deno.serve(createHandler({
  db: restDb(need('SUPABASE_URL'), key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')),
  accessToken: need('MP_ACCESS_TOKEN'),
  webhookSecret: need('MP_WEBHOOK_SECRET'),
  appUrl: need('APP_URL').replace(/\/$/, ''),
}))
