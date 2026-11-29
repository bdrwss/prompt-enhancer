import { useCallback, useEffect, useRef, useState } from 'react'

const MODEL_TIMEOUT_MS = 20000

/**
 * Loads the enhancement model catalog once per mount, with request-coalescing,
 * a 20s deadline, abort on unmount, and a manual retry action.
 */
export function useModelCatalog(listModels) {
  const [models, setModels] = useState({ status: 'loading', routes: [] })
  const requestSeq = useRef(0)
  const activeAbort = useRef(null)

  const loadModels = useCallback(async () => {
    const request = ++requestSeq.current
    activeAbort.current?.abort()
    const controller = new AbortController()
    activeAbort.current = controller
    const timer = setTimeout(() => { controller.abort() }, MODEL_TIMEOUT_MS)
    setModels(current => ({ ...current, status: 'loading' }))
    try {
      const result = await listModels({}, controller.signal)
      if (request !== requestSeq.current) return
      if (!result?.ok) throw new Error('Model catalog is unavailable')
      setModels({ status: 'ready', routes: result.value?.routes ?? [] })
    } catch (_error) {
      if (request !== requestSeq.current) return
      setModels({ status: 'error', routes: [] })
    } finally {
      clearTimeout(timer)
      if (activeAbort.current === controller) activeAbort.current = null
    }
  }, [listModels])

  useEffect(() => { void loadModels() }, [loadModels])
  useEffect(() => () => {
    activeAbort.current?.abort()
    activeAbort.current = null
  }, [])

  return { models, loadModels }
}
