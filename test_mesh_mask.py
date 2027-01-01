import unittest
from clothing_mask import leg_extensions

class TestTrouserChange(unittest.TestCase):
    def setUp(self):
        self.labels=[[0]*30 for _ in range(64)]
        for y in range(10,22):
            self.labels[y][6:23]=[6]*17
        for y in range(22,55):
            self.labels[y][6:11]=[12]*5
            self.labels[y][17:23]=[13]*6
        self.labels[55][6]=9
        self.labels[55][19]=10

    def run_mask(self):
        return set(leg_extensions(self.labels,[[v==6 for v in row] for row in self.labels]))

    def test_both_legs(self):
        seen=self.run_mask()
        self.assertTrue({(22,6),(53,7),(40,21)}<=seen)
        self.assertEqual(len(seen),32*11)
        self.assertTrue(all(self.labels[y][x] in (12,13) for y,x in seen))
        self.assertNotIn((54,8),seen)

    def test_disconnected(self):
        self.labels[22]=[0]*30
        self.assertFalse(self.run_mask())

    def test_arms_and_shoes(self):
        self.labels[30][6:11]=[14,14,15,15,15]
        self.labels[30][17:23]=[9,9,9,10,10,10]
        self.assertTrue(all(y<30 for y,x in self.run_mask()))

    def test_tiny_patch(self):
        self.labels[24]=[0]*30
        self.assertFalse(self.run_mask())
