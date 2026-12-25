// Loads the visual side of every zone. Each file exports { id, build(ctx) }.
export const ZONE_FILES = ['scrapyard', 'canyon', 'refinery', 'salt', 'dunes', 'swamp', 'lagoon', 'overlook'];
export const loadZone = (id) => import(`./${id}.js`).then((m) => m.default);
export const loadZones = () => Promise.all(ZONE_FILES.map(loadZone));
