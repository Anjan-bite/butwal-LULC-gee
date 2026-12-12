// =====================================================================
// Butwal Urban Growth and Stormwater Runoff
// Step 4: Land cover change between two years
//
// Reads the two saved land cover maps and answers:
//   1. How much of each class was there in each year? (km2)
//   2. What changed into what? (transition table, km2)
//   3. Where did the city grow? (map)
//
// CLASS CODES: 0 built, 1 agri, 2 forest, 3 river channel and bare land
// =====================================================================

var YEAR_A = '2010';
var YEAR_B = '2025';
var PROJECT = 'pul077gee';

// Study area: Butwal Sub-Metropolitan City boundary, limited to the
// rectangle covered by the land cover maps (the overlap of the two).
var BOUNDARY = 'projects/pul077gee/assets/Butwal_shape_file';   // your uploaded shapefile
var box = ee.Geometry.Rectangle([83.38, 27.59, 83.52, 27.76]);
var city = ee.FeatureCollection(BOUNDARY);
var aoi = city.geometry().intersection(box, 1);
var NAMES = ['built', 'agri', 'forest', 'bare'];

var mapA = ee.Image('projects/' + PROJECT + '/assets/butwal_lulc_' + YEAR_A).clip(aoi);
var mapB = ee.Image('projects/' + PROJECT + '/assets/butwal_lulc_' + YEAR_B).clip(aoi);

// Every pixel's area in km2 (about 0.0009 km2 for a 30 m pixel)
var areaKm2 = ee.Image.pixelArea().divide(1e6);

// ---------------------------------------------------------------------
// 1. Area of each class in each year
// ---------------------------------------------------------------------
function classAreas(lulc) {
  var groups = ee.List(areaKm2.addBands(lulc).reduceRegion({
    reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'class'}),
    geometry: aoi, scale: 30, crs: 'EPSG:32644', maxPixels: 1e10
  }).get('groups'));
  // Turn [{class: 0, sum: 12.3}, ...] into {built: 12.3, agri: ...}
  return ee.Dictionary.fromLists(
    groups.map(function (g) {
      return ee.List(NAMES).get(ee.Dictionary(g).getNumber('class'));
    }),
    groups.map(function (g) {
      return ee.Dictionary(g).getNumber('sum').multiply(100).round().divide(100);
    })
  );
}

var areasA = classAreas(mapA);
var areasB = classAreas(mapB);
print('Area per class in ' + YEAR_A + ' (km2)', areasA);
print('Area per class in ' + YEAR_B + ' (km2)', areasB);

// ---------------------------------------------------------------------
// 2. Transition table: what each pixel was in YEAR_A and became in YEAR_B
// Code = 10 x class in YEAR_A + class in YEAR_B
// e.g. 10 = agri -> built, 21 = forest -> agri, 11 = agri stayed agri
// ---------------------------------------------------------------------
var transition = mapA.multiply(10).add(mapB).rename('transition');

var transGroups = ee.List(areaKm2.addBands(transition).reduceRegion({
  reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'code'}),
  geometry: aoi, scale: 30, crs: 'EPSG:32644', maxPixels: 1e10
}).get('groups'));

// One row per transition: from, to, area
var transTable = ee.FeatureCollection(transGroups.map(function (g) {
  g = ee.Dictionary(g);
  var code = g.getNumber('code');
  var from = code.divide(10).floor();
  var to = code.mod(10);
  return ee.Feature(null, {
    from: ee.List(NAMES).get(from),
    to: ee.List(NAMES).get(to),
    area_km2: g.getNumber('sum').multiply(100).round().divide(100),
    changed: from.neq(to)
  });
})).sort('area_km2', false);

print('Transitions ' + YEAR_A + ' -> ' + YEAR_B + ' (km2), largest first', transTable);
print('Only the changes (stayed-the-same removed)',
      transTable.filter(ee.Filter.eq('changed', 1)));

// ---------------------------------------------------------------------
// 3. Maps
// ---------------------------------------------------------------------
var PALETTE = ['d62728', 'f2c14e', '1a7f37', 'c2b280'];
Map.setOptions('SATELLITE');
Map.centerObject(aoi, 12);
Map.addLayer(ee.Image().paint(aoi, 0, 2), {palette: 'white'}, 'Study area (city boundary)');

Map.addLayer(mapA, {min: 0, max: 3, palette: PALETTE}, 'LULC ' + YEAR_A, false);
Map.addLayer(mapB, {min: 0, max: 3, palette: PALETTE}, 'LULC ' + YEAR_B, false);

// New built-up: not built in YEAR_A, built in YEAR_B
var newBuilt = mapA.neq(0).and(mapB.eq(0));
Map.addLayer(mapA.eq(0).selfMask(), {palette: '7f0000'}, 'Built in ' + YEAR_A);
Map.addLayer(newBuilt.selfMask(), {palette: 'ff4500'}, 'NEW built ' + YEAR_A + '-' + YEAR_B);

var legend = ui.Panel({style: {position: 'bottom-left', padding: '6px 10px'}});
legend.add(ui.Label('Urban growth ' + YEAR_A + '-' + YEAR_B, {fontWeight: 'bold'}));
[['7f0000', 'Built in ' + YEAR_A], ['ff4500', 'New built by ' + YEAR_B]]
  .forEach(function (item) {
    legend.add(ui.Panel([
      ui.Label('', {backgroundColor: '#' + item[0], padding: '8px', margin: '2px 6px 2px 0'}),
      ui.Label(item[1], {margin: '2px 0'})
    ], ui.Panel.Layout.Flow('horizontal')));
  });
Map.add(legend);

// ---------------------------------------------------------------------
// 4. Exports for the Python step and the GitHub repo
// ---------------------------------------------------------------------
Export.table.toDrive({
  collection: transTable,
  description: 'transitions_' + YEAR_A + '_' + YEAR_B + '_csv',
  folder: 'butwal_lulc',
  fileFormat: 'CSV',
  selectors: ['from', 'to', 'area_km2', 'changed']
});

Export.image.toAsset({
  image: transition.toByte(),
  description: 'transition_' + YEAR_A + '_' + YEAR_B + '_asset',
  assetId: 'projects/' + PROJECT + '/assets/butwal_transition_' + YEAR_A + '_' + YEAR_B,
  region: aoi, scale: 30, crs: 'EPSG:32644', maxPixels: 1e10
});
