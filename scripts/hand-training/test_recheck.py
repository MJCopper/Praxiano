import unittest
from recheck import recheck


class RecheckTest(unittest.TestCase):
    def setUp(self):
        self.notes = [
            (0, 0, 1, 40, 1, "L", 0, None),
            (1, 0, 1, 64, 1, "L", 0, None),
            (2, 0, 1, 68, 1, "R", 0, None),
        ]
        self.rows = [
            dict(Candidate=h, Model=h, Blind=h, Rules=h, **{"Model score": 0.95})
            for h in "LRR"
        ]

    def test_wide_chord_fixed(self):
        self.assertEqual(recheck(self.notes, self.rows), {0})

    def test_unmoved_disagreement_blocks_whole_chord(self):
        self.rows[2]["Rules"] = "L"
        with self.assertRaises(ValueError):
            recheck(self.notes, self.rows)

    def test_low_support(self):
        self.rows[1]["Model score"] = 0.55
        with self.assertRaises(ValueError):
            recheck(self.notes, self.rows)

    def test_later_attack_during_hold(self):
        self.notes.append((3, 0.5, 1, 85, 1, "R", 10, None))
        self.rows.append({"Candidate": "R"})
        with self.assertRaises(ValueError):
            recheck(self.notes, self.rows)

    def test_hold_released(self):
        self.notes.append((3, 1.1, 1, 85, 1, "R", 10, None))
        self.rows.append({"Candidate": "R"})
        self.assertEqual(recheck(self.notes, self.rows), {0})


if __name__ == "__main__":
    unittest.main()
