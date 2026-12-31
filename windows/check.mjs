import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const root = mkdtempSync(join(tmpdir(), 'LifeOS 中文测试 '))
const source = process.argv[2] ? resolve(process.argv[2]) : join(root, 'mock')
const { deploy } = await import(
  process.argv[2] ? pathToFileURL(join(source, 'setup.mjs')) : './setup.mjs'
)
const app = join(root, 'app')
const data = join(root, 'data', 'personal')
const icon = (path, uninstall) => {
  assert.equal(path, app)
  assert.ok(existsSync(join(path, 'windows', 'launch.cmd')))
  assert.ok(existsSync(join(path, '启动LifeOS.bat')))
  assert.ok(existsSync(join(path, 'studio', 'server.mjs')))
  assert.equal(typeof uninstall, 'boolean')
}
try {
  if (!process.argv[2]) {
    const files = {}
    for (const name of ['studio/server.mjs', 'windows/launch.cmd', '启动LifeOS.bat']) {
      const target = join(source, 'app', name)
      mkdirSync(join(target, '..'), { recursive: true })
      writeFileSync(target, name)
      files[name] = createHash('sha256').update(name).digest('hex')
    }
    writeFileSync(join(source, 'manifest.json'), JSON.stringify(files))
  }
  deploy(source, root, false, icon)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'sample.txt'), '保留原数据')
  deploy(source, root, false, icon)
  assert.throws(
    () =>
      deploy(source, root, false, () => {
        throw Error('mock')
      }),
    /mock/,
  )
  assert.ok(existsSync(join(app, 'studio', 'server.mjs')))
  assert.equal(readFileSync(join(data, 'sample.txt'), 'utf8'), '保留原数据')
  deploy(source, root, true, icon)
  assert.ok(!existsSync(app))
  assert.equal(readFileSync(join(data, 'sample.txt'), 'utf8'), '保留原数据')
  mkdirSync(app)
  assert.throws(() => deploy(source, root, false, icon), /非安装器/)
  if (!process.argv[2]) {
    writeFileSync(join(source, 'app', 'studio', 'server.mjs'), 'changed')
    assert.throws(() => deploy(source, join(root, 'new'), false, icon), /校验不通过/)
  }
  console.log(
    'Verified install, upgrade, failed shortcut rollback, uninstall, retained data, foreign-directory refusal.',
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
