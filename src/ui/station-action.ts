/**
 * What the station action is called for this car: a combustion or hybrid car fills up, an electric one
 * charges. The game already words the rest of the action by drivetrain (src/app/game.ts, the station
 * service toast, "the car charges" or "the car fills up"), so the button and the pause tile follow.
 */
export function stationActionWords(electric:boolean):{button:string;tile:string} {
  return electric
    ? {button:'Charge here',tile:'Charge at this station'}
    : {button:'Fill up here',tile:'Fill up at this station'};
}
