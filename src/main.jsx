import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { applyTheme, cachedDark } from './theme/palette.js'
import 'katex/dist/katex.min.css'
import './styles/app.css'
import './styles/workflow.css'
import './styles/horo-theme.css'

applyTheme(cachedDark())

createRoot(document.getElementById('root')).render(<App />)
