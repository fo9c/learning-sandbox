import React from 'react';
import Select from './Select.jsx';

export default function RegionInput({value='',onChange,regions={},required=false}){
 const [province='',city='',county='']=(value||'').split(' / ');
 const provinces=Object.keys(regions),cities=Object.keys(regions[province]||{}),counties=regions[province]?.[city]||[];
 const noCountyLevel=Boolean(city&&Object.hasOwn(regions[province]||{},city)&&counties.length===0);
 const hasHistoricalValue=(province&&!provinces.includes(province))||(city&&!cities.includes(city))||(county&&!counties.includes(county));
 const update=parts=>{while(parts.length&&!parts.at(-1))parts.pop();onChange(parts.join(' / '))};
 return <div className="region-input">
  <Select aria-label="省份" value={province} onChange={e=>{if(e.target.value!==province)update([e.target.value])}} required={required}>
   <option value="">{required?'选择省份':'省份（选填）'}</option>
   {province&&!provinces.includes(province)&&<option value={province}>{province}（原记录）</option>}
   {provinces.map(name=><option value={name} key={name}>{name}</option>)}
  </Select>
  <Select disabled={!province} aria-label="城市" value={city} onChange={e=>{if(e.target.value!==city)update([province,e.target.value])}} required={required}>
   <option value="">{required?'选择城市':'城市（可暂不填）'}</option>
   {city&&!cities.includes(city)&&<option value={city}>{city}（原记录）</option>}
   {cities.map(name=><option value={name} key={name}>{name}</option>)}
  </Select>
  <Select disabled={!city||(noCountyLevel&&!county)} aria-label="区县" value={county} onChange={e=>update([province,city,e.target.value])} required={required&&!noCountyLevel}>
   <option value="">{noCountyLevel?'无需选择区县':required?'选择区县':'区县（可暂不填）'}</option>
   {county&&!counties.includes(county)&&<option value={county}>{county}（原记录）</option>}
   {counties.map(name=><option value={name} key={name}>{name}</option>)}
  </Select>
  <small>{hasHistoricalValue?'原记录中的地区已保留，可按需重新选择。':noCountyLevel?'该地区没有下级区县，选择到当前层级即可。':required?'请选择完整省市区；选项较多时可输入名称搜索。':'选填，可仅选择省份或城市；选项较多时可输入名称搜索。'}</small>
 </div>;
}
