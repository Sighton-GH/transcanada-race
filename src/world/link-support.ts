export function supportFor(drop:number,room:number,mode:string){
 if(drop<1.4)return 'grade';
 if(drop>=(mode==='b'?4.5:6))return 'deck';
 if(room>=drop*(mode==='b'?2.5:2))return 'grass';
 return room>=drop*1.35?'riprap':'wall';
}
export function bridgeHollows(rows:{bridge:boolean;u:number;beside:boolean;hideAll:boolean;y:number}[],ground:number[],mode:string){
 let budget=12;
 for(let i=1;i<rows.length-1;){
   const eligible=(k:number)=>!rows[k].bridge&&!rows[k].beside&&!rows[k].hideAll&&
     supportFor(rows[k].y-ground[k],0,mode)==='deck';
   if(!eligible(i)){i++;continue;}
   let j=i;
   while(j<rows.length-1&&eligible(j))j++;
   if(j-i>=2&&j-i<=budget&&rows[j].u-rows[i-1].u<=65&&
      !rows[i-1].beside&&!rows[j].beside){
     for(let k=i;k<j;k++)rows[k].bridge=true;
     budget-=j-i;
   }
   i=j;
 }
}
export function needsBarrier(dropA:number,dropB:number,shoulderA:number,shoulderB:number){
 return Math.max(dropA,dropB)>2.1&&Math.min(dropA,dropB)>1.25&&Math.min(shoulderA,shoulderB)>.55;
}
