# Texture credits

Everything here is CC0 1.0 (public domain dedication): free to use, change and ship, no credit required. We credit anyway.
Licence pages read on 2026-12-24: https://polyhaven.com/license and https://docs.ambientcg.com/license/ . Each asset's own page also states CC0.

| File | Made from | Author | Source |
|---|---|---|---|
| `textures/cliff.jpg` (1024) | Cliff Side | James Ray Cock, Dario Barresi (photos), Jenelle van Heerden (processing) | https://polyhaven.com/a/cliff_side |
| `textures/rock.jpg` (1024) | Rock Boulder Cracked | Dimitrios Savva (photos), Dario Barresi (processing) | https://polyhaven.com/a/rock_boulder_cracked |
| `textures/gravel.jpg` (512) | Dry Ground Rocks | Rob Tuytel | https://polyhaven.com/a/dry_ground_rocks |
| `textures/sand.jpg` (512) | Ground 098 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Ground098 |
| `textures/rust.jpg` (512) | Metal Plates 012 | ambientCG (Lennart Demes) | https://ambientcg.com/a/MetalPlates012 |

These are data for `js/render/photo.js`, not pictures to look at. Each file packs the publisher's 1K set into one JPG, rows stored from bottom to top:

- Stone, sand and gravel: red and green are the OpenGL normal map (x and y), blue is height. Height is the normal map integrated, mixed with the brightness of the colour photo (cliff 45 : 55, rock 50 : 50, gravel 35 : 65, sand height only). Gravel also lost its large soft patches, so the tile does not show.
- Rust: red is how orange the photo is, green its brightness.
