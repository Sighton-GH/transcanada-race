import unittest,sys
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts/water'))
from continuity import join_channels

class Identity:
    def transform(self,*xyz):return xyz

class WaterJoins(unittest.TestCase):
    def test_shared_lake(self):
        def package(h):
            return (np.zeros(3),np.eye(3),[(np.array([[0,0],[8,0]]),np.array([h,h]),np.ones(2)*20,0)])
        a,b=package(40.),package(43.)
        self.assertEqual(join_channels([a,b],Identity(),Identity()),0)
        np.testing.assert_array_equal(a[2][0][1],b[2][0][1])
    def test_unrelated_valley(self):
        def package(h):
            return (np.zeros(3),np.eye(3),[(np.array([[0,0],[8,0]]),np.array([h,h]),np.ones(2)*20,1)])
        a,b=package(40.),package(60.)
        join_channels([a,b],Identity(),Identity())
        self.assertEqual(b[2][0][1][0],60.)
