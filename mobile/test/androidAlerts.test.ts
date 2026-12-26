import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('Android Testnet network job declares its service and mandatory permissions', () => {
  const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
  const permissions = [...manifest.matchAll(/<uses-permission\s+[^>]*android:name="([^"]+)"/g)].map(m => m[1])
  for (const permission of ['INTERNET', 'POST_NOTIFICATIONS', 'ACCESS_NETWORK_STATE']) {
    assert.ok(permissions.includes('android.permission.' + permission), permission)
  }
  const service = manifest.match(/<service\s+[^>]*android:name="\.keyprobe\.WatchJob"[^>]*>/)?.[0] ?? ''
  assert.match(service, /android:permission="android.permission.BIND_JOB_SERVICE"/)
  assert.match(service, /android:exported="false"/)
})
