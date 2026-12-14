import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import './design/tokens.css'
import './styles.css'
import './product-ui.css'
import './training-ui.css'
import './wellness-ui.css'
import './account-ui.css'
import './revamp.css'
import './design/components.css'
import './a11y.css'
import './design/identity.css'
import './design/motion.css'
import './design/screens.css'

// HashRouter: funciona em qualquer hosting estático sem config de rewrite — custo zero de infra.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </HashRouter>
  </React.StrictMode>,
)
