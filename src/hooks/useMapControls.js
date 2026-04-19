import { useState, useEffect, useRef, useCallback } from 'react'
import { onSettingsSnapshot, updateSettings } from '../firebase/firestore'

const DEFAULT_CARD_W = 42

/**
 * Shared map-control state (persistent, synced via Firestore settings/map).
 * Manages: opacity, card size, lock state, edit mode, password modal.
 * NOTE: zoom & pan are NOT here — they are per-session (see useMapZoom).
 */
export default function useMapControls() {
  const [mapOpacity, setMapOpacity] = useState(1)
  const [cardW, setCardW] = useState(DEFAULT_CARD_W)
  const [locked, setLocked] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [showPwModal, setShowPwModal] = useState(null) // 'lock' | 'unlock' | null

  // ── Firestore real-time sync (reads) ──
  useEffect(() => {
    const unsub = onSettingsSnapshot(s => {
      if (!s) return
      if (s.opacity != null) setMapOpacity(s.opacity)
      if (s.cardSize != null) setCardW(s.cardSize)
      if (s.locked != null) setLocked(s.locked)
    })
    return unsub
  }, [])

  // ── Debounced write ──
  const settingsTimer = useRef(null)
  const syncSettings = useCallback((key, val) => {
    clearTimeout(settingsTimer.current)
    settingsTimer.current = setTimeout(() => {
      updateSettings({ [key]: val }).catch(() => {})
    }, 300)
  }, [])

  const handleOpacityChange = useCallback((v) => {
    setMapOpacity(v)
    syncSettings('opacity', v)
  }, [syncSettings])

  const handleCardSizeChange = useCallback((v) => {
    setCardW(v)
    syncSettings('cardSize', v)
  }, [syncSettings])

  // ── Edit/lock flow ──
  const handleEditToggle = useCallback(() => {
    if (locked) setShowPwModal('unlock')
    else setEditMode(true)
  }, [locked])

  const handleLockRequest = useCallback(() => setShowPwModal('lock'), [])

  const handlePwSubmit = useCallback(async (onLockSave) => {
    if (showPwModal === 'lock') {
      if (onLockSave) {
        try { await onLockSave() } catch {}
      }
      updateSettings({ locked: true }).catch(() => {})
      setLocked(true)
      setEditMode(false)
    } else {
      updateSettings({ locked: false }).catch(() => {})
      setLocked(false)
      setEditMode(true)
    }
    setShowPwModal(null)
  }, [showPwModal])

  return {
    mapOpacity, cardW, locked, editMode, showPwModal,
    setMapOpacity, setCardW, setLocked, setEditMode, setShowPwModal,
    handleOpacityChange, handleCardSizeChange,
    handleEditToggle, handleLockRequest, handlePwSubmit,
  }
}
