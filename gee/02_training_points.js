// =====================================================================
// Butwal Urban Growth and Stormwater Runoff
// Step 2: Training points for one year
//
// HOW TO USE
// 1. Set YEAR below (start with 2025).
// 2. Draw five point layers with the geometry tools, named exactly:
//      built, agri, forest, barren, water
//    and give each one a property "class" (see CLASS CODES).
//    The script shows an error like "built is not defined" until all
//    five layers exist. That is expected.
// 3. Click Run, check the Console, then run the export task in Tasks.
// 4. For the next year: File > Save As (e.g. "02_training_2020"),
//    change YEAR, then move or delete points whose land cover differs
//    in that year, and add new ones if a class is short.
//
// HOW THE 2010 TRAINING SET WAS MADE (as used in this study)
//   - agri, forest, bare: the 2025 point layers were reused unchanged.
//   - built: the 2025 built layer was deleted and replaced by points
//     placed on Dec 2009 historical imagery in Google Earth Pro,
//     uploaded as shapefile assets and loaded with:
//       built = built.merge(built2).map(function (f) { return f.set('class', 0); });
//
// CLASS CODES
//   0 = built       buildings, roads, paved areas
//   1 = agri        crop fields, fallow fields, orchards
//   2 = forest      dense tree cover (mostly the Churia hills)
//   3 = barren      bare soil, sand and gravel (Tinau riverbed)
//   (water was drawn as its own layer but given class 3: the dry-season
//    Tinau channel is narrower than a 30 m pixel, see README)
// =====================================================================

var YEAR = '2025';

// Change this to your own Cloud project ID (shown at the top right of
// the Code Editor). Training points are saved there as an asset.
var PROJECT = 'pul077gee';

// ---------------------------------------------------------------------
// Rebuild the composite for YEAR (same method as Step 1)
// ---------------------------------------------------------------------
// Study area: extended south to include the Tilottama side of the city
var aoi = ee.Geometry.Rectangle([83.38, 27.59, 83.52, 27.76]);
var COMMON = ['blue', 'green', 'red', 'nir', 'swir1', 'swir2'];

function maskAndScale(img) {
  var qa = img.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(1 << 1).eq(0)
    .and(qa.bitwiseAnd(1 << 3).eq(0))
    .and(qa.bitwiseAnd(1 << 4).eq(0));
  var sr = img.select('SR_B.').multiply(0.0000275).add(-0.2);
  return img.addBands(sr, null, true).updateMask(clear);
}
function prepL57(img) {
  return maskAndScale(img)
    .select(['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'], COMMON);
}
function prepL89(img) {
  return maskAndScale(img)
    .select(['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7'], COMMON);
}
function dry(id, start, end, prep) {
  return ee.ImageCollection(id).filterBounds(aoi).filterDate(start, end)
    .filter(ee.Filter.calendarRange(10, 4, 'month'))
    .filter(ee.Filter.lt('CLOUD_COVER', 60))
    .map(prep);
}

var y = parseInt(YEAR, 10);
var start = (y - 1) + '-10-01';
var end = (y + 1) + '-04-30';
var col = (y < 2013)
  ? dry('LANDSAT/LT05/C02/T1_L2', start, end, prepL57)
      .merge(dry('LANDSAT/LE07/C02/T1_L2', start, end, prepL57))
  : dry('LANDSAT/LC08/C02/T1_L2', start, end, prepL89)
      .merge(dry('LANDSAT/LC09/C02/T1_L2', start, end, prepL89));

var img = col.median();
var dem = ee.Image('USGS/SRTMGL1_003');
var composite = img
  .addBands(img.normalizedDifference(['nir', 'red']).rename('NDVI'))
  .addBands(img.normalizedDifference(['swir1', 'nir']).rename('NDBI'))
  .addBands(img.normalizedDifference(['green', 'swir1']).rename('MNDWI'))
  .addBands(dem.rename('elevation'))
  .addBands(ee.Terrain.slope(dem).rename('slope'))
  .clip(aoi)
  .toFloat();

// ---------------------------------------------------------------------
// Map: sharp Google imagery underneath, Landsat layers on top
// ---------------------------------------------------------------------
Map.setOptions('SATELLITE');
Map.centerObject(aoi, 13);
Map.addLayer(composite, {bands: ['red', 'green', 'blue'], min: 0, max: 0.25},
             YEAR + ' Landsat true color', false);
Map.addLayer(composite, {bands: ['nir', 'red', 'green'], min: 0, max: 0.4},
             YEAR + ' Landsat false color', false);
Map.addLayer(ee.Image().paint(aoi, 0, 2), {palette: 'red'}, 'Study area');

// ---------------------------------------------------------------------
// Merge the drawn layers and check them
// ---------------------------------------------------------------------
var points = built.merge(agri).merge(forest).merge(barren).merge(water);

print('Points per class (0 built, 1 agri, 2 forest, 3 barren, 4 water)',
      points.aggregate_histogram('class'));

// Sample the composite at each point
var training = composite.sampleRegions({
  collection: points,
  properties: ['class'],
  scale: 30,
  geometries: true
});

// Sanity check: average index values per class.
// Expect: forest and agri high NDVI, built high NDBI, water high MNDWI.
print('Mean NDVI, NDBI, MNDWI per class',
  training.reduceColumns({
    reducer: ee.Reducer.mean().repeat(3).group({groupField: 3, groupName: 'class'}),
    selectors: ['NDVI', 'NDBI', 'MNDWI', 'class']
  }));

// Points that fell outside the composite (no data) are dropped by
// sampleRegions, so compare this number with the total above.
print('Points with valid Landsat data', training.size());

// ---------------------------------------------------------------------
// Save. Run both tasks from the Tasks tab.
// Asset = used by the next script. CSV in Drive = your backup.
// ---------------------------------------------------------------------
Export.table.toAsset({
  collection: training,
  description: 'training_' + YEAR + '_asset',
  assetId: 'projects/' + PROJECT + '/assets/butwal_training_' + YEAR
});
Export.table.toDrive({
  collection: training,
  description: 'training_' + YEAR + '_csv',
  folder: 'butwal_lulc',
  fileFormat: 'CSV'
});
