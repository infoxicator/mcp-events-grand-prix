import {getTrack} from '../src/race/track';
import {constructors} from '../src/race/grid';
import {garageBay,pitBox,pitBoxOffset,type Constructor} from '../src/race/pit-service';
import {writeFileSync} from 'node:fs';
import monza from '../data/monza.json';import vegas from '../data/las-vegas.json';
import silverstone from '../data/silverstone.json';
import spa from '../data/spa-francorchamps.json';
for(const id of ['monza','las-vegas','silverstone','spa-francorchamps'] as const){const t=getTrack(id),origin=({monza,'las-vegas':vegas,silverstone,'spa-francorchamps':spa}[id]).features[0].geometry.coordinates[0];writeFileSync(`data/${id}-render-path.json`,JSON.stringify({id,length:t.LENGTH,origin,corners:t.CORNERS,sectors:t.SECTORS,pitBoxes:(Object.keys(garageBay) as Constructor[]).map(team=>({bay:garageBay[team],colour:constructors[team][0],distance:pitBox(t,team),offset:pitBoxOffset(t)})),...(t.PIT_SIDE===1?{pitSide:t.PIT_SIDE}:{}),pitEntry:t.PIT_ENTRY,pitExit:t.PIT_EXIT,pitWallStart:t.PIT_WALL_START,pitOpenings:t.pitOpenings,samples:Array.from({length:Math.ceil(t.LENGTH/2)+1},(_,i)=>{const d=Math.min(i*2,t.LENGTH),p=t.pointAt(d),v=t.tangentAt(d);return {d,...p,...{tx:v.x,tz:v.z},width:t.trackHalfWidth(d),line:t.racingLineOffset(d),pit:t.pitOffset(d)};})}));}
