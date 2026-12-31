"""Build a source-only Windows package. Run from any working directory."""
import hashlib
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def payload():
    source = (ROOT / 'studio/package_release.mjs').read_text(encoding='utf-8')
    block = source.split('export const RELEASE_WHITELIST = [', 1)[1].split(']', 1)[0]
    files = set(re.findall(r"^\s*['\"]([^'\"]+)['\"],?\s*$", block, re.M))
    assert {'studio/server.mjs', 'studio/index.html', 'src/core/personal.ts'} <= files
    files.update(['LICENSE', 'package.json', 'start-local.mjs', '启动LifeOS.bat', 'windows/launch.cmd'])
    output = {}
    for name in sorted(files):
        path = ROOT / name
        if (not path.is_file() or path.resolve() != path or name.startswith('/') or '\\' in name
                or set(Path(name).parts) & {'data', 'voices', 'node_modules', '..', '.git'}
                or any(part.startswith('.') for part in Path(name).parts)
                or (name != 'LICENSE' and path.suffix not in {'.js', '.mjs', '.ts', '.py', '.html', '.css', '.md', '.txt', '.command', '.bat', '.cmd', '.json'})):
            raise ValueError(f'Not an allowed release file: {name}')
        raw = path.read_bytes()
        if path.suffix in {'.cmd', '.bat'}:
            raw = raw.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
        output[name] = raw
    return output


def build(target):
    files = payload()
    manifest = {key: hashlib.sha256(raw).hexdigest() for key, raw in files.items()}
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for key, raw in files.items():
            z.writestr('app/' + key, raw)
        z.writestr('manifest.json', json.dumps(manifest, indent=2, ensure_ascii=False).encode('utf-8'))
        for name in ['Install.cmd', 'Uninstall.cmd', 'setup.mjs', 'README.md']:
            raw = (ROOT / 'windows' / name).read_bytes()
            if name.endswith('.cmd'):
                raw = raw.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
            z.writestr(name, raw)
    with zipfile.ZipFile(target) as z:
        assert z.testzip() is None
        assert len(z.namelist()) == len(manifest) + 5
        for name, digest in manifest.items():
            assert hashlib.sha256(z.read('app/' + name)).hexdigest() == digest
    print(f'{target}: {len(manifest)} payload files; verified SHA-256 and ZIP integrity.')


if __name__ == '__main__':
    build(ROOT.parent / 'LifeOS-Windows.zip')
