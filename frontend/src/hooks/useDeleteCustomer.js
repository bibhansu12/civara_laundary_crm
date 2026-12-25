import { useStore } from '../context/StoreContext';
import { useUI } from '../context/UIContext';
import { shopToday } from '../utils/subscriptions';

/** Ask, then delete a customer. Resolves to true when deleted. */
export function useDeleteCustomer() {
  const { db, deleteCustomer } = useStore();
  const ui = useUI();
  return async (customer) => {
    // Cancelled orders do not block the delete; they are removed with the customer (same rule on the server).
    const own = db.orders.filter((o) => o.customerId === customer.id);
    if (own.some((o) => o.status !== 'cancelled')) {
      ui.toast('Customers with orders cannot be deleted. Cancel or remove their orders first.', 'warning');
      return false;
    }
    const ownIds = new Set(own.map((o) => o.id));
    if (db.payments.some((p) => ownIds.has(p.orderId))) {
      ui.toast('This customer has payments on cancelled orders, so it cannot be deleted.', 'warning');
      return false;
    }
    if (db.subscriptions.some((s) => s.customerId === customer.id && s.status === 'active' && s.endDate >= shopToday())) {
      ui.toast('This customer has a running plan. Cancel the plan first.', 'warning');
      return false;
    }
    const ok = await ui.confirm({ title: `Delete ${customer.name}?`, message: own.length ? `This removes the customer, their messages and ${own.length} cancelled order${own.length > 1 ? 's' : ''}.` : 'This removes the customer and their messages.', confirmLabel: 'Delete customer' });
    if (!ok) return false;
    deleteCustomer(customer.id);
    ui.toast('Customer deleted', 'warning');
    return true;
  };
}
