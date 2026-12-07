/** Approximate solar position from UTC and geographic coordinates; independent of display timezone. */
export function solarDirection(utcMs:number,lat:number,lon:number):{x:number;y:number;z:number;altitude:number}{
 if(![utcMs,lat,lon].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180)throw new Error('Invalid solar coordinates');
 const days=(utcMs-Date.UTC(2000,0,1,12))/86400000,rad=Math.PI/180;
 const L=(280.46+.9856474*days)*rad,g=(357.528+.9856003*days)*rad;
 const lambda=L+(1.915*Math.sin(g)+.020*Math.sin(2*g))*rad,epsilon=(23.439-.0000004*days)*rad;
 const ra=Math.atan2(Math.cos(epsilon)*Math.sin(lambda),Math.cos(lambda)),dec=Math.asin(Math.sin(epsilon)*Math.sin(lambda));
 const hour=((280.46061837+360.98564736629*days+lon)*rad)-ra,p=lat*rad;
 const east=-Math.cos(dec)*Math.sin(hour),up=Math.sin(p)*Math.sin(dec)+Math.cos(p)*Math.cos(dec)*Math.cos(hour),north=Math.cos(p)*Math.sin(dec)-Math.sin(p)*Math.cos(dec)*Math.cos(hour);
 return {x:east,y:up,z:north,altitude:Math.asin(up)};
}
