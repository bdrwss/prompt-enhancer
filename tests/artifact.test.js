import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = new URL('../', import.meta.url)
const read = path => readFile(new URL(path, root), 'utf8')

test('browser artifact is a self-contained loader with only baseline externals', async () => {
  const artifact = await read('client.js')
  assert.match(artifact, /^window\.__ModuleLoader__\.load\(\{id:'@local\/prompt-enhancer',factory:require=>\{/)
  for (const name of ['react', 'react-dom', 'zod']) assert.ok(artifact.includes(`require("${name}")`))
  for (const forbidden of [
    '@deepseek-ai/dsh-client-ui-primitives',
    'document.querySelector',
    'execCommand',
    'innerText',
    'setDraft(',
    'dsh-pe-toast-action',
    'dsh-pe-toast-progress',
    'enhancingSlow',
  ]) assert.equal(artifact.includes(forbidden), false, `forbidden browser pattern: ${forbidden}`)
  assert.ok(artifact.includes('conversation.input.right'))
  assert.ok(artifact.includes('settings.general.item'))
  assert.ok(artifact.includes('settings.section'))
  assert.ok(artifact.includes('prompt-enhancer.button'))
  assert.ok(artifact.includes('Configure prompt'))
  assert.ok(artifact.includes('promptEnhancer'))
  assert.ok(artifact.includes('DSH_REF_'))
  assert.ok(artifact.includes('dsh-pe-spinner'))
  assert.ok(artifact.includes('strokeOpacity'))
  assert.ok(artifact.includes('Cancel enhancement'))
})

test('browser artifact exactly matches an in-memory build of the current sources', async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('../src/client.js', import.meta.url))],
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    write: false,
    external: ['react', 'react-dom', 'zod'],
    logLevel: 'silent',
  })
  const expected = `window.__ModuleLoader__.load({id:'@local/prompt-enhancer',factory:require=>{var module={exports:{}};var exports=module.exports;${result.outputFiles[0].text}\nreturn module.exports;}});\n`
  assert.equal(await read('client.js'), expected)
})

test('manifest resources exist and the icon is a flat, transparent SVG', async () => {
  const manifest = JSON.parse(await read('package.json'))
  assert.equal(manifest.name, '@local/prompt-enhancer')
  assert.match(manifest.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-context-menu'))
  for (const path of ['index.js', 'client.js', 'remote.js', 'src/profiles.js', 'src/settings-navigation.js', 'src/settings-page.js', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'locale/ja.json', 'locale/ko.json', 'docs/DETAIL.md', 'docs/DETAIL.zh.md', 'docs/DETAIL.ja.md', 'docs/DETAIL.ko.md', 'docs/preview.svg', 'docs/GUIDE.md', 'docs/GUIDE.en.md']) {
    assert.ok((await read(path)).length > 0, `missing or empty resource: ${path}`)
  }

  // Vector icon on a transparent background, so the plugin row's own tile shows through.
  const icon = await read('icon.svg')
  assert.match(icon, /<svg[^>]+width="36"[^>]+height="36"/)
  assert.match(icon, /viewBox="0 0 36 36"/)
  assert.equal(icon.includes('rect x="0"'), false, 'icon must not paint a full-bleed plate')
  for (const forbidden of ['<script', '<image', '<foreignObject', '<style', '<animate', '<text', '<filter', '<mask', 'xlink:href', 'url(']) {
    assert.equal(icon.includes(forbidden), false, `icon must not use ${forbidden}`)
  }
  // Flat style: filled shapes only, no strokes or gradients.
  assert.equal(icon.includes('stroke="'), false)
  assert.equal(icon.includes('Gradient'), false)
  assert.match(icon, /#[A-Fa-f0-9]{6}/)

  assert.equal(manifest.icon, './icon.svg')
  assert.equal(manifest.exports['./icon'], './icon.svg')
  assert.ok(manifest.files.includes('icon.svg'))
  assert.equal(manifest.files.includes('icon.png'), false)

  for (const locale of ['zh.json', 'en.json', 'ja.json', 'ko.json']) {
    const dictionary = JSON.parse(await read(`locale/${locale}`))
    assert.equal(typeof dictionary.meta.title, 'string')
    assert.equal(dictionary.meta.title, 'PromptCraft')
    assert.equal(typeof dictionary.meta.description, 'string')
    assert.equal(typeof dictionary.meta.detail, 'string')
  }
})

test('detail documents are one feature image and the preview is a self-contained flat SVG', async () => {
  // DSH renders exactly one optional feature image per detail document and keeps
  // usage/limitations in meta.description, so the files stay one image line.
  for (const file of ['docs/DETAIL.md', 'docs/DETAIL.zh.md', 'docs/DETAIL.ja.md', 'docs/DETAIL.ko.md']) {
    const text = (await read(file)).trim()
    const match = /^!\[([^\]]+)\]\(preview\.svg\)$/u.exec(text)
    assert.ok(match, `${file} must be exactly one image line pointing at preview.svg`)
    assert.match(match[1], /PromptCraft/, `${file} needs meaningful alt text`)
  }
  // Every locale's declared document exists and sits inside the package.
  for (const locale of ['zh.json', 'en.json', 'ja.json', 'ko.json']) {
    const { meta } = JSON.parse(await read(`locale/${locale}`))
    assert.match(meta.detail, /^docs\/[\w.-]+\.md$/u)
    assert.ok((await read(meta.detail)).length > 0, `missing detail document: ${meta.detail}`)
  }

  const preview = await read('docs/preview.svg')
  assert.match(preview, /<svg[^>]+width="640"[^>]+height="300"/)
  assert.match(preview, /viewBox="0 0 640 300"/)
  for (const forbidden of ['<script', '<style', '<text', '<image', '<foreignObject', '<animate', 'xlink:href', 'url(', 'onload=']) {
    assert.equal(preview.includes(forbidden), false, `preview must not use ${forbidden}`)
  }
})
