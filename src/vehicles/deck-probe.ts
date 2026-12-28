/** Each wheel has one guaranteed direct sample per cycle. A missed projection still casts immediately. */
export function probeDue(step:number,wheel:number,phase:number,speed:number,mode:'a'|'b'){
 const cycle=mode==='a'?12:Math.abs(speed)>36?4:Math.abs(speed)>18?8:16;
 return (step+phase+wheel*(cycle/4))%cycle===0;
}
