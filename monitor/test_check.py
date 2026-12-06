import unittest
from check import CHECKS, advance


class AlertStateTest(unittest.TestCase):
    def test_confirms_failure_and_only_notifies_once_and_on_recovery(self):
        healthy = {key: True for key in CHECKS}
        failing = dict(healthy, smtp=False)
        previous, changes = advance({}, failing)
        self.assertEqual(changes, [])
        previous, changes = advance(previous, failing)
        self.assertEqual(changes, [{'check':'smtp', 'status':'failed'}])
        previous, changes = advance(previous, failing)
        self.assertEqual(changes, [])
        previous, changes = advance(previous, dict(healthy, smtp=None))
        self.assertEqual(changes, [])
        previous, changes = advance(previous, healthy)
        self.assertEqual(changes, [{'check':'smtp', 'status':'recovered'}])

    def test_unknown_does_not_confirm_a_new_incident(self):
        healthy = {key: True for key in CHECKS}
        existing, _ = advance({}, dict(healthy, smtp=False))
        unknown, changes = advance(existing, dict(healthy, smtp=None))
        self.assertEqual(changes, [])
        self.assertEqual(advance(unknown, dict(healthy, smtp=False))[1], [])


if __name__ == '__main__':
    unittest.main()
