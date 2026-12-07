"""Independent PROJ geoid pipeline catches raster storage-unit mistakes (GIS-003)."""
import unittest
import numpy as np
from pyproj import Transformer
from vertical import VerticalTransform
from build_horseshoe import local_frame

class VerticalDatumTests(unittest.TestCase):
 def test_manual_raster_sampling_matches_independent_proj_vertical_shift(self):
  transform=VerticalTransform()
  reference=Transformer.from_pipeline('+proj=pipeline +step +proj=unitconvert +xy_in=deg +xy_out=rad +step +proj=vgridshift +grids=/tmp/tcr-cgg2013a-nad83.tif +multiplier=1 +step +proj=unitconvert +xy_in=rad +xy_out=deg')
  for lon,lat in [(-123.2720333,49.373323),(-114.06,51.05),(-97.14,49.89),(-79.38,43.65),(-63.68,46.25)]:
   observed=float(transform.undulation(lon,lat));expected=reference.transform(lon,lat,0)[2]
   self.assertAlmostEqual(observed,expected,places=5)
   self.assertLess(abs(observed),100)
  self.assertEqual(transform.provenance()['sourceRasterScaleApplied'],.001)
 def test_vectorized_local_transform_equals_individual_positions(self):
  frame=local_frame({'lat':49.37,'lon':-123.27,'height':13})
  longitude=np.array([-123.271,-123.272]);latitude=np.array([49.371,49.372]);height=np.array([12,14])
  vector=frame(longitude,latitude,height)
  for i in range(2):np.testing.assert_allclose(vector[:,i],frame(longitude[i],latitude[i],height[i]),atol=1e-9)
if __name__=='__main__':unittest.main()
