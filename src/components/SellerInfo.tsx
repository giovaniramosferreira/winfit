import { Link } from 'react-router-dom'
import { SELLER, isBillingEnabled } from '../lib/billing'

/** Identificação de quem vende, em toda tela de compra (Decreto 7.962/2013, art. 2º). */
export default function SellerInfo() {
  if (!isBillingEnabled) return null
  return <address className="seller-info">
    <p>{SELLER.name} · {SELLER.document}</p>
    <p>{SELLER.address}</p>
    <p><a href={`mailto:${SELLER.email}`}>{SELLER.email}</a></p>
    <p><Link to="/termos">Termos de uso</Link><Link to="/privacidade">Privacidade</Link></p>
  </address>
}
