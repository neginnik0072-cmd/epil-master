"""Write a consistent, project-scoped gzip tar snapshot to stdout over SSH."""

import fcntl
import hashlib
import io
import json
import re
import sqlite3
import stat
import sys
import tarfile
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path('/srv/epil-master')
DATABASES = ('content.sqlite', 'mfa.sqlite', 'audit.sqlite')


def db_state(directory):
    selection = [directory / 'secret']
    selection.extend(directory / (name + suffix) for name in DATABASES for suffix in ('', '-wal'))
    result = []
    for path in selection:
        try:
            status = path.stat()
        except FileNotFoundError:
            status = None
        result.append((status.st_ino, status.st_size, status.st_mtime_ns) if status else None)
    return result


def sqlite_copy(path):
    source = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True, timeout=3)
    target = sqlite3.connect(':memory:')
    deadline = time.monotonic() + 15
    def progress(status, remaining, total):
        if time.monotonic() > deadline:
            raise TimeoutError('SQLite snapshot timed out')

    try:
        source.backup(target, pages=128, progress=progress, sleep=0.1)
        if target.execute('PRAGMA quick_check').fetchall() != [('ok',)]:
            raise ValueError(f'SQLite integrity check failed for {path.name}')
        return target.serialize()
    finally:
        target.close()
        source.close()


def database_snapshot(directory):
    for attempt in range(3):
        before = db_state(directory)
        copies = {name: sqlite_copy(directory / name) for name in DATABASES}
        secret = (directory / 'secret').read_bytes()
        if db_state(directory) == before:
            return dict(copies, secret=secret)
        time.sleep(0.25)
    raise RuntimeError('CMS data changed during snapshot. Try again.')


class DigestReader:
    def __init__(self, stream):
        self.stream = stream
        self.sha256 = hashlib.sha256()

    def read(self, size=-1):
        block = self.stream.read(size)
        self.sha256.update(block)
        return block


def add_file(archive, files, name, stream, size):
    info = tarfile.TarInfo(name)
    info.size = size
    info.mode = 0o600
    reader = DigestReader(stream)
    archive.addfile(info, reader)
    files[name] = {'sha256': reader.sha256.hexdigest(), 'bytes': size}


def add_tree(archive, files, directory, prefix):
    for path in sorted(directory.rglob('*')):
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            continue
        if not stat.S_ISREG(mode):
            raise ValueError(f'Unsupported entry type in {prefix}')
        name = f'{prefix}/{path.relative_to(directory).as_posix()}'
        with path.open('rb') as stream:
            add_file(archive, files, name, stream, path.stat().st_size)


def export():
    published = ROOT / 'published'
    static = (published / 'current').resolve(strict=True)
    if static.parent != published or not re.fullmatch('[a-f0-9]{40}', static.name):
        raise ValueError('Current release path is outside the Epil_master releases')
    if json.loads((static / 'version.json').read_text())['commit'] != static.name:
        raise ValueError('Release marker mismatch')
    directory = ROOT / 'cms-data'
    snapshot = database_snapshot(directory)
    source = ROOT / 'quiz-service'
    manifest = {'format': 1, 'release': static.name, 'created': datetime.now(timezone.utc).isoformat(), 'files': {}}
    files = manifest['files']
    with tarfile.open(fileobj=sys.stdout.buffer, mode='w|gz') as archive:
        for folder, prefix in ((static, 'site'), (directory / 'photos', 'cms-data/photos'),
                               (source / 'cms', 'application/cms'), (source / 'server', 'application/server'),
                               (source / 'src', 'application/src')):
            if not folder.is_dir():
                raise FileNotFoundError(prefix)
            add_tree(archive, files, folder, prefix)
        for name, value in snapshot.items():
            add_file(archive, files, 'cms-data/' + name, io.BytesIO(value), len(value))
        dockerignore = (source / '.dockerignore').read_bytes()
        add_file(archive, files, 'application/.dockerignore', io.BytesIO(dockerignore), len(dockerignore))
        data = (json.dumps(manifest, sort_keys=True) + '\n').encode()
        info = tarfile.TarInfo('manifest.json')
        info.mode = 0o600
        info.size = len(data)
        archive.addfile(info, io.BytesIO(data))


def main():
    with (ROOT / 'deploy' / 'lock').open('rb') as lock:
        fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
        export()


if __name__ == '__main__':
    main()
