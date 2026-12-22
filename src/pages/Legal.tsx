import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import PageTop from '../components/PageTop'
import SellerInfo from '../components/SellerInfo'
import { OFFER, SELLER, TERMS_VERSION, isBillingEnabled, money } from '../lib/billing'

const S = ({ title, children }: { title: string; children: ReactNode }) => <section><h2>{title}</h2>{children}</section>

function Terms() {
  return <>
    <S title="O que é o WinFit"><p>Um aplicativo web que monta planos de treino a partir das suas respostas, registra séries e sugere cargas. Os planos são gerados por regras automáticas. Nenhum profissional avalia você individualmente.</p></S>
    <S title="Sua saúde"><p>O WinFit não faz diagnóstico nem substitui médico, nutricionista ou profissional de educação física. Consulte um profissional antes de começar se tiver doença cardíaca, lesão, dor persistente, estiver grávida ou no pós-parto. Pare o exercício se sentir dor, tontura ou falta de ar.</p></S>
    <S title="Quem pode assinar"><p>Pessoas com 18 anos ou mais. Você precisa de uma conta com e-mail válido e deve manter o acesso a ele protegido.</p></S>
    <S title="Período grátis"><p>Os primeiros {OFFER.freeWorkouts} treinos são grátis e não pedem cartão. Depois deles, começar um treino novo exige assinatura. Ver o histórico, exportar e apagar seus dados continua grátis.</p></S>
    <S title="Preço e renovação"><p>A assinatura custa {money(OFFER.priceCents)} por mês e renova sozinha até você cancelar. A cobrança é feita pelo Mercado Pago, que recebe os dados do seu pagamento; o WinFit não vê nem guarda o número do cartão. Se uma cobrança for recusada, o acesso continua por mais 5 dias enquanto o Mercado Pago tenta de novo.</p><p>Se o preço mudar, avisaremos por e-mail com pelo menos 30 dias de antecedência. Você pode cancelar antes de o novo valor valer.</p></S>
    <S title="Desistência em 7 dias"><p>Em até {OFFER.withdrawalDays} dias da primeira cobrança, você pode desistir em Perfil → Assinatura e receber todo o valor de volta pelo mesmo meio de pagamento. O acesso termina na hora.</p></S>
    <S title="Cancelamento"><p>Cancele quando quiser em Perfil → Assinatura. Não há multa. Você continua com acesso até o fim do período já pago.</p></S>
    <S title="Seus dados e o funcionamento"><p>Os treinos ficam no seu aparelho. Limpar os dados do navegador ou trocar de aparelho sem um backup exportado ou salvo na sua conta pode apagá-los. Se o serviço ficar fora do ar por falha nossa, vale o que diz o Código de Defesa do Consumidor.</p></S>
    <S title="Uso do conteúdo"><p>A assinatura é pessoal. Os textos, ilustrações e animações não podem ser revendidos ou redistribuídos, salvo os itens com licença aberta indicados em Perfil → Sobre o WinFit.</p></S>
    <S title="Contato e lei"><p>Dúvidas e reclamações: <a href={`mailto:${SELLER.email}`}>{SELLER.email}</a>. Vale a lei brasileira, e você pode acionar a Justiça na cidade onde mora.</p></S>
  </>
}
function Privacy() {
  return <>
    <S title="Quem cuida dos seus dados"><p>{SELLER.name} ({SELLER.document}) é responsável pelo tratamento dos dados. Fale com a gente em <a href={`mailto:${SELLER.email}`}>{SELLER.email}</a>.</p></S>
    <S title="O que fica só no seu aparelho"><p>Respostas do perfil, limitações físicas, peso, treinos, cargas, refeições, rotina e pausas de saúde pélvica são guardados no navegador. Usar o app sem conta não envia esses registros para nós.</p></S>
    <S title="O que vai para a nossa nuvem"><ul>
      <li><b>Conta:</b> e-mail e, se você entrar com Google, seu nome. Servem para identificar você.</li>
      <li><b>Backup, só se você enviar ou ligar o salvamento automático:</b> perfil, plano e treinos. Alimentação, circuito, rotina e saúde pélvica só entram se você marcar essa opção. Parte disso é dado de saúde; você autoriza ao enviar ou ligar essa opção, e pode desligar e apagar quando quiser.</li>
      <li><b>Assinatura:</b> situação, valor, datas, identificadores do pagamento e a versão dos Termos que você aceitou. Servem para liberar o acesso e cumprir a lei.</li>
    </ul></S>
    <S title="Com quem compartilhamos"><ul>
      <li><b>Supabase:</b> guarda contas, backups e assinaturas.</li>
      <li><b>Mercado Pago:</b> processa o pagamento e recebe o e-mail que você informar. Os dados do cartão vão direto para ele.</li>
      <li><b>Hospedagem do site:</b> recebe dados técnicos de acesso, como o endereço IP.</li>
      <li><b>Google:</b> só se você escolher entrar com ele.</li>
      <li><b>Relay do Apple Watch:</b> desligado por padrão. Se você ativar, recebe exercício, carga, séries e descanso do treino em andamento.</li>
      <li><b>Open Food Facts:</b> só quando você busca um alimento nele.</li>
    </ul><p>Alguns desses serviços ficam fora do Brasil. Não vendemos seus dados nem usamos seus registros para anúncios.</p></S>
    <S title="Por quanto tempo"><p>Conta e backup ficam até você excluí-los. Excluir a conta também apaga o registro da assinatura no nosso banco. O Mercado Pago mantém os dados do pagamento pelo prazo que a lei exige, e guardamos documentos fiscais pelo mesmo motivo.</p></S>
    <S title="Seus direitos"><p>Você pode ver, corrigir, exportar e apagar seus dados e retirar autorizações. Em Perfil estão a exportação, a exclusão do backup e a exclusão da conta. Para o resto, escreva para nós. Você também pode reclamar à ANPD.</p></S>
    <S title="Menores de idade"><p>A assinatura é só para maiores de 18 anos. Entre 13 e 17 anos, use o app grátis com autorização de um responsável.</p></S>
  </>
}
export default function Legal({ doc }: { doc: 'terms' | 'privacy' }) {
  if (!isBillingEnabled) return <Navigate to="/" replace />
  return <main className="page legal-page fade-in">
    <PageTop title={doc === 'terms' ? 'Termos de uso' : 'Privacidade'} back="/" />
    <p className="small muted">Versão de {new Date(`${TERMS_VERSION}T12:00:00`).toLocaleDateString('pt-BR')}</p>
    {doc === 'terms' ? <Terms /> : <Privacy />}
    <SellerInfo />
  </main>
}
