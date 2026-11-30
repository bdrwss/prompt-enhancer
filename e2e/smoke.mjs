#!/usr/bin/env node
/**
 * PromptCraft browser smoke test.
 *
 * Drives a real DeepSeek Harness Web UI in a throwaway Chromium profile:
 * composer button visibility, hover tooltip, right-click "Configure prompt",
 * the settings deep link, and the summary-card/pencil editor toggle. It never
 * sends a message and never writes settings — the draft it types is cleared
 * again before the browser closes.
 *
 * Usage:
 *   node e2e/smoke.mjs "http://127.0.0.1:64752/?token=..."
 *   E2E_DSH_URL="..." node e2e/smoke.mjs
 *
 * Options:
 *   --headed            show the browser window instead of running headless
 *   --url <url>         the authenticated URL (same as the positional argument)
 *   --keep-screenshot   keep the pass screenshot under e2e/artifacts/
 *
 * Environment:
 *   E2E_DSH_URL         authenticated URL printed by `dsh web`
 *   E2E_BROWSER         Chromium/Edge executable path
 *   E2E_ALLOW_DIRTY=1   clear a pre-existing composer draft instead of failing
 */

import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  evaluate, hover, launchBrowser, navigate, openContextMenu, openPage, pressKey, screenshot, typeInto, waitFor,
} from './lib/cdp.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ARTIFACTS = join(HERE, 'artifacts')
const DRAFT = 'Summarize the failing login flow and name the likely root cause'

const MENU_ITEM = /配置提示词|Configure prompt/
const BUTTON_LABEL = /增强提示词|Enhance prompt/
const TOOLTIP_LABEL = /增强提示词|Enhance prompt/
const SPARKLE = 'button.dsh-pe-button'
const COMPOSER = '[data-composer-input]'

function parseArguments(argv) {
  const options = { headed: false, keepScreenshot: false, url: process.env.E2E_DSH_URL }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--headed') options.headed = true
    else if (argument === '--keep-screenshot') options.keepScreenshot = true
    else if (argument === '--url') { index += 1; options.url = argv[index] }
    else if (argument.startsWith('-')) throw new Error(`Unknown option ${argument}`)
    else options.url = argument
  }
  return options
}

const passed = []
function check(label) {
  passed.push(label)
  console.log(`  ✓ ${label}`)
}

/**
 * Let the harness finish mounting before touching the composer.
 *
 * A fresh profile shows the preview notice roughly a second after the composer
 * exists, and while it is open the page is inert. Dismiss every Continue
 * button as it appears, then require a short quiet window in which the
 * composer can actually take focus.
 */
