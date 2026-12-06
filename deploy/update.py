"""Installed manually on the VPS. Never execute host scripts from a downloaded revision."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from validate import validate

ROOT = Path('/srv/epil-master')
DEPLOY = ROOT / 'deploy'
LIVE = ROOT / 'published'
APP = ROOT / 'quiz-service'
REPO = 'neginnik0072-cmd/epil-master'
REPO_ID = 1466472354
ORIGIN = os.getenv('SITE_URL') or 'https://152.228.121.198'
COMPOSE = ['docker', 'compose', '-p', 'epil-master', '-f', str(APP / 'server/compose.yaml')]
BACKEND = ['server/app.js', 'server/package.json', 'server/package-lock.json', 'src/quiz-model.js']
IMAGE = 'epil-master-epil-quiz'
CMS = ['cms/' + name for name in (
    'server.js', 'render.js', 'seed.js', 'questions.js', 'mfa.js', 'audit.js', 'package.json', 'package-lock.json',
    'ui/app.js', 'ui/admin.css', 'ui/index.html')]
CMS_IMAGE = 'epil-master-cms'

CURL = ['curl', '-fsS', '--max-time', '20', '--proto', '=https']


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def output(*args):
    return run(*args, stdout=subprocess.PIPE).stdout.decode().strip()


def head():
    value = output('git', 'ls-remote', '--exit-code', f'https://github.com/{REPO}.git', 'refs/heads/main')
    sha, ref = value.split()
    if ref != 'refs/heads/main' or not re.fullmatch('[a-f0-9]{40}', sha):
        raise ValueError('Invalid git ref')
    return sha


def approved(sha, runs):
    eligible = [r for r in runs if r['head_sha'] == sha and r['head_branch'] == 'main'
                and r['event'] in ('push', 'workflow_dispatch')
                and r['repository']['id'] == REPO_ID and (r.get('head_repository') or {}).get('id') == REPO_ID
                and r['path'] == '.github/workflows/verify.yml']
    return bool(eligible) and max(eligible, key=lambda r: r['id'])['conclusion'] == 'success'


def verified(sha):
    url = f'https://api.github.com/repos/{REPO}/actions/workflows/verify.yml/runs?branch=main&head_sha={sha}&per_page=10'
    return approved(sha, json.loads(output(*CURL, url))['workflow_runs'])


def unpack(archive, source):
    # Copy plain source files only. No links, modes, owners or extractall().
    with tarfile.open(archive, 'r:gz') as tar:
        budget = 128 * 1024 * 1024
        for member in tar:
            if member.isdir():
                continue
            path = Path(member.name)
            budget -= member.size
            if (not member.isfile() or path.is_absolute() or '..' in path.parts
                    or len(path.parts) < 2 or budget < 0):
                raise ValueError('Unsafe source archive')
            dest = source.joinpath(*path.parts[1:])
            dest.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(member) as src, dest.open('xb') as out:
                shutil.copyfileobj(src, out)


def build(work, sha):
    archive, src, dist = work / 'code.tar.gz', work / 'src', work / 'dist'
    run(*CURL, '--max-filesize', '67108864', '-o', archive,
        f'https://codeload.github.com/{REPO}/tar.gz/{sha}')
    unpack(archive, src)
    for path in ['server/compose.yaml', 'server/Dockerfile', '.dockerignore', 'server/Site.caddy',
                 'cms/Dockerfile', 'cms/.dockerignore', 'cms/db.js', 'cms/init.js']:
        if (src / path).read_bytes() != (APP / path).read_bytes():
            raise RuntimeError(f'Infrastructure change requires manual review: {path}')
    # Two unprivileged containers. Only npm install has network access.
    # No production data, credentials, host Docker socket or host commands are exposed.
    builddir = work / 'build'
    shutil.copytree(src, builddir)
    os.chown(builddir, 65534, 65534)
    docker = ['docker', 'run', '--rm', '--user=65534:65534', '--cap-drop=ALL',
              '--security-opt=no-new-privileges', '--memory=640m', '--cpus=0.8', '--pids-limit=128',
              '--read-only', '--tmpfs=/tmp:rw,size=160m', '-e', 'HOME=/tmp',
              '-v', f'{builddir}:/work:rw', '-w', '/work']
    run(*docker, 'node:24-bookworm-slim', 'npm', 'ci', '--ignore-scripts', '--no-fund', '--no-audit',
        '--fetch-retries=1')
    run(*docker, '--network=none', '-e', 'SITE_URL', 'node:24-bookworm-slim', 'npm', 'run', 'build')
    candidate = builddir / 'dist'
    if candidate.is_symlink() or not candidate.is_dir():
        raise ValueError('Missing build output')
    validate(candidate)
    shutil.copytree(candidate, dist, copy_function=shutil.copyfile)
    for p in [dist, *dist.rglob('*')]:
        p.chmod(0o755 if p.is_dir() else 0o644)
    (dist / 'version.json').write_text(json.dumps({'commit': sha}) + '\n')
    return src, dist


def switch(name):
    tmp = LIVE / '.next'
    tmp.unlink(missing_ok=True)
    tmp.symlink_to(name)
    tmp.replace(LIVE / 'current')


def check():
    # A deliberately invalid form probes the endpoint without creating a lead.
    html = (LIVE / 'current/index.html').read_bytes()
    # The editor renders published text on top of the immutable release template.
    response = run(*CURL, '-i', ORIGIN.rstrip('/')+'/', stdout=subprocess.PIPE).stdout
    headers, _, page = response.partition(b'\r\n\r\n')
    marker_header = b'x-epil-template: ' + hashlib.sha256(html).hexdigest().encode()
    if marker_header not in headers.lower().splitlines() or b'<main' not in page or b'</html>' not in page:
        raise RuntimeError('CMS is not serving the selected template')
    status = output('curl', '-sS', '--max-time', '8', '-o', '/dev/null', '-w', '%{http_code}',
                    ORIGIN.rstrip('/')+'/admin/api/state')
    if status != '401':
        raise RuntimeError(f'CMS access check failed: {status}')
    marker = LIVE / 'current/version.json'
    if marker.exists() and json.loads(output(*CURL, ORIGIN.rstrip('/')+'/version.json')) != json.loads(marker.read_text()):
        raise RuntimeError('Unexpected public version')
    status = output('curl', '-sS', '--max-time', '8', '-o', '/dev/null', '-w', '%{http_code}',
                    '-H', 'Origin: '+ORIGIN.rstrip('/'), '-H', 'Content-Type: application/json',
                    '-d', '{"consent":false}', ORIGIN.rstrip('/')+'/api/quiz')
    if status != '400':
        raise RuntimeError(f'Quiz probe failed: {status}')


def healthy():
    for attempt in range(10):
        try:
            check()
            return
        except (RuntimeError, subprocess.CalledProcessError):
            if attempt == 9:
                raise
            time.sleep(2)


def copy_backend(source, dest, paths=BACKEND):
    for rel in paths:
        (dest / rel).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(source / rel, dest / rel)


def start_quiz():
    run(*COMPOSE, 'up', '-d', '--no-deps', '--no-build', '--force-recreate', '-t', '5', 'epil-quiz')


def start_cms():
    run(*COMPOSE, 'up', '-d', '--no-deps', '--no-build', '--force-recreate', '-t', '8', 'epil-cms')


def publish(sha, src, dist, backup):
    old = (LIVE / 'current').readlink().name
    target = LIVE / sha
    changed = any((src / p).read_bytes() != (APP / p).read_bytes() for p in BACKEND)
    cms_changed = any((src / p).read_bytes() != (APP / p).read_bytes() for p in CMS)
    if target.exists():
        shutil.rmtree(target)
    dist.rename(target)
    if changed:
        copy_backend(APP, backup)
        run('docker', 'tag', output('docker', 'inspect', '-f', '{{.Image}}', 'epil-master-epil-quiz-1'),
            IMAGE+':previous')
    if cms_changed:
        copy_backend(APP, backup, CMS)
        run('docker', 'tag', output('docker', 'inspect', '-f', '{{.Image}}', 'epil-master-epil-cms-1'),
            CMS_IMAGE+':previous')
    restarted = False
    cms_restarted = False
    try:
        if cms_changed:
            copy_backend(src, APP, CMS)
            run(*COMPOSE, 'build', 'epil-cms')
        if changed:
            copy_backend(src, APP)
            run(*COMPOSE, 'build', 'epil-quiz')
        if head() != sha or (DEPLOY / 'paused').exists():
            raise RuntimeError('Deployment superseded or paused')
        if changed:
            restarted = True
            start_quiz()
        if cms_changed:
            cms_restarted = True
            start_cms()
        switch(sha)
        healthy()
    except BaseException:
        switch(old)
        if cms_changed:
            copy_backend(backup, APP, CMS)
            run('docker', 'tag', CMS_IMAGE+':previous', CMS_IMAGE+':local')
            if cms_restarted:
                start_cms()
        if changed:
            copy_backend(backup, APP)
            run('docker', 'tag', IMAGE+':previous', IMAGE+':latest')
            if restarted:
                start_quiz()
        healthy()
        print('Rolled back to', old, flush=True)
        raise
    print('Published', sha, 'quiz updated:', changed, 'CMS updated:', cms_changed, flush=True)
    for path in LIVE.iterdir():
        if re.fullmatch('[0-9a-f]{40}', path.name) and path.name not in (sha, old):
            shutil.rmtree(path)


def main():
    # The systemd sandbox protects /root. Keep Compose and Buildx state project-local.
    docker_config = DEPLOY / 'docker-config'
    docker_config.mkdir(mode=0o700, exist_ok=True)
    os.environ['DOCKER_CONFIG'] = str(docker_config)
    os.environ['BUILDX_CONFIG'] = str(docker_config / 'buildx')
    with (DEPLOY / 'lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        sha = head()
        if sha == (LIVE / 'current').readlink().name:
            return
        if not verified(sha):
            print('Waiting for successful verification of', sha)
            return
        with tempfile.TemporaryDirectory(dir=DEPLOY) as tmp:
            work = Path(tmp)
            src, dist = build(work, sha)
            publish(sha, src, dist, work / 'backup')


if __name__ == '__main__':
    main()
