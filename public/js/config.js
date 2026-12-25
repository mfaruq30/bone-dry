// Shared constants for every module. Owner: lead (do not edit from an agent task).
export const GAME_TITLE = 'BONE DRY';
export const MAX_HUMANS = 4;
export const GRID_SIZE = 8;                 // cars on the grid: humans + AI
export const SIM_HZ = 120;
export const DT = 1 / SIM_HZ;
export const PORT = 8377;

// Colour-blind-safe player colours, each paired with a shape so colour is never the only cue.
export const PLAYER_COLORS = ['#F0E442', '#FF4FA3', '#35D6E8', '#2B6BFF'];
export const PLAYER_SHAPES = ['triangle', 'square', 'circle', 'diamond'];
export const PLAYER_NAMES = ['P1', 'P2', 'P3', 'P4'];
// AI cars: muted so the four humans always read first.
export const AI_COLORS = ['#B9B2A3', '#8C7B6B', '#A3542E', '#6E7F6A', '#7D6A8C', '#9A8F4B', '#5F7C8A', '#8A5F5F'];

export const DEFAULT_SETTINGS = { laps: 3, aiCount: 3 /* bot drivers besides the people; -1 = fill the grid to 8 */, difficulty: 'normal', quality: 'high', shake: 1, music: 0.6, sfx: 0.9 };
