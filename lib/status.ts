import type { StationStatus } from './types';

export const STATUS_LABEL: Record<StationStatus, string> = {
  operational: 'Operational',
  busy: 'Busy',
  offline: 'Offline',
  unknown: 'Unverified',
};

export const STATUS_COLOR: Record<StationStatus, string> = {
  operational: 'var(--st-ok)',
  busy: 'var(--st-busy)',
  offline: 'var(--st-off)',
  unknown: '#71717A',
};
