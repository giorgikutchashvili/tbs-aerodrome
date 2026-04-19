import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import AerodromeMap from './pages/AerodromeMap'
import Database from './pages/Database'
import Analytics from './pages/Analytics'
import VisualAnalytics from './pages/VisualAnalytics'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to="/map" replace />} />
        <Route path="/map" element={<AerodromeMap />} />
        <Route path="/database" element={<Database />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/visual" element={<VisualAnalytics />} />
      </Route>
    </Routes>
  )
}
