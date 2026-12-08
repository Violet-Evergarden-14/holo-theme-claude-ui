import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * pdf.js loads CMap and standard-font files lazily over HTTP. In development
 * Vite serves them from node_modules; a production build copies them next to
 * index.html so the app:// protocol can serve them too.
 */
function pdfjsAssets() {
  let root = process.cwd()
  let outDir = path.join(root, 'dist')
  const sourceRoot = () => path.join(root, 'node_modules', 'pdfjs-dist')

  const serve = (req, res, next) => {
    const rel = decodeURIComponent(String(req.url || '').split('?')[0])
      .replace(/^\/+/, '')
    const base = sourceRoot()
    const target = path.resolve(base, rel)
    if (!target.startsWith(`${base}${path.sep}`) || !fs.existsSync(target)) {
      next()
      return
    }
    res.setHeader('Content-Type', 'application/octet-stream')
    fs.createReadStream(target).on('error', next).pipe(res)
  }

  const copy = () => {
    for (const name of ['cmaps', 'standard_fonts']) {
      const from = path.join(sourceRoot(), name)
      const to = path.join(outDir, 'pdfjs', name)
      if (fs.existsSync(from)) {
        fs.cpSync(from, to, { recursive: true })
      }
    }
  }

  return {
    name: 'holo-pdfjs-assets',
    configResolved(config) {
      root = config.root
      outDir = path.resolve(root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', serve)
    },
    closeBundle: copy,
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), pdfjsAssets()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 2000,
  },
})
