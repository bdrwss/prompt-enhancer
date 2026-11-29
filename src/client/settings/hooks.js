import React from 'react'

const { useCallback, useSyncExternalStore } = React

const h = React.createElement

/** Subscribe to a config form snapshot (same shape for the row and the page). */
export function useConfig(form) {
  const subscribe = useCallback(listener => form.subscribe(listener), [form])
  const snapshot = useCallback(() => form.getSnapshot(), [form])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
