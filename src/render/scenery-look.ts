import {drawnSeason,isChristmas} from '../race/drive-look';
import type {CampaignState,Season} from '../race/types';

/** What the scenery is dressed as: the season, or Christmas, which is a winter with snow on everything. */
export type SceneryLook=Season|'christmas';
/** The look of a drive (or of a replay of one). Drives and replays from before Christmas have no `scenery` and look like their season. */
export function sceneryLook(drive:Pick<CampaignState,'season'|'scenery'|'sceneryNow'|'seasonNow'>):SceneryLook{return isChristmas(drive)?'christmas':drawnSeason(drive);}
