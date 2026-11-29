/**
 * Build entry for the browser artifact (scripts/build.mjs).
 * Exports the same surface as the original plugin so the bundle id and
 * module-loader contract stay unchanged.
 */
import { EnhancePromptButton } from './client/composer/button.js'
import { apply, inject } from './client/index.js'
import { en, zh } from './client/locale.js'

export { apply, inject, en, zh, EnhancePromptButton }
