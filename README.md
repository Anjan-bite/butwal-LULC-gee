# Urban Growth and Stormwater Runoff in Butwal, Nepal (2010–2025)

**How much has urban expansion changed storm runoff in a fast-growing Nepali city?**

This project maps land use / land cover (LULC) in Butwal Sub-Metropolitan City for 2010 and 2025 from Landsat imagery with a Random Forest classifier in Google Earth Engine, then estimates how the observed urban growth changes design-storm runoff using the SCS Curve Number method. Figures and tables are produced in Python from the Earth Engine exports.

![Land cover of Butwal, 2010 and 2025](figures/fig1_lulc_maps.png)

> Author: Anjan Gaire Sharma, B.E. Civil Engineering (Pulchowk Campus, IOE)

---

## Key results

| | 2010 | 2025 | Change |
|---|---|---|---|
| Built-up area (km², observed maps) | 10.25 | 12.52 | **+2.27 (+22%)** |
| New built-up on former agricultural / bare land (km²) | | | **5.58** |
| Classification overall accuracy / Kappa | 0.875 / 0.83 | 0.90 / 0.86 | |

**Runoff, urbanization-only scenario** (2010 land cover + new built-up from 2025, same storm):

| Return period | 24-h rainfall (mm) | Runoff volume 2010 (million m³) | Runoff volume 2025 (million m³) | Increase |
|---|---|---|---|---|
| 2-yr | 141.7 | 8.42 | 8.47 | +0.5% |
| 10-yr | 191.8 | 12.83 | 12.88 | +0.4% |
| 50-yr | 235.6 | 16.84 | 16.89 | +0.3% |
| 100-yr | 254.2 | 18.56 | 18.61 | +0.3% |

![Urban growth 2010–2025](figures/fig3_urban_growth.png)

**Interpretation.** Built-up area grew by about half when new construction is counted (10.3 → 15.8 km² in the scenario), mostly on farmland. Yet the city-wide runoff *volume* for large daily storms rose by less than 1%, because (1) only about 6% of the city area changed, (2) farmland on Butwal's soils already has a high curve number (CN 85 vs 90 for residential), and (3) during very large storms even pervious land produces most of its rain as runoff. Urbanization is expected to matter more for **peak flow and timing** (faster drainage through paved surfaces and drains) and for **small, frequent storms**, which the daily-volume Curve Number method does not capture.

![Change in 10-year storm runoff](figures/fig6_runoff_change.png)

---

## Study area and data

| Data | Source | Use |
|---|---|---|
| Landsat 5, 7, 8, 9 Collection 2 Level-2 surface reflectance (30 m) | USGS, via Earth Engine | Dry-season (Oct–Apr) composites for 2010 and 2025 |
| SRTM 30 m elevation | NASA, via Earth Engine | Elevation and slope inputs |
| CHIRPS daily rainfall 1981–2025 (~5 km) | UCSB Climate Hazards Center | Annual maximum daily rainfall, design storms |
| HiHydroSoil v2.0 hydrologic soil groups (250 m) | FutureWater, via the Earth Engine community catalog | Soil group A–D for curve numbers |
| Municipal boundary of Butwal | Open Data Nepal (753 local units) | Study area: the 98.4 km² of Butwal's 101.7 km² inside the mapped Landsat extent |
| Google Earth Pro historical imagery (Dec 2009) and current imagery | Google / Maxar | Visual labeling of training points |

## Method

```
Landsat images (dry season)          your labeled points (built, agri, forest, bare)
  → cloud mask, scale, rename bands      → read 14 values under each point
  → median composite                     → training table (asset + CSV)
  → + NDVI, NDBI, MNDWI, seasonal NDVI,          │
      NIR texture, elevation, slope              ▼
                                   Random Forest (200 trees), 70/30 split
                                     → LULC maps 2010, 2025 + accuracy
                                                 │
                                   change analysis (areas, transitions)
                                                 │
     soil groups + TR-55 table → Curve Number per pixel
     CHIRPS annual maxima → Gumbel fit → 2, 10, 50, 100-yr storms
                                   → SCS runoff, 2010 vs urbanization-only 2025
```

