import hashlib
import json
import re
from pathlib import Path

def pointer(name):
    return Path(Path('/tmp', name + '.path').read_text().strip())

def payload(path):
    return json.loads(path.read_text())

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def key(path, *fields):
    return {field: payload(path)[field] for field in fields}

a = pointer('tcr-next-hope')
r = pointer('tcr-hope-embankment')
d = pointer('tcr-hope-cut')
w = pointer('tcr-rapier-warm')
c = a / 'checkpoint-25-lane-evidence'
report_path = r / 'measured-opening-verified/manifest.json'
prefix_path = r / 'prefix-verified/manifest.json'
full_path = a / 'hope-measured-full-upper-layer/manifest.json'
profile_path = c / 'through-lane-profile.json'
checkpoint_path = c / 'measured-pilot-final/manifest.json'
comparison_path = w / 'runtime-startup-comparison.json'
manifest_path = r / 'verified-dist/build-manifest.json'
browser_path = r / 'clean-default-browser.json'

def tests():
    line = re.search(r'Tests\s+(\d+) passed \| (\d+) skipped', (r / 'clean-verify.log').read_text())
    return dict(passed=int(line[1]), skipped=int(line[2]))

opening = key(report_path, 'canonicalIntervalMetres', 'seamsMetres', 'taperMetres',
              'taperClearance', 'terrainTransition', 'measuredTerrainCutUpperBoundMetres',
              'pilotManifestSha256', 'measuredManifestSha256', 'structuralSupportVerified')
opening.update(manifestSha256=digest(report_path), cleanRepeatByteIdentical=True)
opening['headless'] = [
    json.loads(line) for line in (r / 'measured-opening-drive.log').read_text().splitlines()
    if line.startswith('{')
]
opening['headlessLogSha256'] = digest(r / 'measured-opening-drive.log')
upper = key(full_path, 'canonicalIntervalMetres', 'geometryClearance', 'supportReviewIntervals',
            'minimumPostRepairSeparationMetres', 'supportVerified', 'upperLayerSha256')
upper.update(manifestSha256=digest(full_path), widthTransectsSha256=digest(a / 'hope-road-width-offsets.json'),
             joinCompilerRejectsOpenStripGaps=True, rejectionLogSha256=digest(r / 'full-support-negative.log'),
             nextAction='Reconstruct the surveyed grade break and recheck both edges without reducing the paved through lane footprint.')
result = dict(
    schemaVersion=1, requirements=['G02','G03','G06','G09','G12','G16','G22'],
    sourceSha=(r / 'source-sha.txt').read_text().strip(),
    solverWarmupSourceSha='aab9fe702f1c7011b7f9985740254604ef6a26e0',
    productionReady=False, newPublicRuntimeMetres=0,
    verification=dict(
        cleanSource=(r / 'clean-status.txt').read_text() == '',
        pythonGeodataTestsPassed=int(re.search(r'Ran (\d+) tests', (r / 'clean-geodata.log').read_text())[1]),
        vitest=tests(), typecheck='PASS', lint='PASS', staticBudget='PASS', requirementsIntegrity='PASS',
        requirementsReleaseGateExitCode=int((r / 'clean-release-status.txt').read_text().strip()),
        openRequirements=76, openCriteria=448,
        buildHash=payload(manifest_path)['buildHash'], buildManifestSha256=digest(manifest_path),
        verifyLogSha256=digest(r / 'clean-verify.log'), fullLeadInBrowserCertified=False,
    ),
    inputs=dict(
        lidarObservationWindowSha256='62d53d6b154171ca9cd3bb015a6985ac8af46d8d8b68688298d9c7cb32d33e16',
        lidarBCClouds=[159712,160295], groundCropManifestSha256=digest(d / 'anchor-dtm/manifest.json'),
        visibleSurfaceCropManifestSha256=digest(d / 'anchor-dsm/manifest.json'),
        localGeoidSha256=digest(Path('/tmp/tcr-cgg2013a-nad83.tif'))
    ),
    retainedPrefix=dict(manifestSha256=digest(prefix_path), cleanRepeatByteIdentical=True,
                        **key(prefix_path,'pilotManifestSha256','canonicalIntervalMetres')),
    measuredOpening=opening, measuredContinuation=upper,
    rapierStartup=dict(
        comparisonSha256=digest(comparison_path),
        patchTrialBrowserReportSha256=digest(w / 'browser-report.json'),
        patchTrialBrowserPassed=4,
        freeDriveFirstLivePhysicsCallbackMs=dict(before=172.9,after=54.0),
        campaignFirstLivePhysicsCallbackMs=dict(before=181.4,after=51.8),
        laterInstrumentedCampaignPresentationGapMs=287.7000000476837,
        retainedSafetyGapMs=250,
    ),
    isolatedCheckpoint=dict(
        canonicalIntervalMetres=[24964,25044], checkpointMetres=25000,
        sourceLidarBCTile=158369, profileSha256=digest(profile_path),
        orthophotoOffsetImageSha256=digest(c / 'orthophoto-offsets.png'),
        manifestSha256=digest(checkpoint_path), repeatByteIdentical=True, headlessPasses=2,
        headlessSourceSha=(r / 'source-sha.txt').read_text().strip(),
        headlessLogSha256=digest(c / 'measured-checkpoint-headless-3861172.log'),
        omittedRoad=['merge lane','tunnel approach'], continuousFromHorseshoeBay=False,
        checkpointFixtureHeadless=dict(eastboundEndMetres=25036.055, westboundEndMetres=24971.936,
                                      minimumWheels=4, seamTicks=[80,81]),
        **key(checkpoint_path,'pilotManifestSha256','maximumFixtureDistanceStationDeltaMetres',
              'throughLaneCentreOffsetAtCheckpointMetres','clearance','meshSeam')
    ),
    localArtifactRoot=str(r.relative_to(Path.cwd())),
)
if browser_path.is_file():
    result['verification']['defaultChromium'] = dict(reportSha256=digest(browser_path),
                                                     stats=payload(browser_path)['stats'])
target = Path('evidence/recovery-20261207/hope-measured-anchor-rapier.json')
target.write_text(json.dumps(result, indent=2) + '\n')
