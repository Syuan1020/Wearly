import unittest
from unittest.mock import patch
import photo_pose as pose
import app

class PhotoPoseTests(unittest.TestCase):
    def setUp(self):
        self.p=dict(points=[p[:] for p in pose.SAMPLE],photo='data:image/jpeg;base64,AA==',seed=11,strength='balanced')

    def test_joints(self):
        self.assertEqual(len(pose.validate(self.p)),18)
        self.assertEqual(len(pose.EDGES),17)

    def test_outside(self):
        for invalid in ([512,0],[0,-1],[0,704],[float('nan'),5],['5',2]):
            self.p['points'][4]=invalid
            self.assertIn('error',app.local_pose(self.p))

    def test_overlap(self):
        self.p['points'][3]=self.p['points'][4]
        self.assertIn('error',app.local_pose(self.p))

    def test_seed(self):
        for value in (-1,2147483648,True,'123'):
            with self.assertRaises(ValueError):
                pose.validate(dict(self.p,seed=value))

    def test_no_weights(self):
        with patch('pathlib.Path.is_file',return_value=False):
            self.assertIn('setup_pose.bat',app.local_pose(self.p)['error'])

    def test_lock(self):
        with patch('pathlib.Path.is_file',return_value=True),app.GPU_JOB:
            self.assertIn('使用中',app.local_pose(self.p)['error'])

    def test_failure_releases_lock(self):
        with patch('pathlib.Path.is_file',return_value=True),patch('subprocess.run',side_effect=OSError()):
            self.assertIn('error',app.local_pose(self.p))
            self.assertFalse(app.GPU_JOB.locked())
