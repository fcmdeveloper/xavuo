import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const dir = dirname(fileURLToPath(import.meta.url))
const out = join(dir, '../../mobile/mls/dist')
const licenses = ['ts-mls', '@hpke/core', '@hpke/common', '@noble/ciphers', '@noble/hashes']
  .map((pkg) => readFileSync(join(dir, 'node_modules', pkg, 'LICENSE'), 'utf8'))
  .join('\n')
// Use only the suite-1 WebCrypto path. Fail closed if another optional provider is requested.
const offline = {
  name: 'offline',
  setup(b) {
    b.onResolve({ filter: /^@(hpke|noble)\// }, (args) =>
      args.kind === 'dynamic-import' ? { path: args.path, namespace: 'unsupported' } : undefined
    )
    b.onLoad({ filter: /.*/, namespace: 'unsupported' }, () => ({
      contents: "throw Error('Unavailable optional provider')",
    }))
  },
}
const bundle = await build({
  plugins: [offline],
  tsconfigRaw: { compilerOptions: { alwaysStrict: true } },
  banner: { js: '/*\n' + licenses + '\n*/' },
  absWorkingDir: dir,
  entryPoints: ['browser.mjs'],
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  bundle: true,
  minify: true,
  write: false,
  legalComments: 'inline',
  metafile: true,
})
const code = bundle.outputFiles[0].text
if (Object.values(bundle.metafile.outputs).some((o) => o.imports.length) || /<\/script/i.test(code))
  throw Error('Expected self-contained JavaScript')
const hash = createHash('sha256').update(code).digest('base64')
const policy =
  "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; script-src 'sha256-" +
  hash +
  "'"
mkdirSync(out, { recursive: true })
writeFileSync(
  join(out, 'MLSCheck.html'),
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>mls-running</title><script>${code}</script>`
)
