// World distance is reduced modulo 4096 before this periodic field.
// Each harmonic makes an integer number of turns across a cell.
export const cloudField=`
float p6Deck(vec2 metres){
 vec2 q=metres*.00153398078788564;
 float w=sin(2.*q.x+3.*q.y)+.48*sin(5.*q.y-q.x);
 float p=sin(3.*q.x+w)+.77*cos(4.*q.y-w)+.46*sin(9.*q.x-7.*q.y+w);
 return smoothstep(-.49,1.21,p+.22*sin(19.*q.y+11.*q.x+2.*w));
}
`
export function deckHeight(overcast:number,cold:boolean){
 return (cold?1190:1500)-Math.min(1,Math.max(0,overcast))*750
}
