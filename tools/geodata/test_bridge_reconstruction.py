import copy,gzip,json,unittest
from audit_bridge_reconstruction import ROOT,validate_bridge

class BridgeReconstructionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.candidate=json.loads(gzip.decompress((ROOT/'assets/geodata/confederation-bridge-reconstruction-candidate.json.gz').read_bytes()));cls.source=json.loads(gzip.decompress((ROOT/'assets/geodata/confederation-bridge-cross-sections-source.json.gz').read_bytes()))
    def test_actual_complete_observed_deck_and_measured_approaches(self):
        result=validate_bridge(self.candidate,self.source);self.assertGreater(result['interiorObservedDeckSelectionsVerified'],1500);self.assertTrue(result['originalApproachCoordinatesPreserved'])
    def test_forcing_published_rounded_length_is_rejected(self):
        candidate=copy.deepcopy(self.candidate)
        for p in candidate['samples']:p[1]*=12900/candidate['reconstructedHorizontalLengthMetres']
        candidate['reconstructedHorizontalLengthMetres']=12900
        with self.assertRaisesRegex(ValueError,'chainage|length'):validate_bridge(candidate,self.source)
    def test_water_substitution_is_rejected(self):
        candidate=copy.deepcopy(self.candidate);candidate['samples'][700][6]=0;candidate['samples'][700][7]=-20
        with self.assertRaisesRegex(ValueError,'grade|water|surface'):validate_bridge(candidate,self.source)
    def test_partial_bridge_is_rejected(self):
        candidate=copy.deepcopy(self.candidate);candidate['samples']=candidate['samples'][:800]
        with self.assertRaisesRegex(ValueError,'omits'):validate_bridge(candidate,self.source)
    def test_neighbor_exception_cannot_accept_a_sustained_lower_false_deck(self):
        candidate=copy.deepcopy(self.candidate)
        for sample in candidate['samples']:sample[6]-=10;sample[7]-=10
        with self.assertRaisesRegex(ValueError,'water|support'):validate_bridge(candidate,self.source)

if __name__=='__main__':unittest.main()
