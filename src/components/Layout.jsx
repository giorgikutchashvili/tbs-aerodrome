import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'

const LS_COLLAPSED = 'tbs.sbCollapsed'

function readCollapsed() {
  try { return localStorage.getItem(LS_COLLAPSED) === '1' } catch { return false }
}

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false) // mobile overlay
  const [collapsed, setCollapsed] = useState(readCollapsed) // desktop collapsed

  // Keep a CSS variable in sync with the effective sidebar width.
  // Pages (AerodromeMap, VisualAnalytics) read `var(--tbs-sb)` for their `left` offset.
  useEffect(() => {
    const apply = () => {
      const isDesktop = window.matchMedia('(min-width: 768px)').matches
      const w = !isDesktop ? 0 : (collapsed ? 56 : 256)
      document.documentElement.style.setProperty('--tbs-sb', w + 'px')
    }
    apply()
    const mq = window.matchMedia('(min-width: 768px)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [collapsed])

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev
      try { localStorage.setItem(LS_COLLAPSED, next ? '1' : '0') } catch {}
      return next
    })
  }

  return (
    <div className="min-h-screen bg-slate-950">
      <Sidebar
        isOpen={sidebarOpen}
        onToggle={() => setSidebarOpen(prev => !prev)}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
      />

      {/* Main content area — margin follows sidebar width via CSS var */}
      <main style={{ marginLeft: 'var(--tbs-sb, 0px)' }} className="min-h-screen">
        <div className="p-6 pt-16 md:pt-6">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
