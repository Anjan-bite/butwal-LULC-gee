// =====================================================================
// Butwal Urban Growth and Stormwater Runoff
// Step 5: Storm runoff for two years with the SCS Curve Number method
//
// Question: for the SAME design storm, how much more runoff does the
// 2025 land cover produce than the 2010 land cover?
//
//   land cover map  +  soil group  ->  Curve Number (CN) per pixel
//   CHIRPS rainfall 1981-2025     ->  design storms (2, 10, 50, 100 yr)
//   CN + storm                    ->  runoff depth Q per pixel, and volume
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

var lulcA = ee.Image('projects/' + PROJECT + '/assets/butwal_lulc_' + YEAR_A).clip(aoi);
var lulcB_observed = ee.Image('projects/' + PROJECT + '/assets/butwal_lulc_' + YEAR_B).clip(aoi);

// URBANIZATION-ONLY SCENARIO
// B = the YEAR_A map, with only the new built-up from YEAR_B added.
// Everything else (agri, forest, bare) is held at its YEAR_A state, so the
// runoff difference comes only from urban growth. This also keeps
// built-up permanent (built in YEAR_A stays built).
var lulcB = lulcA.where(lulcB_observed.eq(0), 0);

// ---------------------------------------------------------------------
// 1. Soil: hydrologic soil group (HSG) A, B, C or D
// HiHydroSoil v2.0, 250 m. Codes: 1 A, 2 B, 3 C, 4 D, 14 A/D, 24 B/D, 34 C/D
// Dual groups (A/D etc.) are treated as D (undrained), the usual
// conservative choice when drainage is unknown.
// Result: 0 = A, 1 = B, 2 = C, 3 = D
// ---------------------------------------------------------------------
var hsgRaw = ee.Image('projects/sat-io/open-datasets/HiHydroSoilv2_0/Hydrologic_Soil_Group_250m')
  .clip(aoi);
var hsg = hsgRaw.remap([1, 2, 3, 4, 14, 24, 34], [0, 1, 2, 3, 3, 3, 3], 2)  // unknown -> C
  .rename('hsg');

print('Soil codes found in study area (code: pixel count)',
      hsgRaw.reduceRegion({reducer: ee.Reducer.frequencyHistogram(),
                           geometry: aoi, scale: 250, maxPixels: 1e9}));

// ---------------------------------------------------------------------
// 2. Curve Number table (USDA TR-55)
//                          A    B    C    D
// built   residential 1/8 acre, 65% impervious
//                          77   85   90   92
// agri    row crops, straight row, good condition
//                          67   78   85   89
// forest  woods, good condition
//                          30   55   70   77
// bare    fallow, bare soil (riverbed gravel and sand)
//                          77   86   91   94
// ---------------------------------------------------------------------
var CN_TABLE = [77, 85, 90, 92,
                67, 78, 85, 89,
                30, 55, 70, 77,
                77, 86, 91, 94];

function curveNumber(lulc) {
  // row = land cover class, column = soil group -> index = 4 * class + soil
  var index = lulc.multiply(4).add(hsg);
  return index.remap(ee.List.sequence(0, 15), CN_TABLE).rename('CN');
}

var cnA = curveNumber(lulcA);
var cnB = curveNumber(lulcB);

function meanOf(img) {
  return img.reduceRegion({reducer: ee.Reducer.mean(), geometry: aoi,
                           scale: 30, crs: 'EPSG:32644', maxPixels: 1e10})
            .values().get(0);
}
print('Mean CN ' + YEAR_A, meanOf(cnA));
print('Mean CN ' + YEAR_B, meanOf(cnB));

// ---------------------------------------------------------------------
// 3. Design storms from CHIRPS daily rainfall, 1981-2025
// a) For each year, the largest one-day rainfall (annual maximum),
//    averaged over the study area.
// b) Fit a Gumbel distribution (method of moments) and read off the
//    rainfall for each return period T.
// c) Multiply by 1.13 to turn a fixed calendar-day total into a true
//    24-hour maximum (standard WMO correction).
// ---------------------------------------------------------------------
var chirps = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY').select('precipitation');

var years = ee.List.sequence(1981, 2025);
var annualMax = ee.FeatureCollection(years.map(function (y) {
  var maxImg = chirps.filter(ee.Filter.calendarRange(y, y, 'year')).max();
  var value = maxImg.reduceRegion({reducer: ee.Reducer.mean(), geometry: aoi,
                                   scale: 5000, maxPixels: 1e9}).get('precipitation');
  return ee.Feature(null, {year: y, max_daily_mm: value});
}));
print('Annual maximum daily rainfall (mm)', annualMax);

var stats = annualMax.reduceColumns(ee.Reducer.mean().combine(ee.Reducer.stdDev(), null, true),
                                    ['max_daily_mm']);
var mu = ee.Number(stats.get('mean'));
var sd = ee.Number(stats.get('stdDev'));
print('Annual max daily rainfall: mean and std dev (mm)', mu, sd);

