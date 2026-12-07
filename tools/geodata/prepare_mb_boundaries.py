#!/usr/bin/env python3
"""Resolve ArcGIS GeoJSON ring conversion against original Esri polygon semantics.

The service's GeoJSON exporter emits some inner rings as additional outer shells.
Native Esri JSON explicitly identifies them by opposite winding. Preserve both
unmodified responses and record every topological conversion before extraction.
"""
import gzip, hashlib, io, json, math, urllib.parse, urllib.request
import shapely
from shapely.geometry import Polygon, MultiPolygon, shape, mapping
from shapely.ops import transform
from pyproj import Transformer
from acquire_mb_boundaries import ROOT, SERVICE
from structure_requests import encode

def convert_rings(rings):
    outers=[];holes=[]
    for ring in rings:
        if len(ring)<4 or ring[0]!=ring[-1]:raise ValueError('Invalid Esri source ring closure')
        x0,y0=ring[0]
        signed=math.fsum((a[0]-x0)*(b[1]-y0)-(b[0]-x0)*(a[1]-y0) for a,b in zip(ring,ring[1:]))/2
        if signed==0:raise ValueError('Zero-area source ring needs explicit reconciliation')
        (outers if signed<0 else holes).append(ring)
    assigned=[[] for _ in outers]
    for ring in holes:
        point=Polygon(ring).representative_point();parents=[i for i,r in enumerate(outers) if Polygon(r).covers(point)]
        if not parents:raise ValueError('Esri hole has no enclosing clockwise outer ring')
        assigned[min(parents,key=lambda i:Polygon(outers[i]).area)].append(ring)
    polygons=[Polygon(ring,inner) for ring,inner in zip(outers,assigned)]
    result=MultiPolygon(polygons) if len(polygons)>1 else polygons[0]
    reason=None
    if not result.is_valid:
        reason=shapely.is_valid_reason(result);valid=shapely.make_valid(result,method='linework')
        if valid.geom_type not in ['Polygon','MultiPolygon'] or abs(valid.area-result.area)>1e-10:
            raise ValueError('Source polygon requires a nontrivial topology repair')
        result=valid
    return result,reason

def gzip_write(path,raw):
    buffer=io.BytesIO()
    with gzip.GzipFile(fileobj=buffer,filename='',mode='wb',mtime=0,compresslevel=9) as output:output.write(raw)
    path.write_bytes(buffer.getvalue())

def main():
    url=SERVICE+'/query?'+urllib.parse.urlencode({'f':'json','where':'1=1','outFields':'*','returnGeometry':'true','outSR':'4617','resultRecordCount':'2000','orderByFields':'OBJECTID'})
    source=ROOT/'assets/geodata/mb-municipal-boundaries-native-source.json.gz'
    if source.exists():raw=gzip.decompress(source.read_bytes())
    else:
        cache=ROOT.parent/'transcanada-geodata-cache/mb-municipal-boundaries-esri.json'
        if cache.exists():raw=cache.read_bytes()
        else:
            with urllib.request.urlopen(url,timeout=60) as response:raw=response.read()
        gzip_write(source,raw)
    native=json.loads(raw);original_bytes=(ROOT/'assets/geodata/mb-municipal-boundaries-source.geojson.gz').read_bytes();original=json.loads(gzip.decompress(original_bytes));originals={f['properties']['OBJECTID']:f for f in original['features']}
    if len(native.get('features',[]))!=len(originals) or native.get('exceededTransferLimit'):raise ValueError('Native municipality records differ from acquired GeoJSON snapshot')
    projection=Transformer.from_crs(4617,3979,always_xy=True);features=[];findings=[]
    for feature in native['features']:
        properties=feature['attributes'];oid=properties['OBJECTID'];before=shape(originals[oid]['geometry']);after,reason=convert_rings(feature['geometry']['rings'])
        if properties!=originals[oid]['properties']:raise ValueError('Native municipal attributes differ from acquired GeoJSON snapshot')
        if not before.is_valid or reason:
            findings.append({'sourceObjectId':oid,'name':properties['MUNI_NAME'],'geojsonProblem':shapely.is_valid_reason(before),'nativeRingNormalization':reason,'geojsonProjectedAreaSquareMetres':transform(projection.transform,before).area,'nativeSemanticProjectedAreaSquareMetres':transform(projection.transform,after).area,'geometryValidAfter':after.is_valid,'sourceCoordinatesNotMoved':True})
        elif not before.equals(after):raise ValueError('Native winding unexpectedly changed a valid source polygon')
        features.append({'type':'Feature','properties':properties,'geometry':mapping(after)})
    output=ROOT/'assets/geodata/mb-municipal-boundaries-valid.geojson.gz';content=encode({'type':'FeatureCollection','crs':{'type':'name','properties':{'name':'EPSG:4617'}},'features':features});gzip_write(output,content)
    audit={'schemaVersion':1,'findingId':'GIS-004','status':'REPAIRED_SOURCE_FORMAT_INTERPRETATION','problem':'The ArcGIS GeoJSON response classifies some native counterclockwise hole rings as extra polygon shells. Other source rings self-touch at vertices.','sourceNativeURL':url,'sourceNativePath':str(source.relative_to(ROOT)),'sourceNativeSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'sourceNativeContentSha256':hashlib.sha256(raw).hexdigest(),'sourceGeojsonSha256':hashlib.sha256(original_bytes).hexdigest(),'derivedPath':str(output.relative_to(ROOT)),'derivedSha256':hashlib.sha256(output.read_bytes()).hexdigest(),'derivedContentSha256':hashlib.sha256(content).hexdigest(),'method':'Group native clockwise exterior rings and counterclockwise holes by containment according to the Esri geometry specification. Normalize remaining vertex self-touches with GEOS linework only if area changes less than 1e-10 square degrees. Reject invalid or materially changed native polygons. Never buffer, simplify, or shift source coordinates.','geometrySpecification':'https://developers.arcgis.com/documentation/common-data-types/geometry-objects.htm','featureCount':len(features),'allDerivedGeometriesValid':all(shape(f['geometry']).is_valid for f in features),'findings':findings,'fullTownPlayable':False}
    (ROOT/'assets/geodata/mb-boundary-topology-audit.json').write_bytes(encode(audit));print('Verified native Esri ring semantics:',len(features),'valid polygons;',len(findings),'source export/topology findings',flush=True)

if __name__=='__main__':main()
