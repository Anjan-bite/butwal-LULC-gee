// =====================================================================
// Butwal Urban Growth and Stormwater Runoff
// Step 1: Cloud-free Landsat composites for 2000, 2010, 2020 and 2025
// Run in the Google Earth Engine Code Editor: https://code.earthengine.google.com
// =====================================================================

// ---------------------------------------------------------------------
// 1. Study area
// Temporary box around Butwal (about 14 x 14 km). Later we replace it
// with the official Butwal Sub-Metropolitan City boundary.
// ---------------------------------------------------------------------
var aoi = ee.Geometry.Rectangle([83.38, 27.63, 83.52, 27.76]);
Map.centerObject(aoi, 12);
Map.addLayer(ee.Image().paint(aoi, 0, 2), {palette: 'red'}, 'Study area');

// ---------------------------------------------------------------------
// 2. Cloud masking and scaling (Landsat Collection 2, Level 2)
// QA_PIXEL bits: 1 = dilated cloud, 3 = cloud, 4 = cloud shadow
// Surface reflectance scale: DN * 0.0000275 - 0.2
// ---------------------------------------------------------------------
function maskAndScale(img) {
  var qa = img.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(1 << 1).eq(0)
    .and(qa.bitwiseAnd(1 << 3).eq(0))
    .and(qa.bitwiseAnd(1 << 4).eq(0));
  var sr = img.select('SR_B.').multiply(0.0000275).add(-0.2);
  return img.addBands(sr, null, true).updateMask(clear);
}

// Landsat 5 and 7 use different band numbers from Landsat 8 and 9,
// so we rename them all to common names.
var COMMON = ['blue', 'green', 'red', 'nir', 'swir1', 'swir2'];

function prepL57(img) {
  return maskAndScale(img)
    .select(['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'], COMMON);
}
function prepL89(img) {
  return maskAndScale(img)
    .select(['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7'], COMMON);
}

// ---------------------------------------------------------------------
// 3. Spectral indices that help separate the land cover classes
// NDVI  = vegetation, NDBI = built-up, MNDWI = water
// ---------------------------------------------------------------------
function addIndices(img) {
  var ndvi  = img.normalizedDifference(['nir', 'red']).rename('NDVI');
  var ndbi  = img.normalizedDifference(['swir1', 'nir']).rename('NDBI');
  var mndwi = img.normalizedDifference(['green', 'swir1']).rename('MNDWI');
  return img.addBands([ndvi, ndbi, mndwi]);
}

// Terrain bands: they help separate the Churia hill forest from the plains
var dem = ee.Image('USGS/SRTMGL1_003');
var terrain = dem.rename('elevation')
  .addBands(ee.Terrain.slope(dem).rename('slope'));

// ---------------------------------------------------------------------
// 4. Collections
// We use the dry season (October to April) to avoid monsoon clouds,
// and two dry seasons per epoch so there are enough clear images.
// ---------------------------------------------------------------------
var L5 = ee.ImageCollection('LANDSAT/LT05/C02/T1_L2');
var L7 = ee.ImageCollection('LANDSAT/LE07/C02/T1_L2');
var L8 = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2');
var L9 = ee.ImageCollection('LANDSAT/LC09/C02/T1_L2');

function dryCollection(col, start, end, prep) {
  return col.filterBounds(aoi)
    .filterDate(start, end)
    .filter(ee.Filter.calendarRange(10, 4, 'month'))  // Oct to Apr
    .filter(ee.Filter.lt('CLOUD_COVER', 60))
    .map(prep);
}

// Landsat 7 is used only before its scan-line failure in May 2003.
var epochs = {
  '2000': dryCollection(L5, '1999-10-01', '2001-04-30', prepL57)
            .merge(dryCollection(L7, '1999-10-01', '2001-04-30', prepL57)),
  // Landsat 5 coverage of Nepal is thin around 2010, so Landsat 7 is added.
  // Its scan-line gaps mostly disappear once many images are combined.
  '2010': dryCollection(L5, '2009-10-01', '2011-04-30', prepL57)
            .merge(dryCollection(L7, '2009-10-01', '2011-04-30', prepL57)),
  '2020': dryCollection(L8, '2019-10-01', '2021-04-30', prepL89),
  '2025': dryCollection(L8, '2024-10-01', '2026-04-30', prepL89)
            .merge(dryCollection(L9, '2024-10-01', '2026-04-30', prepL89))
};

// ---------------------------------------------------------------------
// 5. Build, display and export one composite per epoch
// ---------------------------------------------------------------------
var trueColor  = {bands: ['red', 'green', 'blue'], min: 0, max: 0.25};
var falseColor = {bands: ['nir', 'red', 'green'], min: 0, max: 0.4};

Object.keys(epochs).forEach(function (year) {
  var col = epochs[year];
  print(year + ': number of images used', col.size());

  var composite = addIndices(col.median())
    .addBands(terrain)
    .clip(aoi)
    .toFloat();

  Map.addLayer(composite, trueColor, year + ' true color', year === '2025');
  Map.addLayer(composite, falseColor, year + ' false color', false);

  Export.image.toDrive({
    image: composite,
    description: 'Butwal_composite_' + year,
    folder: 'butwal_lulc',
    region: aoi,
    scale: 30,
    crs: 'EPSG:32644',   // UTM zone 44N, the zone for Butwal
    maxPixels: 1e10
  });
});

// Reference land cover for checking your eye, not for training:
// ESA WorldCover 2021 at 10 m.
var worldcover = ee.ImageCollection('ESA/WorldCover/v200').first().clip(aoi);
Map.addLayer(worldcover, {}, 'ESA WorldCover 2021 (reference)', false);
