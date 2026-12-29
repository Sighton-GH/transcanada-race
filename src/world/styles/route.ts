export interface RouteLook {
 title:string; lon:number; lat:number; places:string[]; traffic:number; timezone:string
 bands:{end:number;id:string;rain:number;temperatureC:Record<string,number>;snowLineM:Record<string,number>;wind:[number,number]}[]
}
