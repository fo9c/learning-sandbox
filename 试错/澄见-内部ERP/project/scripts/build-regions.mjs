import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

// Rebuild the shipped address picker from pinned, local upstream snapshots.
// Source versions, licences and normalization limits are in server/data/README.md.
const dataUrl = new URL('../server/data/', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, dataUrl), 'utf8'));
const write = (name, value) => writeFileSync(new URL(name, dataUrl), `${JSON.stringify(value, null, 2)}\n`);
const vant = read('sources/vant-area-data-2.2.0.json');
const supplemental = read('sources/china-division-2.7.0-HK-MO-TW.json');
const municipalities = new Set(['北京市', '天津市', '上海市', '重庆市']);
const noCountyCodes = new Set(['4419', '4420', '4604', '6202']);
const regions = {};
const excluded = [];

// Vant includes address/statistical additions alongside administrative units.
// Exclude these additions from the county choices; do not import legacy demo paths.
function exclusionReason(code, name) {
  if (noCountyCodes.has(code.slice(0, 4))) return '无县级区划城市的乡镇、街道、功能区或占位项';
  if (/^(?:其他|其它)/.test(name) || name === '市辖区') return '通用占位项';
  if (Number(code.slice(0, 2)) >= 71) return null;
  const suffix = Number(code.slice(-2));
  if (suffix >= 71 && suffix <= 80) return '源数据中的统计用功能区';
  if (/开发区|工业园|产业园|示范区|管理区|高新区|生态|循环化工园|保税区/.test(name)) return '源数据中的功能区';
  if (code === '321150') return '镇江新区为功能区';
  return null;
}

for (const province of Object.values(vant.province_list)) regions[province] = {};
for (const [code, name] of Object.entries(vant.city_list)) {
  const province = vant.province_list[`${code.slice(0, 2)}0000`];
  assert.ok(province, `Missing province for ${code}`);
  const city = municipalities.has(province) ? province : name;
  regions[province][city] ??= [];
}
for (const [code, name] of Object.entries(vant.county_list)) {
  const province = vant.province_list[`${code.slice(0, 2)}0000`];
  if (province === '台湾省') continue;
  const city = municipalities.has(province) ? province : vant.city_list[`${code.slice(0, 4)}00`];
  assert.ok(city && regions[province]?.[city], `Missing city for ${code}`);
  const reason = exclusionReason(code, name);
  if (reason) {
    excluded.push({ code, name, province, city, reason });
    continue;
  }
  if (!regions[province][city].includes(name)) regions[province][city].push(name);
}

// The Vant Taiwan snapshot contains historical names and generic placeholders.
// Use china-division's 20 county/city list, plus Vant's Kinmen and Lienchiang lists.
regions['台湾省'] = supplemental['台湾省'];
for (const cityCode of ['710500', '712800']) {
  const city = vant.city_list[cityCode];
  regions['台湾省'][city] = Object.entries(vant.county_list)
    .filter(([code, name]) => code.startsWith(cityCode.slice(0, 4)) && !/^(?:其他|其它)/.test(name))
    .map(([, name]) => name);
}

const noCountyCities = [];
const byProvince = Object.fromEntries(Object.entries(regions).map(([province, cities]) => {
  let districtCount = 0;
  for (const [city, districts] of Object.entries(cities)) {
    assert.ok(province.trim() && city.trim());
    assert.ok(Array.isArray(districts));
    assert.equal(new Set(districts).size, districts.length, `Duplicate district in ${province}/${city}`);
    assert.ok(districts.every(name => typeof name === 'string' && name.trim() && !/^(?:其他|其它)/.test(name)));
    if (!districts.length) noCountyCities.push({ province, city });
    districtCount += districts.length;
  }
  return [province, { cities: Object.keys(cities).length, districts: districtCount }];
}));
assert.equal(Object.keys(regions).length, 34);
assert.equal(Object.keys(regions['台湾省']).length, 22);
assert.equal(byProvince['台湾省'].districts, 368);
assert.equal(byProvince['香港特别行政区'].districts, 18);
assert.equal(byProvince['澳门特别行政区'].districts, 8);
assert.equal(noCountyCities.length, 4);
for (const province of municipalities) assert.deepEqual(Object.keys(regions[province]), [province]);
for (const [province, city, district] of [
  ['河南省', '省直辖县', '济源市'],
  ['湖北省', '省直辖县', '神农架林区'],
  ['海南省', '省直辖县', '五指山市'],
  ['新疆维吾尔自治区', '自治区直辖县级行政区划', '白杨市'],
]) assert.ok(regions[province][city].includes(district));

