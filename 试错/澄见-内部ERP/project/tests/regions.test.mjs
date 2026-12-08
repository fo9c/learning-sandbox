import test from 'node:test';
import assert from 'node:assert/strict';
import {regions} from '../server/schema.mjs';
import {isCompleteRegion} from '../server/region-rules.mjs';

test('local region directory covers all province-level choices and representative counties',()=>{
 const provinces=['北京市','天津市','河北省','山西省','内蒙古自治区','辽宁省','吉林省','黑龙江省','上海市','江苏省','浙江省','安徽省','福建省','江西省','山东省','河南省','湖北省','湖南省','广东省','广西壮族自治区','海南省','重庆市','四川省','贵州省','云南省','西藏自治区','陕西省','甘肃省','青海省','宁夏回族自治区','新疆维吾尔自治区','台湾省','香港特别行政区','澳门特别行政区'];
 assert.deepEqual(Object.keys(regions).sort(),provinces.sort());
 for(const [province,city,county] of [
  ['四川省','成都市','武侯区'],['山东省','济南市','历下区'],['黑龙江省','哈尔滨市','道里区'],
  ['新疆维吾尔自治区','喀什地区','喀什市'],['西藏自治区','拉萨市','城关区'],['湖北省','武汉市','洪山区'],
  ['海南省','海口市','美兰区'],['内蒙古自治区','呼和浩特市','新城区'],
  ['北京市','北京市','东城区'],['上海市','上海市','黄浦区'],['天津市','天津市','和平区'],['重庆市','重庆市','渝中区']
 ])assert.ok(regions[province]?.[city]?.includes(county),`${province} / ${city} / ${county}`);
 let countyCount=0;
 for(const cities of Object.values(regions)){
  assert.ok(Object.keys(cities).length>0);
  for(const [city,counties] of Object.entries(cities)){
   assert.ok(city.trim());assert.ok(Array.isArray(counties));
   assert.equal(new Set(counties).size,counties.length,city);
   assert.ok(counties.every(name=>typeof name==='string'&&name.trim()&&name!=='其他区'));
   countyCount+=counties.length;
  }
 }
 assert.ok(countyCount>2800);
});

test('complete regions handle cities without county subdivisions and retain historical three-part records',()=>{
 for(const region of ['广东省 / 东莞市','广东省 / 中山市','海南省 / 儋州市','甘肃省 / 嘉峪关市'])assert.equal(isCompleteRegion(region),true,region);
 for(const region of ['浙江省','浙江省 / 杭州市','未知省 / 未知市','广东省 / ','广东省 / 东莞市 / '])assert.equal(isCompleteRegion(region),false,region);
 assert.equal(isCompleteRegion('江苏省 / 苏州市 / 工业园区'),true);
 assert.equal(isCompleteRegion('广东省 / 东莞市 / 虎门镇'),true);
});
