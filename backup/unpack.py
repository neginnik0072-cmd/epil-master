"""Read an authenticated decrypted archive from stdin and verify every file."""

import hashlib
import json
import os
import re
import sqlite3
import sys
import tarfile
from pathlib import Path, PurePosixPath

DATABASES = ('content.sqlite', 'mfa.sqlite', 'audit.sqlite')


def safe_path(root, name):
    parts = PurePosixPath(name)
    if parts.is_absolute() or '..' in parts.parts or not parts.parts:
        raise ValueError(f'Unsafe archive name: {name}')
    if parts.parts[0] not in ('site', 'application', 'cms-data', 'manifest.json'):
        raise ValueError(f'Unexpected archive entry: {name}')
    return root.joinpath(*parts.parts)


def unpack(root):
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if any(root.iterdir()):
        raise ValueError('Restore target must be an empty directory')
    files = {}
    manifest = None
    with tarfile.open(fileobj=sys.stdin.buffer, mode='r|gz') as archive:
        for entry in archive:
            if manifest is not None or not entry.isfile():
                raise ValueError('Unexpected archive layout')
            path = safe_path(root, entry.name)
            with archive.extractfile(entry) as source:
                if entry.name == 'manifest.json':
                    manifest = json.load(source)
                    continue
                path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                checksum = hashlib.sha256()
                size = 0
                with path.open('xb') as output:
                    while block := source.read(1024 * 1024):
                        size += len(block)
                        checksum.update(block)
                        output.write(block)
                files[entry.name] = {'sha256': checksum.hexdigest(), 'bytes': size}
    # Drain the encrypted pipeline to EOF so age can authenticate the final chunk.
    while sys.stdin.buffer.read(1024 * 1024):
        pass
    if not manifest or manifest.get('format') != 1 or manifest.get('files') != files:
        raise ValueError('Archive manifest mismatch')
    release = json.loads((root / 'site/version.json').read_text())['commit']
    if not re.fullmatch('[a-f0-9]{40}', release) or release != manifest['release']:
        raise ValueError('Release mismatch')
    return manifest


def validate_data(root):
    for name in DATABASES:
        file = root / 'cms-data' / name
        with sqlite3.connect(file.as_uri() + '?mode=ro', uri=True) as db:
            if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                raise ValueError(f'Database integrity check failed for {name}')
    photos = root / 'cms-data/photos'
    photos.mkdir(mode=0o700, exist_ok=True)
    with sqlite3.connect((root / 'cms-data/content.sqlite').as_uri()+'?mode=ro', uri=True) as db:
        filenames = [row[0] for row in db.execute('SELECT filename FROM photos')]
        if any(not isinstance(name,str) or not re.fullmatch(r'[\w-]+\.webp', name)
               or not (photos / name).is_file() for name in filenames):
            raise ValueError('Missing or invalid media file')
        edits = db.execute('SELECT COUNT(*) FROM revisions').fetchone()[0]
        if db.execute('SELECT COUNT(*) FROM owners').fetchone()[0] != 1 or edits == 0:
            raise ValueError('Owner or content is missing')
    with sqlite3.connect((root / 'cms-data/mfa.sqlite').as_uri()+'?mode=ro', uri=True) as db:
        mfa = db.execute('SELECT COUNT(*) FROM factor').fetchone()[0] == 1
    return {'revisions':edits,'uploaded_media':len(filenames),'mfa_configured':mfa}


if __name__ == '__main__':
    os.umask(0o077)
    root = Path(sys.argv[1]).resolve()
    manifest = unpack(root)
    print(json.dumps({'release':manifest['release'],'files_verified':len(manifest['files']),
                      'created':manifest['created'], **validate_data(root)}))
