import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const manifest = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'))

test('BRC-116 and legacy requests cover only private task access, with no spending allowance', () => {
  assert.ok(manifest.metanet.brcs.includes('BRC-116'))
  const group = manifest.metanet.groupPermissions
  assert.deepEqual(manifest.babbage.groupPermissions, group)
  assert.deepEqual(Object.keys(group).sort(), ['basketAccess', 'certificateAccess', 'description', 'protocolPermissions'])
  assert.equal(group.protocolPermissions.length, 1)
  assert.deepEqual(group.protocolPermissions[0].protocolID, [0, 'todo list'])
  assert.equal(group.protocolPermissions[0].counterparty, 'self')
  assert.deepEqual(group.basketAccess.map(({ basket }: { basket: string }) => basket), ['todo tokens'])
  assert.deepEqual(group.certificateAccess, [])
})

test('the app and the wallet show the same name without promising rewards', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.equal(manifest.name, 'ToDo')
  assert.equal(manifest.short_name, manifest.name)
  assert.ok(html.includes(`<title>${manifest.name}</title>`))
  assert.doesNotMatch(html + JSON.stringify(manifest), /reward|developer fee/i)
})
