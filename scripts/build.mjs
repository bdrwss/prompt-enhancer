import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build, context } from 'esbuild'

const root = process.cwd()
const watch = process.argv.includes('--watch')

const options = {
  entryPoints: [path.join(root, 'src/client.js')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
  external: ['react', 'react-dom', 'zod'],
  logLevel: 'silent',
}

async function writeArtifact(result) {
  const bundled = result.outputFiles[0].text
  const artifact = `window.__ModuleLoader__.load({id:'@local/prompt-enhancer',factory:require=>{var module={exports:{}};var exports=module.exports;${bundled}\nreturn module.exports;}});\n`
  await writeFile(path.join(root, 'client.js'), artifact, 'utf8')
  console.log('✓ Built client.js')
}

if (watch) {
  const watcher = await context(options)
  await watcher.watch()
  console.log('watching src/client.js …')
} else {
  writeArtifact(await build(options))
}
