import { useState, useEffect, useRef } from 'react'
import { ShieldCheck } from 'lucide-react'

export const LAYOUT_PASS = 'TBS123'

/**
 * Password modal for locking/unlocking the stand layout.
 * Shared between AerodromeMap and VisualAnalytics.
 *
 * @param {string} mode - 'lock' | 'unlock'
 * @param {function} onSubmit - called when correct password entered
 * @param {function} onCancel - called when user cancels
 */
export default function PasswordModal({ mode, onSubmit, onCancel }) {
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus() }, [])

  const handle = (e) => {
    e.preventDefault()
    if (pw === LAYOUT_PASS) { setError(''); onSubmit() }
    else { setError('Incorrect password'); setPw('') }
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 200, display: 'flex',
      alignItems: 'center', justifyContent: 'center',
      background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
    }}>
      <form onSubmit={handle} style={{
        background: '#0f172a', border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 12, padding: 24, width: 320,
        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <ShieldCheck size={20} color="#38bdf8" />
          <span style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>
            {mode === 'lock' ? 'Lock Layout' : 'Unlock Layout'}
          </span>
        </div>
        <p style={{ fontSize: 12, color: '#64748b', marginBottom: 16 }}>
          {mode === 'lock'
            ? 'Save stand positions and lock controls.'
            : 'Enter password to unlock editing.'}
        </p>
        <input ref={ref} type="password" value={pw}
          onChange={e => { setPw(e.target.value); setError('') }}
          placeholder="Password"
          style={{
            width: '100%', padding: '8px 12px', borderRadius: 8,
            background: '#1e293b', border: '1px solid rgba(255,255,255,0.1)',
            color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box',
          }} />
        {error && <p style={{ fontSize: 12, color: '#ef4444', marginTop: 8 }}>{error}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onCancel} style={{
            flex: 1, padding: '8px 12px', borderRadius: 8, background: '#1e293b',
            color: '#64748b', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 500,
          }}>Cancel</button>
          <button type="submit" style={{
            flex: 1, padding: '8px 12px', borderRadius: 8, background: '#0284c7',
            color: '#fff', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 500,
          }}>{mode === 'lock' ? 'Save & Lock' : 'Unlock'}</button>
        </div>
      </form>
    </div>
  )
}
