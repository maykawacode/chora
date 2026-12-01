import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from '@renderer/App'
import { usePrefsStore } from '@renderer/store/prefsStore'
import { history } from '@renderer/store/history'
import { loadPreferences } from '@renderer/lib/preferences'
import { applyUiTheme } from '@renderer/design/theme'
import { setScoreSurfaceProbe } from '@renderer/lib/overlayStack'
import '@renderer/styles/global.css'
import './browser.css'
import { TitleBanner } from './TitleBanner'
import { useScoreLayout } from './scoreLayout'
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
