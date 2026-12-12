// =====================================================================
// Butwal Urban Growth and Stormwater Runoff
// Step 3: Random Forest classification and accuracy for one year
// Version 2: larger study area, seasonal NDVI and texture bands
//
// Needs the training asset from Step 2 (butwal_training_YEAR).
// Only the location and class of each point are used: the band values
// are re-sampled here, so new bands can be added without redoing Step 2.
//
// CLASS CODES
//   0 = built   1 = agri   2 = forest   3 = river channel and bare land
// =====================================================================

var YEAR = '2025';
var PROJECT = 'pul077gee';

// ---------------------------------------------------------------------
// Study area: extended south to include the Tilottama side of the city
// ---------------------------------------------------------------------
var aoi = ee.Geometry.Rectangle([83.38, 27.59, 83.52, 27.76]);

// ---------------------------------------------------------------------
// Composite for YEAR
// ---------------------------------------------------------------------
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

// NEW 1: seasonal NDVI range.
// Fields are green in some images and bare in others, so their NDVI
// swings widely. Built-up areas stay about the same all season.
var ndviSeason = col
  .map(function (i) { return i.normalizedDifference(['nir', 'red']).rename('NDVI'); })
  .reduce(ee.Reducer.percentile([10, 90]))
  .rename(['NDVI_p10', 'NDVI_p90']);

// NEW 2: texture. Built-up areas are a patchwork of roofs, roads and
// trees, so NIR varies a lot between neighbouring pixels. Fields are
// smooth.
var nirTexture = img.select('nir')
  .reduceNeighborhood(ee.Reducer.stdDev(), ee.Kernel.square(1))
  .rename('nir_sd');

var composite = img
  .addBands(img.normalizedDifference(['nir', 'red']).rename('NDVI'))
  .addBands(img.normalizedDifference(['swir1', 'nir']).rename('NDBI'))
  .addBands(img.normalizedDifference(['green', 'swir1']).rename('MNDWI'))
  .addBands(ndviSeason)
  .addBands(nirTexture)
  .addBands(dem.rename('elevation'))
  .addBands(ee.Terrain.slope(dem).rename('slope'))
  .clip(aoi)
  .toFloat();

var BANDS = ['blue', 'green', 'red', 'nir', 'swir1', 'swir2',
             'NDVI', 'NDBI', 'MNDWI', 'NDVI_p10', 'NDVI_p90', 'nir_sd',
             'elevation', 'slope'];

// ---------------------------------------------------------------------
// Training points: take location and class from the asset, then
// sample the composite again so the new bands are included.
// ---------------------------------------------------------------------
var points = ee.FeatureCollection(
  'projects/' + PROJECT + '/assets/butwal_training_' + YEAR).select(['class']);

var samples = composite.select(BANDS).sampleRegions({
  collection: points,
  properties: ['class'],
  scale: 30,
  geometries: true
}).randomColumn('random', 42);

var trainSet = samples.filter(ee.Filter.lt('random', 0.7));
var testSet  = samples.filter(ee.Filter.gte('random', 0.7));
print('Points per class', samples.aggregate_histogram('class'));
print('Training points', trainSet.size(), 'Test points', testSet.size());

// ---------------------------------------------------------------------
// Random Forest with 200 trees
// ---------------------------------------------------------------------
var classifier = ee.Classifier.smileRandomForest({numberOfTrees: 200, seed: 42})
  .train({features: trainSet, classProperty: 'class', inputProperties: BANDS});

var classified = composite.select(BANDS).classify(classifier).rename('lulc');

// ---------------------------------------------------------------------
// Accuracy on the 30% test points
// Rows = your labels, columns = model prediction, order 0 1 2 3
// ---------------------------------------------------------------------
var tested = testSet.classify(classifier);
var cm = tested.errorMatrix('class', 'classification', [0, 1, 2, 3]);

print('Confusion matrix (rows = true, cols = predicted; 0 built, 1 agri, 2 forest, 3 bare)', cm);
print('Overall accuracy', cm.accuracy());
print('Kappa', cm.kappa());
print("Producer's accuracy per class (how many true pixels were found)", cm.producersAccuracy());
print("User's accuracy per class (how reliable each mapped class is)", cm.consumersAccuracy());
print('Variable importance', ee.Dictionary(classifier.explain()).get('importance'));

// ---------------------------------------------------------------------
// Map
// ---------------------------------------------------------------------
var PALETTE = ['d62728', 'f2c14e', '1a7f37', 'c2b280'];  // built, agri, forest, bare
Map.setOptions('SATELLITE');
Map.centerObject(aoi, 12);
Map.addLayer(classified, {min: 0, max: 3, palette: PALETTE}, 'LULC ' + YEAR);
Map.addLayer(ee.Image().paint(aoi, 0, 2), {palette: 'white'}, 'Study area');
Map.addLayer(points, {color: '00ffff'}, 'Training points', false);

var legend = ui.Panel({style: {position: 'bottom-left', padding: '6px 10px'}});
legend.add(ui.Label('LULC ' + YEAR, {fontWeight: 'bold'}));
['Built-up', 'Agriculture', 'Forest', 'River channel and bare land']
  .forEach(function (name, i) {
    legend.add(ui.Panel([
      ui.Label('', {backgroundColor: '#' + PALETTE[i], padding: '8px', margin: '2px 6px 2px 0'}),
      ui.Label(name, {margin: '2px 0'})
    ], ui.Panel.Layout.Flow('horizontal')));
  });
Map.add(legend);

// ---------------------------------------------------------------------
// Area of each class in km2
// ---------------------------------------------------------------------
var areas = ee.Image.pixelArea().divide(1e6).addBands(classified)
  .reduceRegion({
    reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'class'}),
    geometry: aoi,
    scale: 30,
    maxPixels: 1e10
  });
print('Area per class (km2)', areas);

// ---------------------------------------------------------------------
// Exports: run from the Tasks tab once accuracy looks good
// ---------------------------------------------------------------------
Export.image.toAsset({
  image: classified.toByte(),
  description: 'lulc_' + YEAR + '_asset',
  assetId: 'projects/' + PROJECT + '/assets/butwal_lulc_' + YEAR,
  region: aoi, scale: 30, crs: 'EPSG:32644', maxPixels: 1e10
});
Export.image.toDrive({
  image: classified.toByte(),
  description: 'lulc_' + YEAR + '_tif',
  folder: 'butwal_lulc',
  region: aoi, scale: 30, crs: 'EPSG:32644', maxPixels: 1e10
});