1. **Composites** (`gee/01_landsat_composites.js`): Landsat Collection 2 surface reflectance, cloud and shadow masked from `QA_PIXEL`, dry season only (October–April, two seasons per epoch), median per pixel. Landsat 5 + 7 for 2010; Landsat 8 + 9 for 2025.
2. **Training data** (`gee/02_training_points.js`): points labeled on high-resolution imagery in four classes: built-up, agriculture, forest, and river channel / bare land. 2025: ~320 points drawn in Earth Engine. 2010: agriculture, forest and bare points reused from 2025; built-up points re-placed on December 2009 Google Earth Pro imagery, focusing on dense clusters, large buildings and warehouses.
3. **Classification** (`gee/03_classify.js`): 14 inputs per pixel (6 reflectance bands, NDVI, NDBI, MNDWI, 10th and 90th percentile NDVI over the season, 3×3 NIR standard deviation, elevation, slope). Random Forest with 200 trees, seeded 70/30 train/test split.
4. **Change analysis** (`gee/04_change_analysis.js`): class areas and a from–to transition matrix inside the municipal boundary.
5. **Runoff** (`gee/05_runoff.js`): curve numbers from USDA TR-55 by land cover and soil group; design storms from a Gumbel (method of moments) fit to CHIRPS annual maximum daily rainfall, multiplied by 1.13 to convert calendar-day totals to 24-hour maxima; SCS runoff `Q = (P − 0.2S)² / (P + 0.8S)`, `S = 25400/CN − 254` (mm).
6. **Figures and tables** (`notebooks/butwal_figures.ipynb`): reads the exported GeoTIFFs and CSVs, cuts them to the study area, recomputes class areas and transitions independently of Earth Engine (they agree within 0.02 km²), and draws all figures.

### Design storms

![Rainfall frequency](figures/fig5_rainfall_frequency.png)

Annual maximum daily rainfall over Butwal (CHIRPS, 1981–2025) averages 130 mm (standard deviation 30 mm). The method-of-moments Gumbel fit gives 24-hour design storms of 142, 192, 237 and 255 mm for the 2, 10, 50 and 100-year return periods. It slightly underestimates the 4–15-year events and overestimates the two largest years; a GEV fit is a possible refinement.

![Annual maximum daily rainfall](figures/fig4_annual_max_rainfall.png)

### Curve numbers used (TR-55)

| Land cover | TR-55 cover type | A | B | C | D |
|---|---|---|---|---|---|
| Built-up | Residential, 1/8 acre (65% impervious) | 77 | 85 | 90 | 92 |
| Agriculture | Row crops, straight row, good | 67 | 78 | 85 | 89 |
| Forest | Woods, good | 30 | 55 | 70 | 77 |
| River channel / bare | Fallow, bare soil | 77 | 86 | 91 | 94 |

Dual soil groups (A/D, B/D, C/D) were treated as D.

## Accuracy

Overall accuracy and Kappa on a held-out 30% of points:

| Year | Overall accuracy | Kappa | Built-up producer's / user's accuracy |
|---|---|---|---|
| 2010 | 0.875 | 0.83 | 85% / 74% |
| 2025 | 0.90 | 0.86 | 79% / 90% |

Adding seasonal NDVI and texture raised 2025 accuracy from 0.80 to 0.90, mainly by separating built-up from fallow fields.

![Index values at the training points](figures/fig7_training_signatures.png)

### Land cover change (km²), Butwal study area

| | 2010 | 2025 | Change |
|---|---|---|---|
| Built-up | 10.25 | 12.52 | +2.27 (+22%) |
| Agriculture | 36.78 | 31.51 | −5.27 (−14%) |
| Forest | 45.61 | 49.19 | +3.58 (+8%) |
| River channel / bare | 5.77 | 5.19 | −0.58 (−10%) |

From–to transitions (rows 2010, columns 2025, km²):

| 2010 \ 2025 | Built-up | Agriculture | Forest | River / bare |
|---|---|---|---|---|
| Built-up | 6.93 | 1.86 | 0.04 | 1.42 |
| Agriculture | 3.43 | 28.78 | 3.71 | 0.86 |
| Forest | 0.04 | 0.19 | 45.21 | 0.18 |
| River / bare | 2.12 | 0.68 | 0.23 | 2.74 |

![Area by land cover class](figures/fig2_class_areas.png)

