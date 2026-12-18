import base64,hashlib,json,re
from pathlib import Path

def pointer(name):
    return Path(Path('/tmp',name+'.path').read_text().strip())

def load(f):
    return json.loads(f.read_bytes())

def sha(f):
    return hashlib.sha256(f.read_bytes()).hexdigest()

def iterate_dicts(value):
    if isinstance(value,dict):
        yield value
        for val in value.values(): yield from iterate_dicts(val)
    elif isinstance(value,list):
        for val in value: yield from iterate_dicts(val)

q,p=map(pointer,('tcr-hope-next-main','tcr-hope-source-span-verify'))
file=Path('evidence/recovery-20261207/hope-tile-local-coordinates.json')
e=load(file)
prior=load(q/'hosted-browser-report.json')
stalls=[]
for role,filename in [('freeDrive','hosted-final-observed-state.json'),('raceGrid','hosted-final-race-grid-state.json')]:
    rows=[row for row in iterate_dicts(load(q/filename)) if row.get('lastStall')]
    peak=rows[-1]
    stalls.append(dict(case=role,simulationSeconds=peak['simulationSeconds'],presentationGap=peak['lastStall']))
e['integratedVerification']['hostedChromium']={
    'runId':48638369889,'buildHash':'f28b8ac0478ab485695566dd5ccd22f5868bd0a82badba20af7290d6b723c2fc',
    'reportSha256':sha(q/'hosted-browser-report.json'),
    'stats':prior['stats'],'conclusion':'FAIL','observedStalls':stalls,
}
build=load(p/'dist/build-manifest.json')
checks={
    'cleanSourceSha':build['sourceSha'],'buildHash':build['buildHash'],'buildManifestSha256':sha(p/'dist/build-manifest.json'),
    'geodataPassed':200,'geodataLogSha256':sha(p/'geodata.log'),'vitestPassed':698,'vitestSkipped':33,
    'typecheck':'PASS','lint':'PASS','staticBudget':'PASS','requirementsIntegrity':'PASS',
    'verifyLogSha256':sha(p/'verify.log'),
    'localArtifactRoot':str(p.relative_to(Path.cwd())),
}
if (p/'browser.json').is_file():
    report=load(p/'browser.json')
    failures=[]
    for item in iterate_dicts(report):
        if item.get('status')!='failed': continue
        states=[json.loads(base64.b64decode(a['body'])) for a in item.get('attachments',[])
                if a['name'] in ('final-observed-state','final-race-grid-state') and 'body' in a]
        stopped=[row for state in states for row in iterate_dicts(state) if row.get('lastStall')]
        diagnostics=stopped[-1] if stopped else {}
        failures.append(dict(presentationGap=diagnostics.get('lastStall'),simulationSeconds=diagnostics.get('simulationSeconds'),
                             error=re.sub('\x1b\\[[0-9;]*m','',item['error']['message']).splitlines()[0]))
    checks['chromium']=dict(reportSha256=sha(p/'browser.json'),stats=report['stats'],failures=failures)
if (p/'ci-result.json').is_file():
    report=load(p/'ci-result.json')
    checks['hostedCi']={key:report[key] for key in ('headSha','status','conclusion','url')}
checks['checkpointVerifierRejectsWrongSourceIdentity']=True
e['hopeNationalSourceJoin']['fullVerification']=checks
file.write_text(json.dumps(e,indent=2)+'\n')
r=pointer('tcr-hope-metro-earliest')
d=pointer('tcr-hope-roadbed-earliest')
file=Path('evidence/recovery-20261207/hope-measured-anchor-rapier.json')
e=load(file)
trial=e['measuredContinuation']['earliestGapTrial']
metro=load(r/'relative-metro-manifest.json')
trial['metroVancouverComparison']={
    'sourceManifestSha256':sha(r/'relative-metro-manifest.json'),
    'strictRelativeComparisonSha256':sha(r/'three-survey-cross-sections.json'),
    'unclassifiedRelativeComparisonSha256':sha(r/'three-survey-cross-sections-unclassified.json'),
    'sourceLabel':'Metro Vancouver West Vancouver Classified LiDAR 2022',
    'catalogue':metro['catalogue'],'licence':metro['licence'],
    'heightDatum':metro['nativeHeightDatum'],'usedOnlyRelativeHeights':True,
    'members':metro['members'],'retainedReturns':metro['retainedPoints'],'newRangeBytes':metro['newRangeBytes'],
    'coverageMetres':metro['intervalMetres'],'halfWidthMetres':metro['halfWidthMetres'],
    'newRepeatedLowerBankSections':[],
    'supplementalClassZeroReconfirmsOnePreviouslyObservedPavementBandMetres':[11592,11594],
    'unresolvedCrestAndToe':True,'localArtifactRoot':str(r.relative_to(Path.cwd())),
}
bed=load(d/'report.json')
trial['districtBareEarthCatalogueScout']={
    'catalogue':'https://mapping.westvancouver.ca/OD/dbo_OPENDATA_FILES_view.php?editid1=9',
    'licence':'https://mapping.westvancouver.ca/OD/Open_Government_License_West_Vancouver-final.pdf',
    'reportedHorizontalCrs':'EPSG:26910','reportedVerticalDatum':'CGVD28',
    'downloaded':False,'catalogueListHttpStatus':403,
    'scope':'Published independent source lead; no local coverage or returns verified.',
}
trial['existingRetainingFillProbe']={
    'reportSha256':sha(d/'report.json'),
    'latestPassingSpanMetres':[11566,11582],'latestPassingGeometry':bed['results'][1],
    'firstRejectedSpanMetres':[11566,11586],'longestSampledSpanMetres':[11566,11598],
    'rejectedRequiredExtrusionMetres':[3.72,4.23],
    'methodMaximumExtrusionMetres':3,
    'estimatedGeometryOnly':True,'collisionVerified':False,
    'localArtifactRoot':str(d.relative_to(Path.cwd())),
}
file.write_text(json.dumps(e,indent=2)+'\n')
