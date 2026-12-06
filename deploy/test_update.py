from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock
import update


class DeployTests(TestCase):
    def test_gates(self):
        sha = 'a' * 40
        run = dict(id=1, head_branch='main', head_sha=sha, conclusion='success', event='push',
                   repository={'id': update.REPO_ID}, head_repository={'id': update.REPO_ID},
                   path='.github/workflows/verify.yml')
        self.assertTrue(update.approved(sha, [run]))
        self.assertFalse(update.approved(sha, []))
        for invalid in [dict(head_branch='dev'), dict(head_sha='b'*40), dict(event='pull_request'),
                        dict(head_repository={'id': 1}), dict(conclusion='failure'), dict(path='other.yml')]:
            self.assertFalse(update.approved(sha, [{**run, **invalid}]))
        self.assertFalse(update.approved(sha, [run, dict(run, id=2, conclusion=None)]))

    def test_switch_and_rollback(self):
        for fail, changed in [(True, False), (False, False), (True, True), (False, True)]:
            with self.subTest(fail=fail, changed=changed), TemporaryDirectory() as tmp:
                base = Path(tmp)
                old, new = 'a'*40, 'b'*40
                live, app, src, dist = [base / s for s in ['published', 'app', 'src', 'dist']]
                (live / old).mkdir(parents=True)
                (live / 'current').symlink_to(old)
                dist.mkdir()
                for directory in [app, src]:
                    for name in update.BACKEND + update.CMS:
                        p = directory / name
                        p.parent.mkdir(exist_ok=True, parents=True)
                        p.write_text('new' if directory == src and changed else 'old')
                checks = mock.Mock(side_effect=[RuntimeError('probe failed'), None] if fail else [None])
                start = mock.Mock()
                start_editor = mock.Mock()
                with mock.patch.multiple(update, LIVE=live, APP=app, DEPLOY=base, healthy=checks,
                                         head=lambda: new, run=mock.Mock(), output=mock.Mock(), start_quiz=start, start_cms=start_editor):
                    if fail:
                        with self.assertRaisesRegex(RuntimeError, 'probe failed'):
                            update.publish(new, src, dist, base / 'backup')
                    else:
                        update.publish(new, src, dist, base / 'backup')
                self.assertEqual((live / 'current').readlink().name, old if fail else new)
                self.assertEqual((app / 'server/app.js').read_text(), 'new' if changed and not fail else 'old')
                self.assertEqual(start_editor.call_count, start.call_count)
                self.assertEqual((app / 'cms/server.js').read_text(), 'new' if changed and not fail else 'old')
                self.assertEqual(start.call_count, (2 if fail else 1) if changed else 0)
