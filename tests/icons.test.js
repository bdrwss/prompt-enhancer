import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import TestRenderer from 'react-test-renderer'
import * as icons from '../src/client/icons.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { act } = TestRenderer
const h = React.createElement

async function render(element) {
  let renderer
  await act(async () => { renderer = TestRenderer.create(element) })
  return renderer
}

test('every exported icon renders a decorative svg with an optional size', async () => {
  const exported = Object.entries(icons).filter(([, value]) => typeof value === 'function')
  assert.ok(exported.length >= 15)
  for (const [name, Icon] of exported) {
    const renderer = await render(h(Icon, {}))
    const svg = renderer.root.findAll(node => node.type === 'svg')
    assert.equal(svg.length, 1, `${name} must render one svg`)
    assert.equal(svg[0].props['aria-hidden'], true, `${name} must be decorative`)
    assert.equal(svg[0].props.fill, 'none')
    await act(async () => { renderer.unmount() })
  }

  const sliders = await render(h(icons.SlidersIcon, { size: 20 }))
  assert.equal(sliders.root.findByType('svg').props.width, 20)
  await act(async () => { sliders.unmount() })

  const mark = await render(h(icons.PromptMarkIcon, { size: 18 }))
  assert.equal(mark.root.findByType('svg').props.height, 18)
  await act(async () => { mark.unmount() })

  const logo = await render(h(icons.PromptLogoIcon, { size: 32 }))
  assert.equal(logo.root.findByType('svg').props.width, 32)
  await act(async () => { logo.unmount() })
})