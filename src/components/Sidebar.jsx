import { NavLink } from 'react-router-dom'
import { Map, Database, BarChart3, PlaneTakeoff, Menu, X, Activity, ChevronLeft, ChevronRight } from 'lucide-react'

const navItems = [
  { to: '/map', label: 'Aerodrome Map', icon: Map },
  { to: '/database', label: 'Database', icon: Database },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/visual', label: 'Visual Analytics', icon: Activity },
]

export default function Sidebar({ isOpen, onToggle, collapsed = false, onToggleCollapsed }) {
  const width = collapsed ? 56 : 256

  return (
    <>
      {/* Mobile hamburger button */}
      <button
        onClick={onToggle}
        className="fixed top-4 left-4 z-50 md:hidden rounded-lg bg-slate-800 p-2 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
        aria-label="Toggle menu"
      >
        {isOpen ? <X size={22} /> : <Menu size={22} />}
      </button>

      {/* Mobile overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={onToggle}
        />
      )}

      {/* Sidebar */}
      <aside
        style={{ width }}
        className={`
          fixed top-0 left-0 z-40 h-full bg-slate-900 border-r border-slate-700/50
          flex flex-col transition-[width,transform] duration-200 ease-in-out
          md:translate-x-0
          ${isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
      >
        {/* Logo / Header */}
        <div className={`flex items-center gap-3 border-b border-slate-700/50 ${collapsed ? 'px-2 py-4 justify-center' : 'px-5 py-5'}`}>
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-sky-600 flex-shrink-0">
            <PlaneTakeoff size={20} className="text-white" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-white tracking-wide truncate">TBS AERODROME</h1>
              <p className="text-[11px] text-slate-400 tracking-wider uppercase">Management System</p>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className={`flex-1 py-4 space-y-1 ${collapsed ? 'px-2' : 'px-3'}`}>
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => onToggle()}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                `flex items-center ${collapsed ? 'justify-center' : 'gap-3'} px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-sky-600/15 text-sky-400 border border-sky-500/20'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`
              }
            >
              <Icon size={18} />
              {!collapsed && <span>{label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Desktop collapse toggle */}
        <button
          onClick={onToggleCollapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden md:flex items-center justify-center py-2 border-t border-slate-700/50 text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-pointer transition-colors"
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          {!collapsed && <span className="text-[11px] ml-2 uppercase tracking-wider">Collapse</span>}
        </button>

        {/* Footer — hidden when collapsed */}
        {!collapsed && (
          <div className="px-5 py-3 border-t border-slate-700/50">
            <p className="text-[11px] text-slate-500 uppercase tracking-wider">Tbilisi Intl Airport</p>
            <p className="text-[11px] text-slate-600 mt-0.5">ICAO: UGTB / IATA: TBS</p>
          </div>
        )}
      </aside>
    </>
  )
}
