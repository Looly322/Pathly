// The historical balanced setting opens as relaxed without rebuilding its timeline.
export const normalizePace = value => value === 'efficient' ? 'efficient' : 'relaxed';
