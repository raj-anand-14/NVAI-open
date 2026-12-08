// Standalone entry for the 3D Studio (studio3d.html): the same page as the app's "3D Studio" tab,
// full screen. Falls back to the demo when the NVAI-open server is not running.
import '../langpacks'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Studio3D } from './Studio3D'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Studio3D />
  </StrictMode>,
)
