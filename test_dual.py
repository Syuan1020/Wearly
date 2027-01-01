import unittest
from unittest.mock import Mock,patch
import portrait

def photo(width=24):
    rows=[[0]*100 for _ in range(100)]
    for y in range(5,95):
        n,v=(12,11) if y<18 else (width,4) if y<43 else (width,6) if y<90 else (12,9)
        rows[y][50-n//2:50+n//2]=[v]*n
    return rows

class Dual(unittest.TestCase):
    def test_correct_stretch(self):
        front=portrait.outline(photo(24),.75)
        square=portrait.outline(photo(18),1)
        for key in ['bands','hip','shoulder']:
            self.assertEqual(front[key],square[key])
        self.assertEqual(front['upper'][1],18)
        self.assertEqual(front['lines'][15][0],[28.5,46.5])

    def test_depth(self):
        p=portrait.outline(photo(16),.75,True)
        self.assertEqual(set(p),{'bands','level','detail'})
        self.assertEqual(p['bands'],[86]*4)

    def test_split_legs(self):
        r=photo()
        for row in r[50:90]: row[42:58]=[6]*5+[0]*6+[6]*5
        p=portrait.outline(r,.75)
        self.assertEqual(p['detail'],[64.5,48.38,48.38,48.38])
        self.assertIsNone(portrait.outline(photo(),.75)['detail'][1])

    def test_unusable(self):
        for rows in [photo(4),photo(56),photo(14)[:50]]:
            with self.assertRaises(ValueError):
                portrait.outline(rows,.75,True)

    def test_request(self):
        with patch.object(portrait.studio,'decode',return_value=Mock(width=600,height=800)),patch.object(portrait.clothing_mask,'predict') as predict:
            predict.return_value.tolist.return_value=photo(16)
            args=dict(op='portrait',photo='local',side=True)
            self.assertEqual(portrait.handle(args)['profile']['bands'],[86]*4)
            predict.return_value.tolist.return_value=photo(4)
            self.assertIn('側面',portrait.handle(args)['error'])
