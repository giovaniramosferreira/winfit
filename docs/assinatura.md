# Ativar login e assinatura

Login e assinatura são ligados separadamente. Sem as variáveis abaixo, o app continua funcionando sem conta e sem cobrança.

## Login e salvamento dos treinos

1. Rode `supabase/schema.sql` no SQL Editor. Ele pode ser repetido e inclui a permissão para cada pessoa ler e gravar só o próprio registro.
2. Na hospedagem, defina `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` e gere uma nova build.
3. No Supabase, em Authentication → URL Configuration, use a URL HTTPS do app como Site URL e como Redirect URL, com a barra final.
4. Em Authentication → Email Templates → **Magic Link** e **Confirm sign up**, inclua `Seu código: {{ .Token }}`. O link do e-mail abre no Safari, e não no app instalado do iPhone; o código resolve isso.
5. Antes de abrir para clientes, configure um [SMTP próprio](https://supabase.com/docs/guides/auth/auth-smtp). O padrão só envia para membros da equipe do projeto.

Depois de entrar, o app pergunta uma vez se deve salvar os treinos na conta. Nada é enviado sem o sim.

## Assinatura

1. Rode `supabase/billing-schema.sql`.
2. Publique a função `billing` com os segredos `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` e `APP_URL`. Segredos nunca vão em variáveis `VITE_*`.
3. No Mercado Pago, aponte o webhook para `/functions/v1/billing/webhook`, com os eventos de planos e assinaturas.
4. Defina `VITE_SELLER_NAME`, `VITE_SELLER_DOCUMENT`, `VITE_SELLER_ADDRESS` e `VITE_SELLER_EMAIL`. Eles aparecem publicamente no app.
5. Faça uma compra, um cancelamento e uma devolução com contas de teste do Mercado Pago.
6. Por último, defina `VITE_BILLING_ENABLED=true`.

O bloqueio depois dos treinos grátis acontece no aparelho e pode ser contornado por quem limpar os dados do navegador. O pagamento e a situação da assinatura são conferidos no servidor.
