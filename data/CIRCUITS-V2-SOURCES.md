# Circuit scenery and terrain sources

Monza, Las Vegas, Silverstone and Spa-Francorchamps share the metre projection and stationing in `src/race/track.ts`. The Blender exporter samples that centreline every two metres.

Silverstone uses 135 vertices from Tomislav Bacinger’s MIT-licensed [British Grand Prix geometry](https://github.com/bacinger/f1-circuits/blob/master/circuits/gb-1948.geojson). The projected lap measures 5,884.036 m against the published 5,891 m. The control line is 3,365 m from the first vertex. Corner stations reference vertices downstream from that line. The Britannia pavilion and heritage displays are original scenic interpretations.

The 59 Silverstone samples in `silverstone-dem-source.json` range from 144 to 158 m above sea level. Sampling begins at the Hamilton Straight control line. [OpenTopoData Mapzen dataset](https://www.opentopodata.org/datasets/mapzen/)

## Elevation

`*-dem-source.json` records the actual request URL and response from [OpenTopoData's Mapzen API](https://www.opentopodata.org/datasets/mapzen/), sampled at roughly 100 m along the race path. Mapzen terrain is a composite, **not track-level LiDAR or a road survey**. Source and attribution: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) and [Tilezen source attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Underlying datasets retain their individual terms. The downloaded samples are retained for reproducibility.

Median filtering and a Gaussian kernel suppress likely canopy/building artefacts; periodic cubic interpolation closes the lap smoothly. Cars, cameras, sparks and the Blender road use the identical profile. This gives broad grades around Lesmo/Ascari/Parabolica and the Vegas streets, **not verified corner camber, bumps or exact gradients**. Elevation currently affects visualization, not the authoritative longitudinal force model. Vegas is relatively flat, not perfectly level: the official [2024 media kit](https://www.fia.com/sites/default/files/2024-officialmediakit_booklet-digital-11.15.24.pdf), page 14, lists nonzero maximum street slopes. These maximum slopes were not imposed on the downloaded profile.

## Photographic comparison references

Downloaded locally under ignored `reference/circuits/`. These photos are reference-only, not bundled textures or game assets. The local review contact sheets show labelled, reduced excerpts alongside our renders; they are not matched-camera photographs or an architectural survey.

- Monza operator's [2025 hospitality brochure](https://www.monzanet.it/wp-content/uploads/2025/03/2025-Experience-HU-brochure-ENG.pdf): grandstand supports, pit frontage, glass hospitality tower, kerb/asphalt detail. Pages 8, 15 and 17, one-based PDF pages. Rights retained by Monzanet/photographers.
- [Prima Monza Parabolica photograph](https://primamonza.it/media/2019/03/21909266_GP-Parabolica.jpg), from its [2019 event report](https://primamonza.it/attualita/per-la-festa-dellautomobilista-lautodromo-punta-a-una-parata-da-record/): sweeping bend, outside gravel, dense park woodland and inside spectator areas. This is an older photograph; it does not establish the current kerb specification.
- [Monza operator's circuit page](https://www.monzanet.it/tracciato-pista-monza/) confirms 5,793 m. Its linked `Monza_parabolica.jpg` is a historical banking photograph: inspected and explicitly **not used as a modern layout reference**.
- [BBC Sphere race-night photo](https://c.files.bbci.co.uk/4f6f/live/672b79d0-a5b9-11ef-8860-8b2612f9752e.jpg): spherical display, floodlit lattice bridge, close concrete walls and mesh fencing. Photographer/rightsholder retains rights.
- [Getty / Road & Track Strip aerial](https://hips.hearstapps.com/hmg-prod/images/gettyimages-1806155924-6583efa405c92.jpg): amber hotel bands, tower lattice, lake/fountains and white track corridor. Reference only.
- [Official Las Vegas 2024 media kit](https://www.fia.com/sites/default/files/2024-officialmediakit_booklet-digital-11.15.24.pdf), page 60: photographed pit complex, three storeys plus roof, covered stands, dense illumination. Its branding is not copied into the models.

All generated texture atlases and Blender circuit models are original. Fictional NEXUS/Jev signage replaces real sponsors. Hotel footprints/landmark positions are approximate geographic anchors, not surveyed architecture. Barrier setbacks, runoff footprints and grandstand positions remain approximations. The pre-existing asphalt/grass/HDRI sources and licences remain in the README; no reference photograph is used as a PBR map.

## Grandstands and spectator banks

The venue plans determine the sequence of spectator areas and the side from which fans watch. The Silverstone plan distinguishes Village A and B, The Loop, the Wellington enclosure, Luffield Corner, Woodcote, the national pits, Copse, Becketts, Stowe, Vale and Club. The operator's covered-seating list informs the roof choices. [Silverstone 2025 venue map](https://www.silverstone.co.uk/sites/default/files/pdf/British%20Grand%20Prix%202025%20Map.pdf) · [Silverstone covered grandstands](https://help.silverstone.co.uk/hc/en-gb/articles/39070476165277--Which-Grandstands-Are-Covered)

Monza's map distinguishes Biassono 7 on the approach to the first chicane from the general-admission bank in Curva Grande. It places Lesmo 2 Interno, Serraglio and the internal Ascari sections on the infield side. Its roof symbols identify Centrale, Laterale Sinistra/Destra, Uscita Ascari A and Vedano as covered. [Monza 2025 grandstand map and roof key, pages 1 and 5](https://www.monzanet.it/wp-content/uploads/2025/05/GP_F1_2025_LISTINO_PREZZI_05_12-1.pdf)

Front-row centres, signed offsets, bay counts and roof families are recorded in [the stand layout](../scripts/blender/grandstands.py). Positive offset is driver's right. Stations follow the project's control lines. Hamilton Straight A/B and Monza's finish-line bleachers face the existing simulated pit complexes, which occupy driver's left. The other Monza straight galleries sit on driver's left farther along the straight. Distances, seating capacities and the architecture are scaled scenic interpretations. The stand generator checks its footprints against all track legs, the modeled barriers, the terrain and the surrounding venue meshes. All spectator, flag and grandstand geometry is original.

## Spa-Francorchamps

The Belgian centreline contains 153 coordinates including the closing point (152 segments). The unscaled projection measures 6,985.717 m against the published 7,004 m. The simulation control line is 102 m downstream of the first vertex, on the straight between Bus Stop and La Source. The 14 garage modules and the service lane sit on the driver's right. The simulated pit exit tapers back onto the approach to La Source. [MIT-licensed source geometry](https://github.com/bacinger/f1-circuits/blob/master/circuits/be-1925.geojson) · [Operator paddock map](https://www.spa-francorchamps.be/assets/e70cff50-ae5d-4aaa-896b-54c8a953a357/all-plan-acces.pdf#page=4)

| Turns | Apex stations from control line (m) |
| --- | --- |
| T1 La Source | 145 |
| T2 Eau Rouge, T3–4 Raidillon | 806, 898, 1,040 |
| T5–6 Les Combes, T7 Malmedy | 2,174, 2,264, 2,407 |
| T8 Bruxelles, T9 Speaker’s Corner | 2,800, 3,044 |
| T10–11 Pouhon | 3,591, 3,806 |
| T12–13 Fagnes | 4,274, 4,429 |
| T14 Campus / Stavelot, T15 Paul Frère | 4,704, 4,932 |
| T16–17 Blanchimont | 5,638, 5,949 |
| T18–19 Bus Stop | 6,490, 6,548 |

Sector timing is 145 m before T5 and 48 m before T15. The Kemmel trap is 30 m after T4. The two DRS detections are 240 m before T2 and 160 m before T18, with activations 230 m after T4 and 30 m after T19. These are the event-map rules used for this simulation. [FIA Belgian event map, 2023, page 2](https://www.fia.com/sites/default/files/decision-document/2023%20Belgian%20Grand%20Prix%20-%20Event%20Notes%20-%20Circuit%20Map%2C%20Pit%20Lane%20and%20Red%20Zone.pdf)

The 70 samples start at the simulation control line and are 99.796 m apart. They span 363–469 m above sea level. A circular three-point kernel (0.15, 0.70, 0.15) retains the narrow Eau Rouge valley before periodic cubic interpolation. Scenery, car pitch and cameras use the same heights relative to the control line. The packed response and request URL are in `spa-francorchamps-dem-source.json`. [Mapzen terrain data](https://www.opentopodata.org/datasets/mapzen/)

The operator identifies covered seating at the Raidillon crest and Endurance straight, exposed seating at Pouhon and bronze viewing areas around the circuit. The model uses a raised, glazed plinth and cantilevered roof at Raidillon, an Endurance stand with adjoining terraces, and black, yellow and red runoff bands at Raidillon and Bus Stop. The grandstands, hillside friterie, timing chalet and sector radar are original interpretations. The shower front and its timings are simulation parameters. [Spa spectator guide](https://www.spagrandprix.com/en/news/16_where-to-sit-at-the-belgian-grand-prix) · [Operator runoff reference](https://www.spa-francorchamps.be/fr/news/275_la-piste-de-spa-francorchamps-se-pare-de-nouvelles-couleurs)

Standard Spa races start dry. The showcase shower enters Sector 1 at 55 seconds of racing time and clears at 205 seconds. Explicit race-control weather commands take precedence. Driving sessions with a chosen forecast use that forecast.
