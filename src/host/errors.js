import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'

/** Provider-side error codes that mean the Session route is unusable. */
export const UNAVAILABLE_CODES = new Set(['NO_ADAPTER', 'MISSING_CREDENTIAL', 'AUTH', 'MODEL_NOT_FOUND'])

/** Build a namespaced business error without leaking provider details. */
export function failure(code, message) {
  return new RemoteError(`promptEnhancer/${code}`, message, {})
}
