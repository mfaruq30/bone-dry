// Uniform objects shared by the render engine and every custom material. Owner: lead.
// Materials must reference these exact objects (uniforms.uTime = shared.uTime), never copies,
// so the engine can update each value once per frame (or once per view) for everything.
import * as THREE from 'three';

export const shared = {
  uTime:       { value: 0 },                                   // seconds, wraps at 3600
  uSunDir:     { value: new THREE.Vector3(0.45, 0.62, 0.64).normalize() },   // world space, points TOWARDS the sun
  uSunColor:   { value: new THREE.Color(1.0, 0.86, 0.68) },    // linear
  uSkyColor:   { value: new THREE.Color(0.52, 0.42, 0.34) },   // linear, hemisphere fill
  uWaterY:     { value: -3.0 },                                // world height of the one reflective water plane
  uWind:       { value: new THREE.Vector2(0.8, 0.3) },         // world xz direction * strength (m/s / 10)
  // Dust fog, set per view by the engine before that view is drawn (players can be in different zones).
  uFogColor:   { value: new THREE.Color(0.80, 0.56, 0.36) },
  uFogDensity: { value: 0.0016 },                              // exp2 density per metre
  uFogHeight:  { value: new THREE.Vector2(0.0, 0.012) },       // x = base height (m), y = falloff per metre above it
};

// Scene layers. Cameras created by the engine see MAIN and NOREFLECT; the reflection camera sees MAIN only.
export const LAYER = { MAIN: 0, NOREFLECT: 1 };

// Dust-fog look per zone (linear colours). The engine blends towards the zone of each view's car.
export const ZONE_FOG = {
  scrapyard: { color: [0.80, 0.56, 0.36], density: 0.0015 },
  canyon:    { color: [0.74, 0.44, 0.27], density: 0.0026 },
  refinery:  { color: [0.55, 0.44, 0.36], density: 0.0022 },
  salt:      { color: [0.86, 0.78, 0.66], density: 0.0011 },
  dunes:     { color: [0.88, 0.62, 0.36], density: 0.0017 },
  swamp:     { color: [0.44, 0.50, 0.28], density: 0.0034 },
  lagoon:    { color: [0.62, 0.62, 0.52], density: 0.0018 },
  overlook:  { color: [0.82, 0.60, 0.42], density: 0.0013 },
};
