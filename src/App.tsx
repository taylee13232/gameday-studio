// App routes. The router itself (BrowserRouter) is added in main.tsx so tests
// can render <App /> inside an in-memory router instead.
import { Route, Routes } from 'react-router'
import { CaptionsPage } from './pages/CaptionsPage.tsx'
import { CaptionsProvider } from './state/CaptionsContext.tsx'
import { AppLayout } from './components/layout/AppLayout.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { GameSetupPage } from './pages/GameSetupPage.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { AiProvider } from './state/AiContext.tsx'
import { OrganizeProvider } from './state/OrganizeContext.tsx'
import { PhotosProvider } from './state/PhotosContext.tsx'
import { OrganizePage } from './pages/OrganizePage.tsx'
import { SessionProvider } from './state/SessionContext.tsx'
import { UploadPage } from './pages/UploadPage.tsx'

export default function App() {
  return (
    <SessionProvider>
      <PhotosProvider>
      <AiProvider>
      <OrganizeProvider>
      <CaptionsProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="setup" element={<GameSetupPage />} />
          <Route path="upload" element={<UploadPage />} />
          <Route path="organize" element={<OrganizePage />} />
          <Route path="captions" element={<CaptionsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      </CaptionsProvider>
      </OrganizeProvider>
      </AiProvider>
      </PhotosProvider>
    </SessionProvider>
  )
}
