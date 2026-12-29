export interface RouteLook {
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
    rain: number;
    temperatureC: Record<string, number>;
    snowLineM: Record<string, number>;
    wind: [
      number,
      number
    ];
  }[];
}