async function settleUi(cdp) {
  const started = Date.now()
  let quietSince = Date.now()
  let dismissed = false
  let escapes = 0
  while (Date.now() - started < 20_000) {
    const action = await evaluate(cdp, () => {
      const dialogs = [...document.querySelectorAll('[role="dialog"]')]
      for (const dialog of dialogs) {
        const button = [...dialog.querySelectorAll('button')]
          .find(candidate => /^(继续|Continue)$/.test(candidate.textContent.trim()))
        if (button !== undefined) {
          button.click()
          return 'dismissed'
        }
      }
      // A fresh profile with no model credentials opens the account sign-in
      // dialog, which blocks the composer. Dismissing it completes the step;
      // the sidebar's own dialog ("导航"/"Navigation") is harmless, skip it.
      const blocking = dialogs.find(dialog => !/^(导航|Navigation)$/.test(dialog.getAttribute('aria-label') ?? ''))
      if (blocking !== undefined) {
        const close = [...blocking.querySelectorAll('button')].find(candidate => {
          const label = (candidate.getAttribute('aria-label') ?? candidate.textContent).trim()
          return /^(关闭|Close|取消|Cancel|稍后|以后再说|Not now)$/.test(label)
        })
        if (close !== undefined) {
          close.click()
          return 'dismissed'
        }
        return 'escape'
      }
      const composer = document.querySelector('[data-composer-input]')
      if (composer === null) return 'waiting'
      composer.focus()
      return document.activeElement === composer || composer.contains(document.activeElement) ? 'ready' : 'blocked'
    })
    if (action === 'dismissed') {
      dismissed = true
      quietSince = Date.now()
    } else if (action === 'escape') {
      if (escapes >= 3) break
      escapes += 1
      await pressKey(cdp, 'Escape')
      quietSince = Date.now()
    } else if (action === 'ready') {
      // Late overlays (preview notice, account sign-in) mount seconds after the
      // composer; require a quiet window long enough to see them.
      if (Date.now() - quietSince > 4_000) break
    } else {
      quietSince = Date.now()
    }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  if (dismissed) check('dismissed startup dialogs')
}

async function composerText(cdp) {
  return evaluate(cdp, sel => document.querySelector(sel)?.textContent ?? '', COMPOSER)
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  if (options.url === undefined || options.url === '') {
    console.error('Usage: node e2e/smoke.mjs "<authenticated DSH web URL printed by `dsh web`>"')
    console.error('       or set E2E_DSH_URL')
    process.exitCode = 64
    return
  }

  console.log(`PromptCraft E2E smoke test\n  target: ${options.url.replace(/token=[^&]+/, 'token=***')}`)
  const browser = await launchBrowser({ headless: !options.headed })
  let cdp
  try {
    cdp = await openPage(browser)
    await navigate(cdp, options.url)

    const unauthorized = await evaluate(cdp, () => document.body.innerText.includes('authentication required'))
    if (unauthorized) {
      throw new Error('The URL is not authenticated. Use the full URL printed by `dsh web` (it carries ?token=...).')
    }

    await waitFor(cdp, sel => document.querySelector(sel) !== null, { label: 'composer', args: [COMPOSER], timeoutMs: 30_000 })
    check('harness UI loaded')
    await settleUi(cdp)

    if ((await composerText(cdp)) !== '') {
      if (process.env.E2E_ALLOW_DIRTY === '1') {
        await pressKey(cdp, 'ControlA')
        await pressKey(cdp, 'Backspace')
        await waitFor(cdp, sel => (document.querySelector(sel)?.textContent ?? '') === '', { label: 'composer to empty', args: [COMPOSER] })
      } else {
        throw new Error('The composer already has a draft. Run against an isolated profile, or set E2E_ALLOW_DIRTY=1 to clear it.')
      }
    }

    assert.equal(
      await evaluate(cdp, sel => document.querySelector(sel) === null, SPARKLE),
      true,
      'the enhancement button must be hidden while the draft is empty',
    )
    check('enhancement button hidden for an empty draft')

    await typeInto(cdp, COMPOSER, DRAFT).catch(async error => {
      // A dialog can still win the race on a slow runner: settle again and retry once.
      await settleUi(cdp)
      await typeInto(cdp, COMPOSER, DRAFT).catch(() => { throw error })
    })
    await waitFor(cdp, sel => document.querySelector(sel) !== null, { label: 'enhancement button', args: [SPARKLE] })
    const ariaLabel = await evaluate(cdp, sel => document.querySelector(sel)?.getAttribute('aria-label') ?? '', SPARKLE)
    assert.match(ariaLabel, BUTTON_LABEL, 'the button must carry a localized accessible name')
    check(`enhancement button appears (aria-label: ${ariaLabel})`)

    await hover(cdp, SPARKLE)
    const tooltip = await waitFor(cdp, () => {
      const node = document.querySelector('.dsh-pe-tooltip[role="tooltip"]')
      if (node === null) return false
      return node.textContent.trim() || false
    }, { label: 'delayed tooltip', timeoutMs: 3_000 })
    assert.match(tooltip, TOOLTIP_LABEL)
    check(`tooltip after hover: ${tooltip}`)

    await openContextMenu(cdp, SPARKLE)
    const menuItemText = await waitFor(cdp, () => {
      const items = [...document.querySelectorAll('[role="menuitem"]')]
      const match = items.find(item => /配置提示词|Configure prompt/.test(item.textContent))
      return match?.textContent.trim() ?? false
    }, { label: 'context menu item' })
    assert.match(menuItemText, MENU_ITEM)
    check(`context menu offers "${menuItemText}"`)

    await evaluate(cdp, () => {
      const item = [...document.querySelectorAll('[role="menuitem"]')]
        .find(node => /配置提示词|Configure prompt/.test(node.textContent))
      item.click()
    })
    await waitFor(cdp, () => document.querySelector('.dsh-pe-settings-page') !== null, { label: 'PromptCraft settings page' })
    // The page may render inside the settings panel; a narrow viewport can also
    // expose the sidebar as its own dialog, so anchor on the page, not the first dialog.
    const navLabel = await evaluate(cdp, () => {
      const page = document.querySelector('.dsh-pe-settings-page')
      const dialog = page?.closest('[role="dialog"]')
      return [...(dialog?.querySelectorAll('button, a') ?? [])]
        .map(node => node.textContent.trim())
        .find(text => /^PromptCraft$/i.test(text)) ?? ''
    })
    assert.match(navLabel, /PromptCraft/i)
    check('deep link opened Settings on the PromptCraft section')

    assert.equal(
      await evaluate(cdp, () => document.querySelector('#dsh-pe-profile-select') !== null),
      true,
      'the profile selector must render',
    )
    assert.equal(
      await evaluate(cdp, () => document.querySelector('.dsh-pe-summary') !== null),
      true,
      'the current profile must collapse into a summary card',
    )
    assert.equal(
      await evaluate(cdp, () => document.querySelector('#dsh-pe-edit-profile')?.getAttribute('aria-expanded')),
      'false',
      'the editor must start collapsed',
    )
    check('summary card, selector and collapsed editor render')

    await evaluate(cdp, () => document.querySelector('#dsh-pe-edit-profile').click())
    await waitFor(cdp, () => document.querySelector('.dsh-pe-editor') !== null, { label: 'editor to expand' })
    assert.equal(
      await evaluate(cdp, () => document.querySelector('#dsh-pe-edit-profile')?.getAttribute('aria-expanded')),
      'true',
    )
    await evaluate(cdp, () => document.querySelector('#dsh-pe-edit-profile').click())
    await waitFor(cdp, () => document.querySelector('.dsh-pe-editor') === null, { label: 'editor to collapse' })
    check('pencil icon expands and collapses the editor')

    await pressKey(cdp, 'Escape')
    await waitFor(cdp, () => document.querySelector('.dsh-pe-settings-page') === null, { label: 'settings panel to close' })
    check('Escape closes the settings dialog')

    await evaluate(cdp, sel => document.querySelector(sel)?.focus(), COMPOSER)
    await pressKey(cdp, 'ControlA')
    await pressKey(cdp, 'Backspace')
    await waitFor(cdp, sel => document.querySelector(sel) === null, { label: 'enhancement button to disappear', args: [SPARKLE] })
    assert.equal(await composerText(cdp), '')
    check('draft cleared and enhancement button hidden again')

    if (options.keepScreenshot) {
      await mkdir(ARTIFACTS, { recursive: true })
      const screenshotPath = join(ARTIFACTS, `smoke-${Date.now()}.png`)
      await screenshot(cdp, screenshotPath)
      console.log(`  screenshot: ${screenshotPath}`)
    }

    console.log(`\nPASS — ${String(passed.length)} checks`)
  } catch (error) {
    console.error(`\nFAIL — ${error.message}`)
    if (cdp !== undefined) {
      try {
        const diagnostics = await evaluate(cdp, () => {
          const composer = document.querySelector('[data-composer-input]')
          return {
            url: location.href,
            hasFocus: document.hasFocus(),
            dialogs: [...document.querySelectorAll('[role="dialog"]')].map(dialog => ({
              aria: dialog.getAttribute('aria-label'),
              buttons: [...dialog.querySelectorAll('button')].map(button => button.textContent.trim()).filter(Boolean),
            })),
            composer: composer !== null,
            composerPhase: composer?.getAttribute('data-phase') ?? null,
            composerEditable: composer?.getAttribute('contenteditable') ?? null,
            composerDisabled: composer?.getAttribute('aria-disabled') ?? null,
            enhancementButton: document.querySelector('button.dsh-pe-button') !== null,
            bodyStart: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300),
          }
        })
        console.error(`diagnostics: ${JSON.stringify(diagnostics)}`)
      } catch {}
      try {
        await mkdir(ARTIFACTS, { recursive: true })
        const failurePath = join(ARTIFACTS, `failure-${Date.now()}.png`)
        await screenshot(cdp, failurePath)
        console.error(`  screenshot: ${failurePath}`)
      } catch {}
    }
    process.exitCode = 1
  } finally {
    try { cdp?.close() } catch {}
    await browser.close()
  }
}

await main()