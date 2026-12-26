/**
 * Lettering made of thin strips, for plates, badges and police cars. Every letter is drawn from straight strokes on a
 * grid three wide and four high; no typeface is copied.
 */
type Stroke=readonly [x1:number,y1:number,x2:number,y2:number];
const S=(text:string):Stroke[]=>text.split(' ').map(s=>[+s[0]!,+s[1]!,+s[2]!,+s[3]!]);
// Two digits a point, x (0 to 2) then y (0 to 4).
const LETTERS:Record<string,Stroke[]>={
 // Aca shield with two interlocking peaks. Shared by the airframe, doors and panniers.
 '*':S('0401 0110 1021 2124 2404 0213 1322 0112 1221'),
 A:S('0003 0314 1423 2320 0222'),B:S('0004 0414 1423 2312 0212 1221 2110 1000'),C:S('2404 0400 0020'),D:S('0004 0414 1423 2321 2110 1000'),E:S('2404 0400 0020 0212'),F:S('2404 0400 0212'),
 G:S('2404 0400 0020 2022 2212'),H:S('0004 2024 0222'),I:S('1014'),J:S('2420 2000 0001'),K:S('0004 0224 0220'),L:S('0400 0020'),M:S('0004 0412 1224 2420'),N:S('0004 0420 2024'),O:S('0004 0424 2420 2000'),
 P:S('0004 0424 2422 2202'),Q:S('0004 0424 2420 2000 1120'),R:S('0004 0424 2422 2202 1220'),S:S('2404 0402 0222 2220 2000'),T:S('0424 1410'),U:S('0400 0020 2024'),V:S('0410 1024'),W:S('0400 0012 1220 2024'),X:S('0024 0420'),Y:S('0412 2412 1210'),Z:S('0424 2400 0020'),
 0:S('0004 0424 2420 2000 0024'),1:S('0314 1410'),2:S('0424 2422 2202 0200 0020'),3:S('0424 2420 2000 0222'),4:S('0402 0222 2420'),5:S('2404 0402 0222 2220 2000'),6:S('2404 0400 0020 2022 2202'),7:S('0424 2410'),8:S('0004 0424 2420 2000 0222'),9:S('2220 2404 0402 0222 2422 2000'),'-':S('0222'),
};
/** Strips of a word `height` high, starting at the left end of its base line: corners in the order of a walk round each. */
export function lettering(word:string,height:number,weight=.16):{quads:(readonly [number,number])[][];width:number}{
 const unit=height/4,line=weight*height,step=unit*2*.86,quads:(readonly [number,number])[][]=[];let x=line/2;
 for(const letter of word){
  if(letter===' '){x+=step*.9;continue;}
  const narrow=letter==='I'||letter==='1';
  for(const [a,b,c,d] of LETTERS[letter]??[]){
   const from=[x+(narrow?(a-1)*step/2:a*step/2),b*unit] as const,to=[x+(narrow?(c-1)*step/2:c*step/2),d*unit] as const,length=Math.hypot(to[0]-from[0],to[1]-from[1]),ux=(to[0]-from[0])/length*line/2,uy=(to[1]-from[1])/length*line/2;
   quads.push([[from[0]-ux-uy,from[1]-uy+ux],[to[0]+ux-uy,to[1]+uy+ux],[to[0]+ux+uy,to[1]+uy-ux],[from[0]-ux+uy,from[1]-uy-ux]]);
  }
  x+=(narrow?0:step)+line*2.1;
 }
 return{quads,width:x-line*1.6};
}
