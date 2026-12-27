import {cabinStyle} from './cabin-style';
import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { VehicleDefinition, VehicleState } from '../vehicles';

export function panelWarning(s: VehicleState, energy: number) {
  if (s.brakeTemperatureC >= 600) return 'BRAKES';
  if (s.temperatureC >= 120) return 'HOT';
  if (energy <= 10) return 'LOW';
  return s.cruiseActive ? 'CRUISE' : s.limiterEnabled ? 'LIMIT' : '';
}

/** Reuse the emissive panel and its existing upload cadence. */
export function drawPanel(texture: DynamicTexture, def: VehicleDefinition, accent: string, speed: number, gear: string,
  rpm: number, energy: number, nitro: number, temperature: number, clock: string, warning: string, left: boolean, right: boolean) {
  const c=texture.getContext(), electric=def.propulsion==='electric', classic=def.id==='monarch-ss'||def.id==='atlas-v16';
  const ratio=Math.min(1,rpm/def.redlineRpm), pale='#eaf4f6', alert='#ff855d';
  const label=(value:string,x:number,y:number,size:number,colour=pale)=>{
    c.font='bold '+size+'px sans-serif';c.fillStyle=colour;c.fillText(value,x,y);
  };
  c.fillStyle=electric?'#062329':classic?'#171614':'#080f16';c.fillRect(0,0,512,256);
  label(clock,18,34,30);
  label(warning,180,34,29,warning==='LIMIT'||warning==='CRUISE'?accent:alert);
  label(temperature+'°C',386,34,30,temperature>=120?alert:pale);
  if(left)label('◀',125,35,34,'#72ff91');
  if(right)label('▶',339,35,34,'#72ff91');
  if(cabinStyle(def.id)==='classic'&&c.arc){
    // Compensate for the wide instrument plane, with matching rim and needle aspect.
    for(let dial=0;dial<2;dial++){
      const x=dial?385:127,y=125,progress=dial?ratio:Math.min(1,speed/450);
      c.save();c.translate(x,y);c.scale(.68,1);
      for(const [r,colour] of [[83,'#8b8272'],[79,'#312e28'],[73,'#111416']] as const){
        c.beginPath();c.arc(0,0,r,0,2*Math.PI);c.fillStyle=colour;c.fill();
      }
      for(let i=0;i<=30;i++){
        const a=(.75+i*.05)*Math.PI;
        c.fillStyle=dial&&i>25?alert:i%5?'#9a9488':pale;
        c.fillRect(65*Math.cos(a)-2,65*Math.sin(a)-2,i%5?3:7,5);
      }
      const angle=(.75+1.5*progress)*Math.PI;
      c.beginPath();c.moveTo(0,0);c.lineTo(60*Math.cos(angle),60*Math.sin(angle));c.strokeStyle=alert;c.lineWidth=4;c.stroke();
      c.restore();
      label(String(dial?rpm:speed),x-29,158,22);label(dial?'RPM':'km/h',x-23,182,16,accent);
    }
    label(gear,238,148,51,accent);
  }else{
  label(String(speed),13,149,110);
  label('km/h',238,146,28,accent);
  if(classic){
    // Brushed bezel with a moving needle, behind the central gear numeral.
    const disc=(radius:number,colour:string)=>{
      if(!c.arc)return;
      c.fillStyle=colour;c.beginPath();c.arc(415,114,radius,0,2*Math.PI);c.fill();
    };
    disc(78,'#867c70');disc(75,'#2b2927');disc(69,'#100f0e');
    const angle=(.78+ratio*1.44)*Math.PI;
    for(let j=37;j<65;j+=2){
      c.fillStyle=alert;c.fillRect(414+j*Math.cos(angle),113+j*Math.sin(angle),4,4);
    }
    // The physical panel stretches the texture horizontally.
    for(let i=0;i<=20;i++){
      const a=(.78+i*.072)*Math.PI;
      c.fillStyle=i>17?alert:i<=ratio*20?accent:'#545052';
      c.fillRect(411+68*Math.cos(a),110+68*Math.sin(a),7,9);
    }
  }else{
    c.fillStyle=electric?'#0c4045':'#242933';c.fillRect(365,52,117,106);
  }
  label(gear,classic?396:388,classic?134:137,classic?62:80,accent);
  label((electric?'MOTOR ':'RPM ')+rpm,17,188,30);
  c.fillStyle='#374447';c.fillRect(263,167,219,18);
  c.fillStyle=ratio>.88?alert:accent;c.fillRect(263,167,219*ratio,18);
  }
  label((electric?'CHARGE ':'FUEL ')+energy+'%',17,237,30,energy<=10?alert:pale);
  // Small baseline shift works with system fonts lacking Unicode subscripts.
  label('N',296,237,29,accent);
  label('2',318,242,19,accent);
  label('O '+nitro+'%',332,237,29,accent);
  texture.update();
}
