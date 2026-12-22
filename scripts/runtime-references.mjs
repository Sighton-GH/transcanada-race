/** Navigation/source links are not runtime assets. The CSP and live browser request audit add enforcement. */
export function externalRuntimeReferences(source){
 // A canonical address names the page itself; the browser never loads it.
 const text=source.replace(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi,'');
 const matches=[];
 const patterns=[
  /<(?:script|img|link|audio|video|iframe|source|track|object|embed)\b[^>]*\b(?:src|href|data)=["'](https?:\/\/[^"']+)/gi,
  /(?:url\(|@import\s+)["']?(https?:\/\/[^\s"')]+)/gi,
  /(?:fetch|import|importScripts|Worker|SharedWorker|WebSocket)\s*\(\s*["'](https?:\/\/[^"']+)/g,
 ];
 for(const pattern of patterns)for(const match of text.matchAll(pattern))matches.push(match[1]);
 return [...new Set(matches)];
}
