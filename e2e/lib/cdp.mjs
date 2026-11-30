/**
 * Dependency-free browser driver for the PromptCraft E2E smoke test.
 *
 * The repo keeps its browser tests free of new dependencies: a Chromium-family
 * browser is launched with a throwaway profile, exposes the DevTools protocol
 * on an ephemeral port, and this module speaks CDP over the WebSocket built
 * into Node 22+. `Runtime.evaluate` drives DOM interactions and `Input.*`
 * inserts real text into the composer, so the page runs exactly as a user's.
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const BROWSER_CANDIDATES = [
  process.env.E2E_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
]

/** Locate a Chromium-family browser (E2E_BROWSER overrides the search). */
export function resolveBrowser(explicit) {
  const candidates = explicit ? [explicit] : BROWSER_CANDIDATES
  const found = candidates.find(candidate => candidate && existsSync(candidate))
  if (found === undefined) {
    throw new Error('No Chromium/Edge browser found; set E2E_BROWSER to its executable path')
  }
  return found
}

/**
 * Launch a headless browser with an ephemeral debugging port and profile.
 * @returns browser handle with the DevTools endpoint and a `close()` that also
 * removes the throwaway profile.
 */
export async function launchBrowser({ executable, headless = true } = {}) {
  const browser = resolveBrowser(executable)
  const userDataDir = await mkdtemp(join(tmpdir(), 'dsh-pe-e2e-'))
  const args = [
    ...(headless ? ['--headless=new'] : []),
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--mute-audio',
    'about:blank',
  ]
  const child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Browser did not expose a DevTools endpoint in time:\n${stderr.slice(-800)}`))
    }, 25_000)
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', chunk => {
      stderr += chunk
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/)
      if (match !== null) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
    child.once('error', error => {
      clearTimeout(timer)
      reject(new Error(`Could not start ${browser}: ${error.message}`))
    })
    child.once('exit', code => {
      clearTimeout(timer)
      reject(new Error(`Browser exited before the DevTools endpoint was ready (code ${String(code)}):\n${stderr.slice(-800)}`))
    })
  })
  return {
    endpoint,
    async close() {
      if (child.exitCode === null && child.signalCode === null) child.kill()
      await rm(userDataDir, { recursive: true, force: true }).catch(() => {})
    },
  }
}

/** Minimal CDP client: request/response ids plus one-shot event waits. */
function connect(webSocketUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(webSocketUrl)
    const pending = new Map()
    const listeners = new Map()
    let nextId = 1
    const client = {
      send(method, params = {}) {
        const id = nextId++
        return new Promise((resolveRequest, rejectRequest) => {
          pending.set(id, { resolve: resolveRequest, reject: rejectRequest, method })
          socket.send(JSON.stringify({ id, method, params }))
        })
      },
      once(method, timeoutMs = 15_000) {
        return new Promise((resolveEvent, rejectEvent) => {
          const set = listeners.get(method) ?? new Set()
          const handler = params => {
            clearTimeout(timer)
            set.delete(handler)
            resolveEvent(params)
          }
          set.add(handler)
          listeners.set(method, set)
          const timer = setTimeout(() => {
            set.delete(handler)
            rejectEvent(new Error(`Timed out waiting for ${method}`))
          }, timeoutMs)
        })
      },
      close() {
        for (const { reject: rejectRequest, method } of pending.values()) {
          rejectRequest(new Error(`CDP connection closed while waiting for ${method}`))
        }
        pending.clear()
        socket.close()
      },
    }
    socket.addEventListener('open', () => resolve(client))
    socket.addEventListener('error', () => reject(new Error(`Cannot connect to ${webSocketUrl}`)))
    socket.addEventListener('close', () => reject(new Error(`CDP socket ${webSocketUrl} closed`)))
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data)
      if (message.id !== undefined) {
        const entry = pending.get(message.id)
        if (entry === undefined) return
        pending.delete(message.id)
        if (message.error !== undefined) entry.reject(new Error(`${entry.method}: ${message.error.message}`))
        else entry.resolve(message.result)
        return
      }
      for (const handler of [...(listeners.get(message.method) ?? [])]) handler(message.params)
    })
  })
}

/** Attach to the browser's first page target. */
export async function openPage(browser) {
  const base = browser.endpoint
    .replace(/^ws:\/\//, 'http://')
    .replace(/\/devtools\/browser\/.*$/, '')
  const targets = await (await fetch(`${base}/json/list`)).json()
  const target = targets.find(entry => entry.type === 'page')
  if (target === undefined) throw new Error('The browser exposes no page target to attach to')
  const cdp = await connect(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  // Headless browsers do not always grant the page real focus, and Lexical only
  // accepts input while the document is focused. Emulate focus like Playwright.
  try { await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }) } catch {}
  try { await cdp.send('Page.bringToFront') } catch {}
  return cdp
}

/** Evaluate a function in the page with JSON-serializable arguments. */
export async function evaluate(cdp, fn, ...args) {
  const expression = `(${fn.toString()})(${args.map(argument => JSON.stringify(argument)).join(', ')})`
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  })
  if (exceptionDetails !== undefined) {
    const detail = exceptionDetails.exception?.description ?? exceptionDetails.text
    throw new Error(`Page evaluation failed: ${detail}`)
  }
  return result.value
}

/** Navigate and wait until the new document finished loading. */
export async function navigate(cdp, url) {
  const loaded = cdp.once('Page.loadEventFired', 30_000)
  await cdp.send('Page.navigate', { url })
  await loaded
  await waitFor(cdp, () => document.readyState === 'complete', { label: 'document.readyState=complete', timeoutMs: 15_000 })
}

/** Poll a predicate in the page until it returns truthy. */
export async function waitFor(cdp, predicate, { timeoutMs = 15_000, intervalMs = 100, label = 'page condition', args = [] } = {}) {
  const started = Date.now()
  for (;;) {
    const value = await evaluate(cdp, predicate, ...args)
    if (value) return value
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out after ${String(timeoutMs)}ms waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }
}

/**
 * Focus an element and insert text the way real input arrives.
 *
 * The composer is a Lexical editor whose input handlers attach after the first
 * paint, so a single insert can be dropped if the harness is still settling.
 * Retry with a synthetic `execCommand('insertText')` (which emits the
 * beforeinput/input pair Lexical listens for) before giving up.
 */
export async function typeInto(cdp, selector, text) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const focused = await evaluate(cdp, sel => {
      const element = document.querySelector(sel)
      if (element === null) return false
      element.focus()
      const selection = window.getSelection()
      const range = document.createRange()
      range.selectNodeContents(element)
      range.collapse(false)
      selection.removeAllRanges()
      selection.addRange(range)
      return document.activeElement === element || element.contains(document.activeElement)
    }, selector)
    if (!focused) throw new Error(`Cannot focus ${selector}`)
    await cdp.send('Input.insertText', { text })
    await new Promise(resolve => setTimeout(resolve, 120))
    if (await evaluate(cdp, sel => (document.querySelector(sel)?.textContent ?? '') !== '', selector)) return
    await evaluate(cdp, (sel, value) => {
      const element = document.querySelector(sel)
      if (element === null) return false
      element.focus()
      const selection = window.getSelection()
      selection.removeAllRanges()
      const range = document.createRange()
      range.selectNodeContents(element)
      range.collapse(false)
      selection.addRange(range)
      return document.execCommand('insertText', false, value)
    }, selector, text)
    await new Promise(resolve => setTimeout(resolve, 200))
    if (await evaluate(cdp, sel => (document.querySelector(sel)?.textContent ?? '') !== '', selector)) return
  }
  throw new Error(`Could not type into ${selector}: the editor did not accept text`)
}

const KEYS = {
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  ControlA: { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 },
}

/** Press one key or chord; the page sees the same keyboard events as a user's. */
export async function pressKey(cdp, name) {
  const descriptor = KEYS[name]
  if (descriptor === undefined) throw new Error(`Unsupported key ${name}`)
  const { modifiers = 0, ...rest } = descriptor
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers, ...rest })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, ...rest })
}

/** Hover an element (pointer events only; no layout movement needed). */
export async function hover(cdp, selector) {
  await evaluate(cdp, sel => {
    const element = document.querySelector(sel)
    if (element === null) throw new Error(`Missing ${sel}`)
    const rect = element.getBoundingClientRect()
    const shared = {
      bubbles: true, cancelable: true, composed: true,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
    }
    element.dispatchEvent(new PointerEvent('pointerover', { ...shared, pointerType: 'mouse' }))
    element.dispatchEvent(new MouseEvent('mouseover', shared))
    element.dispatchEvent(new MouseEvent('mouseenter', shared))
  }, selector)
}

/** Open the context menu of an element at its center. */
export async function openContextMenu(cdp, selector) {
  await evaluate(cdp, sel => {
    const element = document.querySelector(sel)
    if (element === null) throw new Error(`Missing ${sel}`)
    const rect = element.getBoundingClientRect()
    const shared = {
      bubbles: true, cancelable: true, composed: true, button: 2, buttons: 2,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
    }
    element.dispatchEvent(new PointerEvent('pointerdown', { ...shared, pointerType: 'mouse' }))
    element.dispatchEvent(new MouseEvent('mousedown', shared))
    element.dispatchEvent(new MouseEvent('contextmenu', shared))
  }, selector)
}

/** Save a PNG of the current viewport (used on failure for triage). */
export async function screenshot(cdp, filePath) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, Buffer.from(data, 'base64'))
}