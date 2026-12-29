export interface RouteLook {
  markings?:Record<string,{arrows:number[];zones:number[][]}>;
  sheet?:{sheet?:string;warning?:string;rim?:string;speedShape?:string};
  panels?:Record<string,Panel[]>;
  crown?:number;
  title: string;
  lon: number;
  lat: number;
  places: string[];
  traffic: number;
  timezone: string;
  bloom: number;
  water: {
    body: [
      number,
      number,
      number
    ];
    clear: number;
    calm: number;
    windy: number;
    lap: number;
    ice: number;
  };
  bands: {
    end: number;
    id: string;
    ring?:number[][]; lon?:number; lat?:number;
    models?:Record<string,Model>;
    base?:string; crops?:Record<string,number>; animals?:Record<string,number>; walls?:[number,number,number][]; trees?:Record<string,number>; soil?:string; soilRGB?:[number,number,number]; rock?:string;
    rain: number;
    temperatureC: Record<string, number>;
    snowLineM: Record<string, number>;
    wind: [
      number,
      number
    ];
  }[];
}
export interface Panel {kind:string;s:number;t:number;k:number;n:number;width:number;left:number;right:number;rock:boolean}

export type Model = [[number,number,number],number,number,number,number,number,number][]