## Design decisions and why

- **Water merged with bare land.** The dry-season Tinau channel (about 20–40 m wide) is narrower than a 30 m pixel; points on visible water had mean MNDWI below 0 (sand and vegetation dominated), so a separate water class could not be trained reliably.
- **Urbanization-only scenario for runoff.** Comparing the two observed maps mixes urban growth with other changes, including about 3.7 km² of agriculture → forest that is partly real (community forestry) and partly a sensor effect (Landsat 5/7 vs 8), and with classification errors (about 3.3 km² of apparent built → agriculture / bare, which is not physically plausible). The scenario keeps the 2010 map and adds only pixels classified built-up in 2025, which isolates the effect of urban growth and treats built-up as permanent.
- **Study area = Butwal Sub-Metropolitan City.** Clipping to the municipal boundary removes most stream-gravel channels in the surrounding hills that were confused with built-up.

## Limitations

- **30 m resolution.** Small houses, narrow roads (<30 m) and mixed pixels are not resolved; built-up and bare gravel / sand are spectrally similar.
- **Different sensors.** 2010 uses Landsat 5/7, 2025 uses Landsat 8/9; each year has its own classifier, but small radiometric differences remain.
- **Reused training points.** 2010 agriculture, forest and bare points were reused from 2025 without per-point checking.
- **No runoff validation.** There are no discharge observations for Butwal's urban drainage, so runoff is modeled, not measured. TR-55 curve numbers were developed for US conditions.
- **CHIRPS rainfall** (~5 km) is known to underestimate extreme rainfall in parts of Nepal's hills; the 1.13 daily-to-24-hour factor is a general correction.
- **Volume only.** The daily Curve Number method does not represent peak flow, drainage networks or time of concentration.
- **Western tip of Butwal not mapped.** 3.3 km² (3%) of the municipality, mostly farmland, lies west of the Landsat extent used (83.38 °E).
- **Tilottama not included.** Much of the newest growth is south of Butwal in Tilottama Municipality, which extends beyond the mapped area.

## Possible extensions

- Add Tilottama and 2000 imagery for a 25-year record.
- Correct class areas for map error (Olofsson et al., 2014, good-practice area estimation).
- Compare Random Forest with gradient boosting and SVM.
- Model peak flow with a rainfall–runoff model (e.g. HEC-HMS) for Butwal's urban catchments.
- Sensitivity of results to the built-up curve number (dense commercial, CN 94 on soil C).

## Repository structure

```
butwal-urban-runoff/
├── README.md
├── gee/            Earth Engine scripts (JavaScript), run in order 01 → 05
├── data/           exported tables (training points, transitions, runoff, rainfall)
├── figures/        maps and charts (made by the notebook)
├── notebooks/      Python analysis and figures
└── environment.yml conda environment for the notebook
```

## How to reproduce

1. Create an Earth Engine account and Cloud project; set `PROJECT` at the top of each script.
2. Run `gee/01` to inspect composites, `gee/02` to draw and export training points (repeat per year), `gee/03` to classify and export each year's map, then `gee/04` and `gee/05`.
3. Upload a municipal boundary shapefile and set `BOUNDARY` in scripts 04 and 05.
4. Export the GeoTIFFs and CSVs to Google Drive, then:
   ```
   conda env create -f environment.yml
   conda activate butwal
   jupyter lab notebooks/butwal_figures.ipynb
   ```
   Set `DATA_DIR` in the first code cell to your export folder and run all cells.

Note: Earth Engine writes masked pixels as 0 in GeoTIFF exports, which is also the built-up class code. The notebook removes them by cutting to the exact mapped rectangle; for new exports, `.unmask(255)` before exporting avoids the issue.

## References

- Funk, C. et al. (2015). The climate hazards infrared precipitation with stations — a new environmental record for monitoring extremes. *Scientific Data*, 2, 150066.
- Olofsson, P. et al. (2014). Good practices for estimating area and assessing accuracy of land change. *Remote Sensing of Environment*, 148, 42–57.
- USDA Soil Conservation Service (1986). *Urban Hydrology for Small Watersheds*, Technical Release 55.
- Breiman, L. (2001). Random forests. *Machine Learning*, 45, 5–32.
