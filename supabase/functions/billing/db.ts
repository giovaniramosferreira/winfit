import type { Db, SubscriptionRow } from './core.ts'

/** Acesso ao banco com a chave secreta. Só o servidor lê e grava estas tabelas. */
export function restDb(url: string, publicKey: string, secretKey: string, request: typeof fetch = fetch): Db {
  // As chaves novas (sb_secret_…) vão só em apikey; a antiga service_role é um JWT e também vai em Authorization.
  const headers = { apikey: secretKey, 'Content-Type': 'application/json', ...(secretKey.startsWith('sb_') ? {} : { Authorization: `Bearer ${secretKey}` }) }
  const call = async (path: string, init: RequestInit = {}) => {
    const response = await request(`${url}${path}`, { ...init, headers: { ...headers, ...init.headers } })
    if (!response.ok) throw Error(`Banco ${init.method ?? 'GET'} ${path.split('?')[0]}: HTTP ${response.status}`)
    return response
  }
  const eq = (v: string) => `eq.${encodeURIComponent(v)}`
  return {
    async user(token) {
      const response = await request(`${url}/auth/v1/user`, { headers: { apikey: publicKey, Authorization: `Bearer ${token}` } })
      if (response.status >= 500) throw Error(`Auth: HTTP ${response.status}`)
      if (!response.ok) return null
      const user = await response.json()
      return typeof user?.id === 'string' ? { id: user.id, email: user.email } : null
    },
    byUser: async (id) => await (await call(`/rest/v1/subscriptions?user_id=${eq(id)}&order=created_at.desc`)).json() as SubscriptionRow[],
    byId: async (id) => ((await (await call(`/rest/v1/subscriptions?preapproval_id=${eq(id)}`)).json()) as SubscriptionRow[])[0] ?? null,
    async insert(row) { await call('/rest/v1/subscriptions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }) },
    async patch(id, fields) { await call(`/rest/v1/subscriptions?preapproval_id=${eq(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fields) }) },
    courtesyUntil: async (id) => ((await (await call(`/rest/v1/courtesy_access?select=until&user_id=${eq(id)}`)).json()) as { until: string }[])[0]?.until ?? null,
    async deleteUser(id) { await call(`/auth/v1/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }) },
  }
}
