// App routes. The router itself (BrowserRouter) is added in main.tsx so tests
// can render <App /> inside an in-memory router instead.
import { Route, Routes } from 'react-router'
import { AppLayout } from './components/layout/AppLayout.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { GameSetupPage } from './pages/GameSetupPage.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { SessionProvider } from './state/SessionContext.tsx'

export default function App() {
  return (
    <SessionProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="setup" element={<GameSetupPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </SessionProvider>
  )
}
