import { apiGet } from './api';
import { layoutCounts } from './mockData';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';

// Counts for sidebar and topbar badges.
export async function getLayoutCounts() {
  if (USE_MOCK) return layoutCounts;
  return apiGet('/layout/counts');
}