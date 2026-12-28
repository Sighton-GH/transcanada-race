"""python3 -m unittest tests/water-profiles.py, from the repository root."""
import unittest,sys
from pathlib import Path
import numpy as np
from shapely import Point
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts/water'))
from profiles import evenodd,fork,settle

class Banks(unittest.TestCase):
    def test_banks_in_parts_make_one_river(self):
        """A bent river mapped in five parts, running either way: each part closed on its own would add water beside it."""
        left=np.array([[0.,0],[0,400],[300,400]]);right=np.array([[260.,360],[40,360],[40,0]])
        parts=[left[:2],left[1:][::-1],np.array([[300.,400],[260,360]]),right,np.array([[40.,0],[0,0]])]
        g=evenodd(parts)
        self.assertEqual(len(getattr(g,'geoms',[g])),1)
        self.assertAlmostEqual(g.area,400*40+(260+220)/2*40)
        self.assertFalse(g.contains(Point(150,200)))
    def test_an_island_stays_dry(self):
        ring=lambda x,z,r:np.array([[x-r,z-r],[x+r,z-r],[x+r,z+r],[x-r,z+r],[x-r,z-r]],float)
        self.assertAlmostEqual(evenodd([ring(0,0,100),ring(0,0,20)]).area,200**2-40**2)
    def test_an_outline_with_a_part_missing_is_no_water(self):
        self.assertIsNone(evenodd([np.array([[0.,0],[0,400],[300,400]])]))

class Rivers(unittest.TestCase):
    def test_two_rivers_meet(self):
        n=200;xy=np.column_stack([np.arange(n)*50.,np.zeros(n)]);seen=np.ones(n,bool)
        h=np.abs(np.arange(n)-120)*.2+30
        self.assertLess(abs(fork(xy,h,seen)-120),6)
        self.assertIsNone(fork(xy,np.arange(n)*.2,seen))
    def test_a_wide_river_does_not_climb_the_valley_side(self):
        xy=np.column_stack([np.arange(4)*1000.,np.zeros(4)])
        np.testing.assert_allclose(settle(xy,np.array([80.,30,20,10]),np.ones(4)*90),[42,30,20,10])
        np.testing.assert_allclose(settle(xy,np.array([80.,30,20,10]),np.ones(4)*9),[80,30,20,10])
if __name__=='__main__':unittest.main()
