import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { ReactLenis } from 'lenis/react'
import App from './App'
import 'lenis/dist/lenis.css'
import './styles.css'

// Restore the saved palette before React renders, including standalone Auth routes.
try {
  const savedTheme = window.localStorage.getItem('ghardecia_theme')
  const theme = savedTheme === 'green' ? 'green' : 'warm'
  document.documentElement.dataset.ghardeciaTheme = theme
  document.documentElement.style.colorScheme = theme === 'green' ? 'dark' : 'light'
} catch {
  document.documentElement.dataset.ghardeciaTheme = 'warm'
  document.documentElement.style.colorScheme = 'light'
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReactLenis root options={{ lerp: 0.095, smoothWheel: true, wheelMultiplier: 0.9 }}>
      <App />
    </ReactLenis>
  </StrictMode>,
)
