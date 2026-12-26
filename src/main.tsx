import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { ReactLenis } from 'lenis/react'
import App from './App'
import 'lenis/dist/lenis.css'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReactLenis root options={{ lerp: 0.095, smoothWheel: true, wheelMultiplier: 0.9 }}>
      <App />
    </ReactLenis>
  </StrictMode>,
)
