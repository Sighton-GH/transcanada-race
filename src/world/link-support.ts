/** What holds a side road up over ground so far below it, with so much room beside it. */
export function supportFor(drop:number,room:number){
 if(drop<1.4)return 'grade';
 if(drop>=4.5)return 'deck';
 if(room>=drop*2.5)return 'grass';
 return room>=drop*1.35?'riprap':'wall';
}
/** A side road over a short deep hollow stands on a deck there, with land at both ends; not on a dam of earth. */
export function bridgeHollows<R extends {bridge:boolean;u:number;beside:boolean;hideAll:boolean;y:number}>(rows:R[],ground:number[],
  /** Whether something else lies there: the bank of the highway is no hollow, and the side of a deck would stand in a lane that leaves the road. */ taken:(row:R)=>boolean=()=>false){
 let budget=12;
 for(let i=1;i<rows.length-1;){
   const eligible=(k:number)=>!rows[k].bridge&&!rows[k].beside&&!rows[k].hideAll&&
     supportFor(rows[k].y-ground[k],0)==='deck';
   if(!eligible(i)){i++;continue;}
   let j=i;
   while(j<rows.length-1&&eligible(j))j++;
   if(j-i>=2&&j-i<=budget&&rows[j].u-rows[i-1].u<=65&&
      !rows[i-1].beside&&!rows[j].beside&&!rows.slice(i-1,j+1).some(taken)){
     for(let k=i;k<j;k++)rows[k].bridge=true;
     budget-=j-i;
   }
   i=j;
 }
}
/** A rail on a high bank, where the shoulder has room for it. */
export function needsBarrier(dropA:number,dropB:number,shoulderA:number,shoulderB:number){
 return Math.max(dropA,dropB)>2.1&&Math.min(dropA,dropB)>1.25&&Math.min(shoulderA,shoulderB)>.55;
}
