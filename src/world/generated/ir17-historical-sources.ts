/** Exact clean own-source export identities, v3–14. Actual support receipt
 * endpoints v3-first/v12-before are byte-identical early; v12-after/v14-last
 * byte-identical to published own-v15/v16. All relevant intermediate source
 * profile changes independently checked; see tests/fixtures/ir17-pose/README.md.
 * Integer version alone does not identify a source (v12 changed in-place). */
export type Ir17HistoricalOrigin = 'early' | 'own';
export const IR17_HISTORICAL_GROUPS = [
  { version: 3, origin: 'early', revisions: [
    '1a85de78da20bb52b7a2c6b5aa89f08572898a0b',
    '99c4e6f099c9972c1a575d023e294cfc33e32fee',
    '02d496b2d1de89272807f37935af6904562c551c',
    '6c984f418b66b6ebfc8d329547dc43a412906b31',
    'f7a6648267fc233be64a25279d8f7b42f5ca6528',
    'e583c8b5460b861eb907c643f0c8b93654d847c4',
    'ee7f5fcfd8f9020d8c9b43bbfe47431e18d95161',
    '13016de8c829ace78752baf2f5ffe7a58b0e0ed8',
    'e047c3fa2053855825b29ba957c405cfaf4994c8',
    '71fefeeb4bb7bc77ac1c1f875c85e9aa13800c71',
    'd7a9d07dec3efbe3ddc286176d35ddbacb188f32',
  ] },
  { version: 4, origin: 'early', revisions: [
    '3506a032e924208c3e46a43ae11b5f28059c15bd',
    'efb2eebd8d595f1104309da63cace268dd0d190f',
    '576d7aef734fe6d83f5ef66a7912d1efc9b63ec0',
  ] },
  { version: 5, origin: 'early', revisions: [
    '28c3a138021c72a8855bfbe2e8c0e1a0bbbdb191',
  ] },
  { version: 6, origin: 'early', revisions: [
    '076594770a39d9d1b871556e5e397bf07469f618',
    'd101f6c595db149cc528dbcb21e34a70bee7d927',
  ] },
  { version: 7, origin: 'early', revisions: [
    'b601b388bca9aea0813b7e3276cbeaa4d518b75d',
  ] },
  { version: 8, origin: 'early', revisions: [
    'd367822648f9679ce6bb3525d0d52aa8cc1cb243',
    '637406ba57db030858ddffce771ac8d878c4b256',
  ] },
  { version: 9, origin: 'early', revisions: [
    '50eb2d3dcd32549064c8d3af51a39931fa671a08',
    '157c5355cf948f895342e63de0203bce322da67f',
    '1677819c9b1c20bb0ffb19a1bf9a3f7d493d9108',
    'e572b46447b1d16c5d1cedb2563ede176745b28e',
    '6ec39478c31975c021df9b56d5c6d7dfa47c5210',
    '0e959af9081d942cf986b2e5881976ae4e6c9dae',
    '7a78f8c2df71f0988f3d9318706179790d0ddb0b',
    'f8f9a0cc6406b9c7bf7d0a83b43adeb6cfd56209',
    'b4946d8ff5d3765ea7694fdbaefba69edeb69197',
    '7624bf4d46482cc434de4bd82d6ce1d66f359bda',
    '2b447bd44e1be8baf794a7afd723c1d759dfe22d',
    'b23d1edab8be1c2e75b3eda0848c5bd9a956eba1',
    '8cee9edf82fbd877df5d7e8611e5279292594702',
  ] },
  { version: 10, origin: 'early', revisions: [
    '7a4cf1d27771f3eee0aa9d60b6d0bc56ecfbe568',
    '7ac281eb57766301594fd3c0bf767077acb2f33c',
    '8eded12732f7795e8646ef87fdaa4e351d112ef1',
  ] },
  { version: 11, origin: 'early', revisions: [
    '58c25bf26eea7372db545ce2ebc9062ff306fe5c',
    '4a21d6bdf3db5592632b5712dff56b3716c74595',
    '45caff682f3b1515148073382c36e2545db457f3',
    'f0aeae10498bf0d796cd46342e06efa6f833e9ba',
    '2b66f28ff8de2cc75f0d084bda05dad43523913c',
    '8ae9717d0e7132c70ae85c74cb0bcb96476ea0d0',
    'eaaa3a18190dd97b1f6661a1099fed0488b7a7e9',
    '6b3fbcbc7e96a39a309a72e3608ccba557bfa673',
  ] },
  { version: 12, origin: 'early', revisions: [
    '8ac93fa20abf7581e8505d66d57407831c361b9d',
  ] },
  { version: 12, origin: 'own', revisions: [
    '4b501f2f67da232afaca15c321a5a3e2442be284',
  ] },
  { version: 13, origin: 'own', revisions: [
    '186aadde681a81f1fe075ac07c82e68dbe1fb3cc',
    'e27e95437cb1901d4000a56b7be61841de02bfd0',
    'b2ce1749c1d29555bb2e27d0da5960398cb72e87',
    'bf642aa026f86ed7ece9c8de359a261bf562bfe2',
    '378c85531944cb57b7b80a82c80590d31d9e1e3e',
    'ebf0712eb444360cde6997a547b80eceb9208059',
    'a560565a186c5934816e21be825293c9c2a2c875',
    'c5abf06ffbb12912985bb6b996c2633015853615',
    'acf6a382f0dcbd654ff98a7b25920a6fea6893e3',
    '51dc2d96d806f35f519b914700050ee01ec1c79a',
  ] },
  { version: 14, origin: 'own', revisions: [
    'c82c80fbfe83dfbf201a48691cf52353b3d1012c',
    '4b5d5d2f96f23532facba5743cef14cac050e5d6',
  ] },
] as const;

const identities = new Map<string,{version:number;origin:Ir17HistoricalOrigin}>();
for(const group of IR17_HISTORICAL_GROUPS)for(const revision of group.revisions)identities.set(revision,{version:group.version,origin:group.origin});
export function isHistoricalIr17Version(version:number|undefined):boolean{return version!==undefined&&Number.isInteger(version)&&version>=3&&version<=14;}
export function historicalIr17Origin(version:number|undefined,revision:string|undefined):Ir17HistoricalOrigin|undefined{
  if(!revision)return;
  const identity=identities.get(revision);return identity&&identity.version===version?identity.origin:undefined;
}

/** Exact provenance is mandatory for affected v3–14 imports; version alone
 * is not a source identity. 'usable' comes from the actual local receipt. */
export function historicalIr17Policy(version:number|undefined,revision:string|undefined,affected:boolean,usable:boolean):'ignore'|'unaffected'|'migrate'|'unresolved'{
 if(!isHistoricalIr17Version(version))return 'ignore';
 if(!affected)return 'unaffected';
 return historicalIr17Origin(version,revision)&&usable?'migrate':'unresolved';
}