const counts = {
  provinces: Object.keys(regions).length,
  cities: Object.values(byProvince).reduce((sum, item) => sum + item.cities, 0),
  districts: Object.values(byProvince).reduce((sum, item) => sum + item.districts, 0),
  byProvince,
};
const regionMetadata = {
  version: '2026-09-15.1',
  generatedAt: '2026-09-15',
  scope: '中国大陆31个省级地区，以及台湾、香港、澳门；供地址选择使用的离线数据快照',
  source: '@vant/area-data@2.2.0 + china-division@2.7.0 台湾补充',
  sources: [
    {
      package: '@vant/area-data', version: '2.2.0', releasedAt: '2026-08-30', license: 'MIT',
      repository: 'https://github.com/vant-ui/vant/tree/main/packages/vant-area-data',
      tarball: 'https://registry.npmjs.org/@vant/area-data/-/area-data-2.2.0.tgz',
      tarballSha1: '381b00b0a6eac2db1daf2a424f42b2ff564cb131',
      localFile: 'sources/vant-area-data-2.2.0.json',
      coverage: '大陆、香港、澳门，以及台湾的金门县/连江县',
    },
    {
      package: 'china-division', version: '2.7.0', license: 'WTFPL-2.0 (distributed LICENSE)',
      repository: 'https://github.com/modood/Administrative-divisions-of-China',
      tarball: 'https://registry.npmjs.org/china-division/-/china-division-2.7.0.tgz',
      tarballSha1: '4060a4d243be66c7833dea64a48a4038f3e53e74',
      localFile: 'sources/china-division-2.7.0-HK-MO-TW.json',
      coverage: '台湾20县市358乡镇市区；该补充文件未注明单独的采集截止日期',
    },
  ],
  counts,
  noCountyCities,
  directAdminGroups: [
    { province: '河南省', city: '省直辖县' },
    { province: '湖北省', city: '省直辖县' },
    { province: '海南省', city: '省直辖县' },
    { province: '新疆维吾尔自治区', city: '自治区直辖县级行政区划' },
  ],
  excludedCount: excluded.length,
  notes: [
    '这是固定开源数据版本的地址选项，不是实时官方行政区划名录；数据包发布日期不等于每个地名的核验日期。',
    '四个直辖市统一为同名市级选项，重庆的区和县合并到重庆市；源数据的省/自治区直辖县级分组全部保留。',
    '东莞、中山、儋州、嘉峪关没有县级区划，区县数组为空；详细乡镇、街道请填在详细地址，不能虚构区县。',
    '剔除源数据中的其他/市辖区占位、统计功能区及无县级城市的乡镇街道；排除清单存于 region-exclusions.json。',
    '台湾按22县市、368乡镇市区保留；香港按香港岛/九龙/新界地址分组；澳门按半岛/离岛分组，包含7堂区及路氹填海区，均不等同于大陆三级行政层级。',
    '历史业务记录保持原文；本数据构建不会修改客户或供应商记录。',
  ],
};
for (const source of regionMetadata.sources) {
  source.localSha256 = createHash('sha256').update(readFileSync(new URL(source.localFile, dataUrl))).digest('hex');
}
write('regions.json', regions);
write('region-metadata.json', regionMetadata);
write('region-exclusions.json', excluded);
console.log(JSON.stringify({ ...counts, noCountyCities, excluded: excluded.length }, null, 2));
