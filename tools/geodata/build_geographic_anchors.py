#!/usr/bin/env python3
"""Bind narrative and world markers to actual named canonical-source vertices."""
import argparse, bisect, collections, gzip, hashlib, json, math
from pyproj import Transformer
from audit_national import BRIDGE_IDS
from structure_requests import ROOT, GEO, candidate, encode, groups

CHAPTER_IDS=['pacific-launch','canyon-run','continental-divide','out-of-mountains','redline','prairie-pursuit','canadian-shield','into-night','capital-run','autoroute','atlantic-pursuit','final-escape']

def build(data,digest,sources):
    points=data['points'];sections=data['sourceSections'];length=points[-1][2];transformer=Transformer.from_crs(4617,4326,always_xy=True)
    def coordinate(vertex):
        p=points[vertex];lon,lat=transformer.transform(*p[:2]);return {'sourceLongitude':p[0],'sourceLatitude':p[1],'longitude':lon,'latitude':lat,'chainageMetres':p[2],'sourceVertex':vertex,'verticalSurfaceVerified':False}
    def record(section,reason,vertex=None):
        result=coordinate(section['startVertex'] if vertex is None else vertex)
        result.update(sourceId=section['sourceId'],province=section['province'],sourceAccuracyMetres=section['sourceAccuracyMetres'],basis=reason)
        return result
    def named(name,province):
        matches=[s for s in sections if s['province']==province and name in [sources[s['sourceId']].get('L_PLACENAM'),sources[s['sourceId']].get('R_PLACENAM')]]
        if not matches:raise ValueError('Required named chapter place absent from selected branch: '+name)
        return record(matches[0],{'type':'official-source-place-name','field':'L_PLACENAM or R_PLACENAM','value':name,'meaning':'Narrative begins at the first canonical source section bearing this name; not a surveyed municipal/physiographic boundary.'})
    def province(code):
        section=next(s for s in sections if s['province']==code)
        return record(section,{'type':'first-source-province-section','province':code,'meaning':'Canonical source-edition boundary; seam reconciliation evidence applies. This is not a new cadastral boundary survey.'})
    bridge_sections=[s for s in sections if s['sourceId'] in BRIDGE_IDS];bridge_first=min(bridge_sections,key=lambda s:s['startChainage']);bridge_last=max(bridge_sections,key=lambda s:s['endChainage'])
    chapter_anchors=[record(sections[0],{'type':'canonical-start','value':'Horseshoe Bay source route start'}),named('Yale','bc'),province('ab'),named('Rocky View County','ab'),province('sk'),province('mb'),province('on'),named('City of Thunder Bay','on'),named('City of Ottawa','on'),province('qc'),province('nb'),record(bridge_last,{'type':'source-structure-exit','value':'Confederation Bridge PEI source endpoint','meaning':'Final chapter begins after both bridge source parts, not at the provincial boundary within the bridge.'},bridge_last['endVertex'])]
    chapters=[]
    for ix,(chapter_id,anchor) in enumerate(zip(CHAPTER_IDS,chapter_anchors)):
        end=chapter_anchors[ix+1]['chainageMetres'] if ix+1<len(chapter_anchors) else length
        if end<=anchor['chainageMetres']:raise ValueError('Geographic chapters overlap or are out of narrative order')
        chapters.append({'id':chapter_id,'startChainage':anchor['chainageMetres'],'endChainage':end,'anchor':anchor,'sourceLocationValidated':True,'gameplayPlacementVerified':False,'recoverySurfaceVerified':False})
    provinces=[]
    for code in ['bc','ab','sk','mb','on','qc','nb','pe']:
        candidates=[s for s in sections if s['province']==code]
        provinces.append({'province':code,'startChainage':candidates[0]['startChainage'],'endChainage':candidates[-1]['endChainage'],'entrance':province(code)})
    structures=[]
    for structure in groups(data):
        structures.append({key:value for key,value in structure.items() if key not in ['startVertex','endVertex']}|{'entrance':coordinate(structure['startVertex']),'exit':coordinate(structure['endVertex']),'roadSurfaceVerified':False,'collisionVerified':False})
    settlements={}
    for section in sections:
        for side in ['L_PLACENAM','R_PLACENAM']:
            name=sources[section['sourceId']].get(side)
            if not name or name in ['None','Unknown']:continue
            key=(section['province'],name)
            if key not in settlements:settlements[key]={'province':key[0],'sourceName':name,'entrance':record(section,{'type':'official-source-place-name','field':side,'value':name}),'firstChainageMetres':section['startChainage'],'lastChainageMetres':section['endChainage'],'sourceIds':set(),'officialBoundaryValidated':False,'fullTownPlayable':False,'publicAccessVerified':False,'servicePresenceVerified':False}
            settlement=settlements[key];settlement['lastChainageMetres']=max(settlement['lastChainageMetres'],section['endChainage']);settlement['sourceIds'].add(section['sourceId'])
    for settlement in settlements.values():settlement['sourceIds']=sorted(settlement['sourceIds'])
    endpoint=record(sections[-1],{'type':'canonical-source-endpoint','value':'Highway1 on PEI beyond the complete Confederation Bridge source geometry'},len(points)-1)
    # Deliberately an authored local envelope, with no real airfield identity,
    # access or security information. No land feasibility is implied by it.
    local_corners=[[300,100],[1800,100],[1800,900],[300,900],[300,100]];corners=[]
    for east,north in local_corners:
        lon,lat,_=GEO.fwd(points[-1][0],points[-1][1],math.degrees(math.atan2(east,north)),math.hypot(east,north));corners.append([lon,lat])
    finale={'kind':'fictional-airfield-authoring-envelope','realAirfield':False,'origin':endpoint,'localAxes':'east/north metres from the real canonical endpoint','localCornersMetres':local_corners,'sourceDatumGeographicEnvelope':{'type':'Polygon','coordinates':[corners]},'geographicCRS':'EPSG:4617','realAccessRouteInferred':False,'landUseTerrainBuildingsClearanceVerified':False,'connectorRoadAuthored':False,'collisionReady':False,'productionReady':False,'uncertainty':'A candidate design envelope east/north of the actual PEI endpoint only. Terrain, water, buildings and seamless fictional connecting geometry must be inspected before adoption; no real airport or surveyed runway is represented.'}
    return {'schemaVersion':1,'kind':'source-derived-campaign-geographic-anchors','candidateContentSha256':digest,'candidateVersion':data.get('candidateVersion'),'canonicalLengthMetres':length,'fullRouteComplete':False,'productionReady':False,'coordinateReferenceSystem':'WGS84 marker coordinates transformed from original EPSG:4617; explicit source coordinates and geodesic chainage retained','chapters':chapters,'provinceRegions':provinces,'structures':structures,'settlementCandidates':sorted(settlements.values(),key=lambda s:s['firstChainageMetres']),'officialServiceLocations':[],'officialServiceLocationsStatus':'Not acquired; settlement names do not establish any business, refuelling or service facility. Fictional moving support remains a separate authored system.','confederationBridge':{'entrance':coordinate(bridge_first['startVertex']),'exit':coordinate(bridge_last['endVertex']),'sourceIds':sorted(BRIDGE_IDS),'sourceHorizontalLengthMetres':sum(s['endChainage']-s['startChainage'] for s in bridge_sections),'publishedLengthMetres':12900,'endpointDefinitionReconciled':False},'canonicalEndpoint':endpoint,'fictionalFinaleCandidate':finale,'limitations':['Source-unknown lane direction and grade-separated junction verification remain open.','Province/municipality source labels provide narrative anchors, not precise ecological boundaries.','Official source road snapshots do not establish current road access, facility availability or finished geographic gameplay.']}

