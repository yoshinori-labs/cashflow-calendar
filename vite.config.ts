import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
  .replace(/\+fix\.(\d+)$/, '.$1')
const worker = readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8')

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [{
    name: 'cashflow-calendar-release',
    transformIndexHtml: html => html.replace('%CASHFLOW_VERSION%', version),
    writeBundle({ dir }) {
      if (!dir) throw new Error('Missing Cashflow Calendar output directory')
      const html = readFileSync(join(dir, 'index.html'), 'utf8')
      const hash = createHash('sha256').update(version).update(html).update(worker)
      for (const file of readdirSync(join(dir, 'assets')).sort()) {
        hash.update(file).update(readFileSync(join(dir, 'assets', file)))
      }
      const id = hash.digest('hex').slice(0, 20)
      const shell = 'shell-' + id + '.html'
      const release = { app: 'cashflow-calendar', version, id, shell }
      const rendered = html.replace('%CASHFLOW_RELEASE%', id)
      writeFileSync(join(dir, 'index.html'), rendered)
      writeFileSync(join(dir, shell), rendered)
      writeFileSync(join(dir, 'version.json'), JSON.stringify(release))
      writeFileSync(join(dir, 'sw.js'), worker.replace('/* CASHFLOW_RELEASE */ null', JSON.stringify(release)))
    },
  }],
})
