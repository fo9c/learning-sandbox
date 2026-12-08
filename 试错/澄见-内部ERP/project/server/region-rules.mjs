import {regions} from './regions.mjs';

// Existing three-part addresses stay valid when an administrative name changes.
export function isCompleteRegion(value){
 if(typeof value!=='string')return false;
 const parts=value.split(' / ');
 if(parts.some(part=>!part.trim()))return false;
 if(parts.length===3)return true;
 if(parts.length!==2)return false;
 const counties=regions[parts[0]]?.[parts[1]];
 return Array.isArray(counties)&&counties.length===0;
}