function gumbelRain(T) {
  // K_T = -(sqrt(6)/pi) * (0.5772 + ln(ln(T / (T - 1))))
  var kT = ee.Number(T).divide(ee.Number(T).subtract(1)).log().log()
    .add(0.5772).multiply(-Math.sqrt(6) / Math.PI);
  return mu.add(kT.multiply(sd)).multiply(1.13);
}

// ---------------------------------------------------------------------
// 4. SCS runoff for one storm and one CN map
//    S  = 25400 / CN - 254          (potential retention, mm)
//    Ia = 0.2 S                     (initial abstraction, mm)
//    Q  = (P - Ia)^2 / (P + 0.8 S)  if P > Ia, else 0   (runoff, mm)
// ---------------------------------------------------------------------
function runoff(cn, P) {
  var S = ee.Image(25400).divide(cn).subtract(254);
  var Ia = S.multiply(0.2);
  var Pimg = ee.Image.constant(P);
  var Q = Pimg.subtract(Ia).pow(2).divide(Pimg.add(S.multiply(0.8)));
  return Q.where(Pimg.lte(Ia), 0).rename('Q_mm');
}

// Total runoff volume in million m3: sum of (Q in m x pixel area in m2)
function volumeMm3(Q) {
  return ee.Number(Q.divide(1000).multiply(ee.Image.pixelArea())
    .reduceRegion({reducer: ee.Reducer.sum(), geometry: aoi, scale: 30,
                   crs: 'EPSG:32644', maxPixels: 1e10}).values().get(0))
    .divide(1e6);
}

// ---------------------------------------------------------------------
// 5. Results table for each return period
// ---------------------------------------------------------------------
var PERIODS = [2, 10, 50, 100];

var results = ee.FeatureCollection(PERIODS.map(function (T) {
  var P = gumbelRain(T);
  var volA = volumeMm3(runoff(cnA, P));
  var volB = volumeMm3(runoff(cnB, P));
  return ee.Feature(null, {
    return_period_yr: T,
    rain_24h_mm: P.multiply(10).round().divide(10),
    volume_A_Mm3: volA.multiply(100).round().divide(100),
    volume_B_Mm3: volB.multiply(100).round().divide(100),
    increase_pct: volB.subtract(volA).divide(volA).multiply(1000).round().divide(10)
  });
}));
print('Runoff results (A = ' + YEAR_A + ', B = ' + YEAR_B + '; volumes in million m3)', results);

// ---------------------------------------------------------------------
// 6. Maps for the 10-year storm
// ---------------------------------------------------------------------
var P10 = gumbelRain(10);
var qA = runoff(cnA, P10);
var qB = runoff(cnB, P10);
var dQ = qB.subtract(qA).rename('dQ_mm');

Map.setOptions('SATELLITE');
Map.centerObject(aoi, 12);
Map.addLayer(ee.Image().paint(aoi, 0, 2), {palette: 'white'}, 'Study area (city boundary)');
Map.addLayer(hsg, {min: 0, max: 3, palette: ['1a9850', '91cf60', 'fee08b', 'd73027']},
             'Soil group (A green to D red)', false);
Map.addLayer(cnA, {min: 50, max: 95, palette: ['1a9850', 'ffffbf', 'd73027']}, 'CN ' + YEAR_A, false);
Map.addLayer(cnB, {min: 50, max: 95, palette: ['1a9850', 'ffffbf', 'd73027']}, 'CN ' + YEAR_B, false);
Map.addLayer(qB, {min: 0, max: 150, palette: ['f7fbff', '6baed6', '08306b']},
             '10-yr storm runoff ' + YEAR_B + ' (mm)', false);
Map.addLayer(dQ.updateMask(dQ.abs().gt(1)),
             {min: -50, max: 50, palette: ['2166ac', 'f7f7f7', 'b2182b']},
             'Change in 10-yr runoff (mm): red = more');

// ---------------------------------------------------------------------
// 7. Exports for the Python step and the GitHub repo
// ---------------------------------------------------------------------
Export.table.toDrive({
  collection: results,
  description: 'runoff_results_csv',
  folder: 'butwal_lulc',
  fileFormat: 'CSV',
  selectors: ['return_period_yr', 'rain_24h_mm', 'volume_A_Mm3', 'volume_B_Mm3', 'increase_pct']
});
Export.table.toDrive({
  collection: annualMax,
  description: 'chirps_annual_max_csv',
  folder: 'butwal_lulc',
  fileFormat: 'CSV',
  selectors: ['year', 'max_daily_mm']
});
Export.image.toDrive({
  image: cnA.addBands(cnB.rename('CN_B')).addBands(dQ).toFloat(),
  description: 'cn_and_runoff_change_tif',
  folder: 'butwal_lulc',
  region: aoi, scale: 30, crs: 'EPSG:32644', maxPixels: 1e10
});
