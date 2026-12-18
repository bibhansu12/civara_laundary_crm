import { apiGet } from './api';
import { orders as mockOrders } from './mockData';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';

export async function getOrders({ status = 'all' } = {}) {
  if (USE_MOCK) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return status === 'all' ? mockOrders : mockOrders.filter((o) => o.status === status);
  }
  const query = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;
  return apiGet(`/orders${query}`);
}