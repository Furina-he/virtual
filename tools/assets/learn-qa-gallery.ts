import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import { _electron as electron } from '@playwright/test'
import { workspacePath, workspaceRoot } from './paths.ts'

interface QaItem {
  id: string
  title: string
  subcategory: string
  photo: string
  model: string
}

const learnRoot = workspacePath('content/learn')
const allItems: QaItem[] = readdirSync(learnRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map(
    (d) => JSON.parse(readFileSync(join(learnRoot, d.name, 'resource.json'), 'utf8')) as QaItem & { category: string },
  )
  .filter((r) => r.category === 'component' && r.photo && r.model)
  .sort((a, b) => a.subcategory.localeCompare(b.subcategory, 'zh-CN') || a.id.localeCompare(b.id))

const onlyArg = process.argv.find((arg) => arg.startsWith('--only='))
const onlySet = onlyArg
  ? new Set(
      onlyArg
        .slice('--only='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    )
  : null
const items = onlySet ? allItems.filter((it) => onlySet.has(it.id)) : allItems

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:">
<title>学习模式 90 元器件 照片 vs 3D 验收图集</title><style>
*{box-sizing:border-box}body{margin:0;padding:16px;background:hsl(210,10%,94%);color:hsl(215,15%,16%);font:13px "Microsoft YaHei",sans-serif}
main{display:flex;flex-direction:column;gap:12px}
.qa-row{background:hsl(0,0%,100%);border:1px solid hsl(210,12%,82%);border-radius:4px;overflow:hidden}
.qa-row header{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px;padding:6px 10px;border-bottom:1px solid hsl(210,12%,88%);background:hsl(210,12%,97%)}
.qa-row header strong{font-size:14px}
.qa-row header code{font-size:11px;color:hsl(215,10%,42%)}
.qa-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:6px}
figure{margin:0;border:1px solid hsl(210,12%,88%);background:hsl(210,8%,97%)}
figure img{display:block;width:100%;height:190px;object-fit:contain}
figcaption{padding:3px 6px;font-size:11px;text-align:center;color:hsl(215,10%,38%);border-top:1px solid hsl(210,12%,90%);background:hsl(0,0%,100%)}
</style><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
</head><body><main></main><script type="module" src="/learn-qa-browser.ts"></script></body></html>`

const mime: Record<string, string> = {
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
}

const server = createServer((req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const p = decodeURIComponent(url.pathname.slice(1))
    if (req.method !== 'GET') return void res.writeHead(405).end()
    if (!p) return void res.setHeader('Content-Type', 'text/html').end(html)
    if (p === 'items.json') return void res.setHeader('Content-Type', 'application/json').end(JSON.stringify(items))
    if (p === 'learn-qa-browser.ts') {
      const src = readFileSync(workspacePath('tools/assets/learn-qa-browser.ts'), 'utf8')
      return void res.setHeader('Content-Type', 'text/javascript').end(stripTypeScriptTypes(src))
    }
    if (p.startsWith('content/') || p.startsWith('node_modules/three/') || p.startsWith('resources/hdri/')) {
      const full = workspacePath(p)
      res.setHeader('Content-Type', mime[extname(full)] ?? 'application/octet-stream')
      return void res.end(readFileSync(full))
    }
    res.writeHead(404).end('Not found')
  } catch (error) {
    res.writeHead(400).end(error instanceof Error ? error.message : String(error))
  }
})

await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const address = server.address()
if (!address || typeof address === 'string') throw new Error('QA gallery server failed to bind')

const outArg = process.argv.find((arg) => arg.startsWith('--out='))
const outSubdir = outArg
  ? outArg
      .slice('--out='.length)
      .trim()
      .replace(/^[/\\]+|[/\\]+$/g, '')
  : onlySet
    ? 'targeted'
    : ''
if (outSubdir.includes('..')) throw new Error(`Invalid --out subdir: ${outSubdir}`)
const outDir = outSubdir ? join(workspacePath('build/learn-3d-qa'), outSubdir) : workspacePath('build/learn-3d-qa')
if (outSubdir) {
  rmSync(outDir, { recursive: true, force: true })
}
mkdirSync(outDir, { recursive: true })
const tempRoot = resolve(tmpdir())
const profile = mkdtempSync(join(tempRoot, 'virtual-learn-qa-'))
const pageSize = 10
const allMetrics: unknown[] = []
let app: Awaited<ReturnType<typeof electron.launch>> | undefined

try {
  app = await electron.launch({
    args: [workspacePath('tools/assets/export-host.cjs')],
    cwd: workspaceRoot,
    env: {
      ...process.env,
      ASSET_EXPORT_URL: `http://127.0.0.1:${address.port}/?start=0&limit=${pageSize}`,
      ASSET_EXPORT_USER_DATA: profile,
    },
  })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1360, height: 960 })

  const totalSheets = Math.ceil(items.length / pageSize)
  for (let sheet = 0; sheet < totalSheets; sheet++) {
    const start = sheet * pageSize
    if (sheet > 0) {
      await page.goto(`http://127.0.0.1:${address.port}/?start=${start}&limit=${pageSize}`)
    }
    await page.waitForFunction(() => window.learnQaGallery?.done, undefined, { timeout: 60_000 })
    const status = await page.evaluate(() => window.learnQaGallery)
    if (status.error) throw new Error(status.error)
    allMetrics.push(...status.metrics)
    const outPng = join(outDir, `qa-sheet-${sheet + 1}.png`)
    await page.screenshot({ path: outPng, fullPage: true })
    console.log(`Saved sheet ${sheet + 1}/${totalSheets}: ${outPng} (${status.count} items)`)
  }
  writeFileSync(
    join(outDir, 'qa-report.json'),
    `${JSON.stringify({ total: allMetrics.length, items: allMetrics }, null, 2)}\n`,
  )
  console.log(`Completed QA comparison sheets for ${allMetrics.length} components.`)
} finally {
  await app?.close()
  server.closeAllConnections()
  await new Promise<void>((done) => server.close(() => done()))
  const target = resolve(profile)
  if (dirname(target) === tempRoot && basename(target).startsWith('virtual-learn-qa-')) {
    rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
}

function dirname(p: string): string {
  return resolve(p, '..')
}
