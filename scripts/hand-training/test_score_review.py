import unittest
from score_review import classify, hand_weights


class ScoreReviewTest(unittest.TestCase):
    def setUp(self):
        self.note = dict(tick=20, ordinal=5, pitch=60, hand="L", finger=2)
        self.rows = [dict(self.note, candidate="L")]
        self.ref = dict(sha256="abc", tick=20, url="https://example.org",
                        notes=[self.note], technique="roll")

    def test_requires_exact_edition_and_assignment(self):
        self.assertEqual(classify(self.ref, "abc", self.rows), "score supported")
        self.assertEqual(classify(self.ref, "def", self.rows), "different edition")
        self.rows[0]["candidate"] = "R"
        self.assertEqual(classify(self.ref, "abc", self.rows), "hand conflict")

    def test_incomplete_anchors(self):
        self.rows.append(dict(self.rows[0], ordinal=6))
        with self.assertRaises(ValueError):
            classify(self.ref, "abc", self.rows)

    def test_ambiguous_voice(self):
        self.note.update(hand=None, finger=None)
        self.assertEqual(classify(self.ref, "abc", self.rows), "check voices")

    def test_training_split_only(self):
        rows = [(None, "L", 0, "L", "L", 5, 20, 60)]
        for split in ("test", "validation"):
            self.assertEqual(hand_weights(rows, {(1, 5): "L"}, 1, split), rows)
        self.assertEqual(hand_weights(rows, {(1, 5): "R"}, 1, "train"), rows)
        self.assertEqual(hand_weights(rows, {(1, 5): "L"}, 1, "train")[0][2], 0.5)
        self.assertEqual(rows[0][2], 0)


if __name__ == "__main__":
    unittest.main()