def validate(result,data,sources):
    if [chapter['id'] for chapter in result['chapters']]!=CHAPTER_IDS:raise ValueError('Missing required chapter identifiers')
    previous=0
    for chapter in result['chapters']:
        anchor=chapter['anchor'];vertex=data['points'][anchor['sourceVertex']]
        if chapter['startChainage']!=previous or anchor['chainageMetres']!=vertex[2] or vertex[:2]!=[anchor['sourceLongitude'],anchor['sourceLatitude']]:raise ValueError('Chapter anchor is not an actual contiguous canonical source vertex')
        source=sources.get(anchor['sourceId'])
        if source is None:raise ValueError('Chapter anchor lacks a real source record')
        basis=anchor['basis']
        if basis['type']=='official-source-place-name' and basis['value'] not in [source.get('L_PLACENAM'),source.get('R_PLACENAM')]:raise ValueError('Chapter location was relabelled')
        previous=chapter['endChainage']
    if previous!=data['points'][-1][2]:raise ValueError('Chapter coverage does not end at canonical endpoint')
    capital=next(c for c in result['chapters'] if c['id']=='capital-run')
    if capital['anchor']['basis']['value']!='City of Ottawa':raise ValueError('Capital chapter is not source-backed Ottawa')
    return {'chapterCount':len(result['chapters']),'chapterIdsValidated':True,'actualCanonicalVerticesValidated':True,'officialSourcePlaceNamesValidated':True,'continuousChapterIntervalsValidated':True,'distanceFractionAnchorsUsed':False,'canonicalEndAfterFullBridge':result['canonicalEndpoint']['chainageMetres']>result['confederationBridge']['exit']['chainageMetres'],'productionReady':False}

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--candidate-version',default='ottawa-v2');args=parser.parse_args();data,digest=candidate(args.candidate_version)
    source_data=json.loads(gzip.decompress((ROOT/'assets/geodata/national-tch-source.geojson.gz').read_bytes()));sources={f['properties']['sourceId']:f['properties'] for f in source_data['features']};result=build(data,digest,sources);audit=validate(result,data,sources)
    path=ROOT/'assets/geodata'/('national-geographic-anchors-'+args.candidate_version+'.json');content=encode(result);path.write_bytes(content)
    audit.update(candidateContentSha256=digest,anchorsContentSha256=hashlib.sha256(content).hexdigest(),anchorPath=str(path.relative_to(ROOT)),sourceDerivedStructureGroups=len(result['structures']),settlementCandidates=len(result['settlementCandidates']))
    (ROOT/'assets/geodata'/('national-anchor-audit-'+args.candidate_version+'.json')).write_bytes(encode(audit))
    print(json.dumps(audit,indent=2));print('Chapters',[(c['id'],round(c['startChainage'],3)) for c in result['chapters']])

if __name__=='__main__':main()
