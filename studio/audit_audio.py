"""Mac audio dependency gate. Pass a staging directory, never a compressed archive."""
from pathlib import Path
import re
import subprocess
import sys

blocked = re.compile(
    r'^(?:lib)?(?:x26[45]|avcodec|avdevice|avformat|avfilter|avutil|swresample|swscale|libpostproc|ffmpeg|ffprobe|torchcodec)'
    r'|^(?:kaldiio|torch[_-]complex|funasr|modelscope|av|torchcodec|studio-speech)(?:$|[._-])', re.I)
native = {'.so','.dylib','.bundle'}


def audit(root):
    if not root.is_dir():
        raise SystemExit('请指定未压缩的交付目录')
    failures = []
    images = []
    for path in root.rglob('*'):
        if blocked.search(path.name):
            failures.append(path.relative_to(root))
        if path.is_file() and path.suffix in native:
            images.append(path)
    for start in range(0,len(images),40):
        links = subprocess.check_output(['/usr/bin/otool','-L',*map(str,images[start:start+40])],
                                        text=True,stderr=subprocess.STDOUT)
        for line in links.splitlines():
            if line.startswith('\t') and blocked.search(Path(line.strip().split(' (')[0]).name):
                failures.append(line.strip())
    if failures:
        raise SystemExit('检测到不应随包交付的组件：\n'+'\n'.join(map(str,failures[:12])))
    print(f'音频依赖检查通过。扫描 {len(images)} 个原生库及其链接。')


if __name__ == '__main__':
    audit(Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[1]/'data/studio-pcm')
