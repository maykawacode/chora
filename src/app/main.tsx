import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { usePrefsStore } from '@/store/prefsStore'
import { history } from '@/store/history'
import { loadPreferences } from '@/lib/preferences'
import { applyUiTheme } from '@/design/theme'
import { setScoreSurfaceProbe } from '@/ui/overlayStack'
import '@/design/global.css'
import './browser.css'
import { TitleBanner } from './TitleBanner'
import { useScoreLayout } from '@/score/scoreLayout'
import { activeSurface } from './interaction'
import { installShortcuts } from './shortcuts'
import { installLeaveWarning } from './leaveWarning'

applyUiTheme()
usePrefsStore.getState().setPrefs(loadPreferences())
history.start()
installShortcuts()
installLeaveWarning()
// A collapsed Score keeps its tabs mounted; their keyboard handlers stand down.
setScoreSurfaceProbe(() => activeSurface() === 'score' && !useScoreLayout.getState().collapsed)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TitleBanner />
    <App />
  </React.StrictMode>
)
