import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { NotificationApp } from './NotificationApp'
import '../styles/theme.css'
import './notification.css'

const container = document.getElementById('notification-root')
if (!container) throw new Error('Missing #notification-root element')

createRoot(container).render(
  <StrictMode>
    <NotificationApp />
  </StrictMode>
)
