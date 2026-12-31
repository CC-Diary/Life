import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const marker = '.lifeos-managed.json'
const hash = (data) => createHash('sha256').update(data).digest('hex')
function validateDirectory(path) {
  if (existsSync(path) && (!lstatSync(path).isDirectory() || lstatSync(path).isSymbolicLink()))
    throw Error('安装目录不是普通文件夹：' + path)
}
function checkedFile(root, name) {
  const parts = name.split('/')
  if (
    !parts.every(
      (part) => /^[\p{L}\d_ .-]+$/u.test(part) && !part.startsWith('.') && !/[. ]$/.test(part),
    )
  )
    throw Error('安装文件名不符合要求：' + name)
  let path = root
  for (const part of parts) {
    path = join(path, part)
    if (lstatSync(path).isSymbolicLink()) throw Error('不能使用链接文件：' + name)
  }
  return readFileSync(path)
}
function verifyExisting(app) {
  validateDirectory(app)
  if (!existsSync(join(app, marker))) throw Error('发现非安装器创建的 app 目录，已停止操作。')
  const { product, files } = JSON.parse(readFileSync(join(app, marker), 'utf8'))
  if (product !== 'LifeOS Windows v1' || !files['studio/server.mjs'])
    throw Error('安装目录标识无效。')
  return files
}
function retire(path, files) {
  // Keep any unknown files or local edits, even those accidentally placed inside app/.
  const dirs = new Set()
  for (const [name, digest] of Object.entries(files)) {
    const target = join(path, name)
    if (!existsSync(target) || hash(checkedFile(path, name)) !== digest) continue
    rmSync(target)
    for (let dir = dirname(target); dir !== path; dir = dirname(dir)) dirs.add(dir)
  }
  rmSync(join(path, marker))
  for (const dir of [...dirs].sort((a, b) => b.length - a.length).concat(path)) {
    try {
      rmdirSync(dir)
    } catch {
      /* Non-empty folders remain. */
    }
  }
  if (existsSync(path)) console.log('另有未由安装器管理的文件，已保留在：' + path)
}

export function deploy(source, root, uninstall, desktop) {
  validateDirectory(root)
  const app = join(root, 'app')
  const old = existsSync(app) ? verifyExisting(app) : null
  if (uninstall) {
    if (!old) throw Error('未找到当前用户的 LifeOS 安装。')
    desktop(app, true)
    retire(app, old)
    return
  }
  mkdirSync(root, { recursive: true })
  const files = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'))
  if (!files['windows/launch.cmd'] || !files['studio/server.mjs']) throw Error('安装包不完整。')
  validateDirectory(join(source, 'app'))
  const staging = mkdtempSync(join(root, 'install-'))
  const previous = staging + '-previous'
  try {
    for (const [name, digest] of Object.entries(files)) {
      const raw = checkedFile(join(source, 'app'), name)
      if (hash(raw) !== digest) throw Error('文件校验不通过：' + name)
      const target = join(staging, name)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, raw, { flag: 'wx' })
    }
    writeFileSync(join(staging, marker), JSON.stringify({ product: 'LifeOS Windows v1', files }))
    if (old) renameSync(app, previous)
    try {
      renameSync(staging, app)
      desktop(app, false)
    } catch (e) {
      if (!existsSync(staging)) renameSync(app, staging)
      if (old) renameSync(previous, app)
      throw e
    }
  } finally {
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true })
  }
  if (old) retire(previous, old)
}

function shortcut(app, uninstall) {
  const run = spawnSync(
    join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$ErrorActionPreference='Stop';
    $path=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'LifeOS.lnk';
    $link=(New-Object -ComObject WScript.Shell).CreateShortcut($path);
    if ((Test-Path -LiteralPath $path) -and $link.TargetPath -ne $env:LIFEOS_LINK) {
      if ($env:LIFEOS_REMOVE -eq 'true') {exit 0}; throw 'Desktop: LifeOS.lnk already exists'
    };
    if ($env:LIFEOS_REMOVE -eq 'true') {
      if (Test-Path -LiteralPath $path) {Remove-Item -LiteralPath $path}
    } else {
      $link.TargetPath=$env:LIFEOS_LINK; $link.WorkingDirectory=$env:LIFEOS_APP;
      $link.Arguments=''; $link.Description='LifeOS'; $link.Save()
    }`,
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        LIFEOS_LINK: join(app, 'windows/launch.cmd'),
        LIFEOS_REMOVE: String(uninstall),
        LIFEOS_APP: app,
      },
    },
  )
  if (run.status !== 0) throw Error('无法更新桌面快捷方式，请检查 Windows PowerShell 及桌面权限。')
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (
      process.platform !== 'win32' ||
      !process.env.LOCALAPPDATA ||
      !['install', 'uninstall'].includes(process.argv[2])
    )
      throw Error('请在 Windows 使用 Install.cmd 或 Uninstall.cmd。')
    const uninstall = process.argv[2] === 'uninstall'
    await new Promise((ok, fail) => {
      const probe = createServer()
      probe.once('error', () => fail(Error('请先关闭 LifeOS 或占用 4319 端口的程序。')))
      probe.listen(4319, '127.0.0.1', () => probe.close(ok))
    })
    const root = join(process.env.LOCALAPPDATA, 'LifeOS')
    deploy(here, root, uninstall, shortcut)
    console.log(
      uninstall ? '卸载完毕，已保留本机数据。' : '安装完成。请双击桌面 LifeOS 快捷方式启动。',
    )
    console.log('数据目录：', join(root, 'data'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
