import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './clean.css'
import App from './App.jsx'
import { installFx } from './fx'
import { setupInstall } from './install'
import { setupUpdates, UpdateBar } from './update'
import { Guard, setupGuard } from './guard'

setupGuard()
installFx()
setupInstall()
setupUpdates()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Guard><App /></Guard>
    <UpdateBar />
  </StrictMode>,
)
