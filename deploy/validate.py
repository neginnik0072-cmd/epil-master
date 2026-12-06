"""Basic production checks, also run against the VPS build before switching."""
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'link' and attrs.get('rel') in ('stylesheet', 'icon', 'modulepreload'):
            self.paths.append(attrs.get('href'))
        elif tag in ('script', 'img') and attrs.get('src'):
            self.paths.append(attrs['src'])


def validate(root):
    for path in root.rglob('*'):
        if path.is_symlink() or not (path.is_file() or path.is_dir()):
            raise ValueError(f'Unexpected file type: {path}')
        if path.name.startswith('.') or path.suffix.lower() in ('.db', '.sqlite', '.pem', '.key'):
            raise ValueError(f'Unsafe public path: {path}')
    for name in ('index.html', 'privacy.html', 'consent.html', 'FONT-LICENSES.txt'):
        if not (root / name).stat().st_size:
            raise ValueError(f'Empty file: {name}')
    html = (root / 'index.html').read_text()
    if 'href="#quiz"' not in html or 'github.io/epil-master/' in html:
        raise ValueError('Missing quiz or preview build')
    assets = Assets()
    assets.feed(html)
    local = [urlsplit(s).path.lstrip('/') for s in assets.paths if s and not urlsplit(s).netloc and not urlsplit(s).scheme]
    if not all(any(name.endswith(ext) for name in local) for ext in ('.css', '.js')):
        raise ValueError('Missing script or stylesheet')
    for name in local:
        if '..' in Path(name).parts or not (root / name).is_file():
            raise ValueError(f'Missing or invalid asset: {name}')


if __name__ == '__main__':
    validate(Path(sys.argv[1]))
