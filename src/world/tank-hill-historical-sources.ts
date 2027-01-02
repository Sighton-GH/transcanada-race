import {TANK_HILL_KNOWN_PRE_REVISIONS} from './generated/tank-hill-pre-revisions';
/** Exact own V9 historical source identity, not a geometry-version alias.
 * These three complete clean checkouts independently streamed the same
 * prior native four-tile terrain/road/shoulder and full obstruction data. */
const measuredRevisions=['e1c9185c4619b16c0b46c9059da9fca11ee487bc','196c563d0684ee4d8564992fb25508f49214ff63','837c8ea33dd043e170afd9abc421017bc386cd15'] as const;
const treeIdenticalRevisions=['c4b674ec43cfddd59da7ac0002b6b051d8cc2861'] as const;
const staticEndpointParityRevisions=['ba7d04962cbae76f812ae5928e7ec31683b3a134','a43b6bed65ec7df83b8ee463777731326c0762f9','a0da487be5e0dca6fe9feaeaf2b133fe4561ded5','8f6f292dbe4f06cc86b3d307ddb7b57a6cd96833','8eb8766a9395c618decdaa6e5c7e657fee5d7e8e','a5592e761f1949f83eb1b3eb23f19e7cdeaca6f8','9fd3dc15571704468778301d51e0963576e59fe4'] as const;
// Explicit post-measurement source commits: entire world and assets trees
// remain byte-identical to measured837c8ea; reviewed individual game/UI/
// renderer/replay/audio-only diffs, none changes geometry preparation.
const staticUnchangedGeometryRevisions=['7aa92027a89422dd74dc4576eaba2ae96f27c6b1','6dff1c6afe697a2443a66d90bf3fbe3cb878a032','f6aeab2b674f60762fd12793af2b0f64d0d56696','108cede573e8748008cbb1202a2c58d7e3c0f356','3ec277ffdf55af14f331fb1ca18d9f7107ce2938','8b4eb47a69cba23a9d337560219ee5014cfdad9b','3cafdddbbff12e213aa198f4126004fd32fcc6f9','dcb6fde63b72d19fe54580452aead4d5511fc617','dc849241b6888f282f50ef848df1daea566bcb56','5496cd526750fa26d087088f3c2f0b6d5a6583ea','b8d68e5095b635ae4d5c77494a38810b9f5c6331','049c840dde8eb07d7ee0b2c4aefd8c3a30ee6efc','2eb41adad05c1d0751f0dd771fb5bd04f053527a','09dc7e8144fd5dc5128b08d1f56fd90f880f1ae6','9443803f7e35abfa3302e78ea1912748da94258a'] as const;
// Exact generated roadside profile deletion is 46.6–46.8km, disjoint
// from Tank Hill's 120km native support; published asset bytes unchanged.
const staticDisjointRoadsideRevisions=['65d891adf66443b3b1820756b2bbb87e9775cd28'] as const;
// Subsequent exact own424 published sequence: entire world/assets unchanged
// from own417. Individual changes affect map UI, replay audio/camera/tests.
const staticPostRoadsideRevisions=['5b08ef9190a1c95010a69f177a331573d3195b2d','f07e3828770918a26cdc4226aa7381d2d14e6a1f','15babcaa4f25392c56f80315ff75c8c01161649e','363ad6b4199c7f15bff72f0405bbf47ec2f04521','290bc70f5f30435076d9a73c9916b8b53627e0b1','87e3bca10de8af56ebf246c16ed7e8cff68788f1','b9180401705ea69345d8730659a428b642c0ba9c','abb30ce78e345a4cec8d945300d7c141f895a86a','528f3c823ac37c09374d5f1bd975c73aeb325fab','081cc3be3bc7c539bf0f033de10d9b0d80dde361'] as const;
// Schkam source bank is limited to s3.8–5.1km and one water body (5
// of1224, z−80km; index influence <=2.5km). Tank native z+13km is
// disjoint, and all other packed water records remain byte-identical.
const staticDisjointSchkamRevisions=['70cba9a7c24e498eac8378cec6c3d5d807dc70cf'] as const;
// Exact named post-Schkam revisions: src/world and assets tree identities unchanged,
// only game replay water-contact, disposal, renderer preparation, and tests changed.
const staticPostSchkamRevisions=['f4eaaffd9dcbe093e699ba649f2d76d8e0386fae','cb5380fa05b6e9bc96c5c0fcaf4a185606caf39a','166c77e67d8cf66318e028a859c5fc4d5870d357','38318c977d01a05147567433e12d52253c970814','cb4db0f5ce2281da162eeef8fc5ba7c5368aa2ae'] as const;
export const TANK_HILL_OWN_PRIOR_SOURCE={
 geometryVersion:17,
 joinedRouteSha256:'c90498795fb40f5c1e07217ebcf7716f4751850f4e7c842ce19c9de42271aa2e',
 nativePackageSha256:'7a93ebd7e113db98074206b69e2934c02b331486d3ddf30fcdd749134468b155',
 fullSupportSha256:'1f98776a4e522c10a92e7b03f4d43efc04099d4bb9fc2ab71deef3d2fe0b4d68',
 fullObstructionSha256:'fadedd5a43dce3154aa71af8ba676b4087b17c5f5f03c00cd4d332ca0baeb2f6',
 measuredRevisions,treeIdenticalRevisions,staticEndpointParityRevisions,staticUnchangedGeometryRevisions,staticDisjointRoadsideRevisions,staticPostRoadsideRevisions,staticDisjointSchkamRevisions,staticPostSchkamRevisions,
 revisions:[...measuredRevisions,...treeIdenticalRevisions,...staticEndpointParityRevisions,...staticUnchangedGeometryRevisions,...staticDisjointRoadsideRevisions,...staticPostRoadsideRevisions,...staticDisjointSchkamRevisions,...staticPostSchkamRevisions]
} as const;
const sources=new Set<string>(TANK_HILL_OWN_PRIOR_SOURCE.revisions);
// Admission is narrower than exclusion: every exact pre-model ancestor
// contradicts a corrected marker, but only measured support families migrate.
const knownPre=new Set<string>([...TANK_HILL_KNOWN_PRE_REVISIONS,...sources]);
/** Called on ORIGINAL identity, before route hash normalization or retag.
 * Corrected-source selection belongs to the branch-specific dispatcher. */
export function isPriorOwnTankHillSource(version:number|undefined,revision:string|undefined,originalRouteHash:string):boolean{
 return version===TANK_HILL_OWN_PRIOR_SOURCE.geometryVersion&&revision!==undefined&&sources.has(revision)&&originalRouteHash===TANK_HILL_OWN_PRIOR_SOURCE.joinedRouteSha256;
}

/** Exact corrected expanded native support receipt. Unlike sourceRevision
 * this validated geometry identity exists in clean, dirty and dev builds. */
export const TANK_HILL_OWN_CORRECTED_SUPPORT_SHA256='dc894fc3bb529c1777da64b42ef64653c30f667b0f20115fc5efe6ce136459d2';
export function ownTankHillSourceState(version:number|undefined,revision:string|undefined,originalRouteHash:string,marker?:string):'prior'|'corrected'|'unknown'{
 if(marker===undefined&&isPriorOwnTankHillSource(version,revision,originalRouteHash))return 'prior';
 if(version===18&&marker===TANK_HILL_OWN_CORRECTED_SUPPORT_SHA256&&originalRouteHash===TANK_HILL_OWN_PRIOR_SOURCE.joinedRouteSha256&&!(revision&&knownPre.has(revision)))return 'corrected';
 return 'unknown';
}
