import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { DEFAULT_SETTINGS } from '../data/seed';
import { computeTotals, tripKey, tripOptions } from '../utils/pricing';
import { dateKey, uid } from '../utils/format';
import { subscriptionUsage } from '../utils/subscriptions';
import { canAssignRider, customerIds } from '../utils/constants';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, getToken } from '../services/api';

export const StoreContext = createContext(null);

/** Shape shown while signed out / before the first server load. */
export function createEmptyDb() {
  return {
    version: 2,
    settings: structuredClone(DEFAULT_SETTINGS),
    services: [],
    garments: [],
    addons: [],
    coupons: [],
    plans: [],
    subscriptions: [],
    customers: [],
    staff: [],
    orders: [],
    payments: [],
    inventory: [],
    stockMoves: [],
    expenses: [],
    attendance: [],
    tasks: [],
    messages: [],
    notifications: [],
    pickupRequests: [],
    warehouseTrips: [],
    riderEarnings: [],
  };
}

const catalogOf = (db) => ({ services: db.services, addons: db.addons, billing: db.settings.billing });

function recalc(db, order) {
  const coupon = order.couponCode ? db.coupons.find((c) => c.code === order.couponCode) : null;
  const sub = order.subscriptionId ? db.subscriptions.find((s) => s.id === order.subscriptionId) : null;
  order.totals = computeTotals(order.items, catalogOf(db), {
    express: order.express,
    discountType: order.discountType,
    discountValue: order.discountValue,
    coupon,
    extraCharge: order.extraCharge,
    plan: sub ? subscriptionUsage(sub, db.orders, order.id) : null,
    ...tripOptions(order),
  });
  order.total = order.totals.total;
}

/** Voiding the sale payment undoes the plan; voiding money paid later only reopens its balance. */
export const undoesPlan = (p, payments) => p.kind === 'subscription' && !p.installment
  && !payments.some((x) => x.id !== p.id && x.kind === 'subscription' && x.subscriptionId === p.subscriptionId);

const apiPathFor = (col) => (col === 'staff' ? '/staff' : `/${col}`);

// Order fields that change the bill; mirrors PRICING_ORDER_FIELDS on the backend.
const ORDER_PRICING_FIELDS = [
  'customerId', 'items', 'express', 'discountType', 'discountValue', 'couponCode',
  'deliveryChargeOverride', 'extraCharge', 'pickup', 'delivery', 'subscriptionId',
];

/** A new rider, date or address never changes the bill; adding or removing a run or its charge does. */
const changesBill = (patch, before, order) => ORDER_PRICING_FIELDS.some((field) => field in patch
  && (['pickup', 'delivery'].includes(field) ? before !== tripKey(order) : true));

export function StoreProvider({ children }) {
  const [db, setDbState] = useState(createEmptyDb);
  const dbRef = useRef(db);
  const actorRef = useRef(null);

  // Sequential API queue: optimistic UI stays synchronous while writes reach
  // the backend in order. On failure we resync from the server once idle.
  const queueRef = useRef(Promise.resolve());
  const queuedRef = useRef(0);
  const failedRef = useRef(false);
  const syncingRef = useRef(false);
  const notifySyncRef = useRef(false);
  const writesRef = useRef(0); // counts every write, so a slow refresh never overwrites a newer change

  const setDb = useCallback((next) => {
    const value = typeof next === 'function' ? next(dbRef.current) : next;
    dbRef.current = value;
    setDbState(value);
  }, []);

  const reportError = useCallback((err) => {
    const message = err?.message || 'Something went wrong.';
    window.dispatchEvent(new CustomEvent('civara:api-error', { detail: { message } }));
  }, []);

  const resync = useCallback(async () => {
    if (!getToken() || syncingRef.current) return;
    syncingRef.current = true;
    try {
      const state = await apiGet('/state');
      // Only reconcile when no further optimistic writes are still queued.
      if (queuedRef.current === 0 && getToken()) {
        failedRef.current = false;
        notifySyncRef.current = false;
        setDb(state);
      }
    } catch {
      failedRef.current = false;
    } finally {
      syncingRef.current = false;
    }
  }, [setDb]);

  // Server-generated notifications (new order, money received, order ready, low stock)
  // carry server ids, so refresh the list once writes settle instead of
  // inventing ids the mark-read endpoint would not recognise.
  const refreshNotifications = useCallback(async () => {
    if (!getToken() || syncingRef.current || queuedRef.current > 0 || failedRef.current || !notifySyncRef.current) return;
    syncingRef.current = true;
    let applied = false;
    try {
      const list = await apiGet('/notifications');
      if (queuedRef.current === 0 && !failedRef.current && getToken()) {
        notifySyncRef.current = false;
        const draft = structuredClone(dbRef.current);
        draft.notifications = Array.isArray(list) ? list : [];
        setDb(draft);
        applied = true;
      }
    } catch {
      notifySyncRef.current = false;
    } finally {
      syncingRef.current = false;
      if (!applied && notifySyncRef.current && queuedRef.current === 0 && !failedRef.current && getToken()) {
        refreshNotifications();
      }
    }
  }, [setDb]);

  const enqueue = useCallback((task, { notifications = false } = {}) => {
    queuedRef.current += 1;
    writesRef.current += 1;
    queueRef.current = queueRef.current.then(async () => {
      try {
        await task();
        if (notifications) notifySyncRef.current = true;
      } catch (err) {
        failedRef.current = true;
        reportError(err);
      } finally {
        queuedRef.current -= 1;
        if (queuedRef.current === 0) {
          if (failedRef.current) resync();
          else if (notifySyncRef.current) refreshNotifications();
        }
      }
    });
    return queueRef.current;
  }, [refreshNotifications, reportError, resync]);

  /** Wait for all queued writes to finish. */
  const flush = useCallback(() => queueRef.current.catch(() => {}), []);

  /** Load the authoritative snapshot from the API. */
  const reload = useCallback(async () => {
    try {
      const state = await apiGet('/state');
      failedRef.current = false;
      notifySyncRef.current = false;
      setDb(state);
      return state;
    } catch {
      return null;
    }
  }, [setDb]);

  /** Quietly fetch changes from other devices; skipped while this device has writes of its own. */
  const refresh = useCallback(async () => {
    if (!getToken() || syncingRef.current || queuedRef.current > 0) return;
    const writes = writesRef.current;
    try {
      const state = await apiGet('/state');
      if (getToken() && writes === writesRef.current && !failedRef.current) setDb(state);
    } catch {
      // Offline for a moment: the next refresh tries again.
    }
  }, [setDb]);

  const resetState = useCallback(() => {
    failedRef.current = false;
    notifySyncRef.current = false;
    setDb(createEmptyDb());
  }, [setDb]);

  // Run an optimistic mutation against a deep copy; callers get the result
  // back synchronously, exactly like the old localStorage store.
  const mutate = useCallback((fn) => {
    const draft = structuredClone(dbRef.current);
    const result = fn(draft);
    setDb(draft);
    return result === undefined ? undefined : structuredClone(result);
  }, [setDb]);

  const actions = useMemo(() => {
    const by = () => actorRef.current ?? null;

    const applyPayment = (d, { id = uid('pay'), orderId = null, customerId, amount, method, note = '', kind = 'order', subscriptionId = null, heldBy = null }) => {
      const value = Math.round(Number(amount));
      if (!value || value <= 0) return null;
      const customer = d.customers.find((c) => c.id === customerId);
      if (method === 'wallet' && customer) customer.wallet = Math.max(0, Number(customer.wallet || 0) - value);
      if (kind === 'topup' && customer) customer.wallet = Number(customer.wallet || 0) + value;
      const payment = { id, orderId: orderId || null, ...(kind === 'subscription' ? { subscriptionId, installment: true } : {}), customerId, amount: value, method, at: new Date().toISOString(), note, by: by(), kind, ...(heldBy ? { heldBy } : {}) };
      d.payments.unshift(payment);
      if (orderId) {
        const order = d.orders.find((o) => o.id === orderId);
        if (order) order.paid = Number(order.paid || 0) + value;
      }
      return payment;
    };

    const setStatus = (d, order, status, note = '') => {
      if (!order || order.status === status) return;
      const from = order.status;
      order.status = status;
      order.history.push({ at: new Date().toISOString(), status, by: by(), note });
      if (from === 'scheduled' && order.pickup) order.pickup.done = true;
      if (from === 'cancelled' && order.subscriptionId) recalc(d, order);
      if (status === 'delivered' || status === 'completed') {
        if (order.delivery) order.delivery.done = true;
        order.rack = '';
        const customer = d.customers.find((c) => c.id === order.customerId);
        if (customer && !order.pointsAwarded) {
          customer.points = Number(customer.points || 0) + Math.floor(order.total / 100) * Number(d.settings.billing.loyaltyEarnPer100 || 0);
          order.pointsAwarded = true;
        }
      }
    };

    return {
      setActor: (staffId) => { actorRef.current = staffId; },
      reload,
      refresh,
      resetState,
      flush,

      add: (col, obj, prefix = col.slice(0, 3)) => {
        const id = uid(prefix);
        const item = { id, ...obj };
        const apiItem = structuredClone(item);
        // Login passwords are sent to the API only, never kept in the UI state.
        if (col === 'staff') delete item.password;
        mutate((d) => {
          d[col].unshift(structuredClone(item));
        });
        enqueue(() => apiPost(apiPathFor(col), apiItem));
        return structuredClone(item);
      },

      update: (col, id, patch) => {
        let effective = patch;
        if (typeof patch === 'function') {
          const current = dbRef.current[col].find((x) => x.id === id);
          effective = current ? patch(structuredClone(current)) : {};
        }
        const optimistic = col === 'staff' && effective && 'password' in effective
          ? Object.fromEntries(Object.entries(effective).filter(([key]) => key !== 'password'))
          : effective;
        const result = mutate((d) => {
          const item = d[col].find((x) => x.id === id);
          if (!item) return undefined;
          const before = tripKey(item);
          Object.assign(item, optimistic);
          if (col === 'orders' && changesBill(effective ?? {}, before, item)) recalc(d, item);
          if (col === 'staff' && item.email === '') {
            delete item.email;
            delete item.passwordHash;
          }
          return item;
        });
        enqueue(() => apiPatch(`${apiPathFor(col)}/${encodeURIComponent(id)}`, effective ?? {}));
        return result;
      },

      remove: (col, id) => {
        mutate((d) => {
          d[col] = d[col].filter((x) => x.id !== id);
        });
        enqueue(() => apiDelete(`${apiPathFor(col)}/${encodeURIComponent(id)}`));
      },

      updateSettings: (section, patch) => {
        mutate((d) => {
          if (section === 'slots') d.settings.slots = [...patch];
          else if (section === 'permissions') d.settings.permissions = { ...d.settings.permissions, ...patch };
          else if (section) d.settings[section] = Array.isArray(patch) ? [...patch] : { ...d.settings[section], ...patch };
          else Object.assign(d.settings, patch);
        });
        enqueue(() => apiPatch('/settings', { section: section ?? null, patch }));
      },

      // draft: { customerId, items, express, dueAt, discountType, discountValue, couponCode,
      //          deliveryChargeOverride, extraCharge, extraChargeNote, pickup, delivery, rack, notes, status, payment: {amount, method} }
      createOrder: (draft) => {
        const orderId = uid('ord');
        const payAmount = Number(draft.payment?.amount || 0);
        const payId = payAmount > 0 ? uid('pay') : null;
        const status = draft.status ?? 'received';
        const order = mutate((d) => {
          const n = d.settings.billing.nextNumber;
          d.settings.billing.nextNumber = n + 1;
          const created = {
            id: orderId,
            number: `${d.settings.billing.prefix}-${n}`,
            customerId: draft.customerId,
            subscriptionId: draft.subscriptionId ?? null,
            createdAt: new Date().toISOString(),
            dueAt: draft.dueAt,
            status,
            express: Boolean(draft.express),
            items: structuredClone(draft.items ?? []),
            totals: null,
            total: 0,
            paid: 0,
            discountType: draft.discountType ?? 'percent',
            discountValue: Number(draft.discountValue || 0),
            couponCode: draft.couponCode ?? '',
            deliveryChargeOverride: draft.deliveryChargeOverride ?? null,
            extraCharge: Number(draft.extraCharge || 0),
            extraChargeNote: draft.extraChargeNote ?? '',
            pickup: draft.pickup ? structuredClone(draft.pickup) : null,
            delivery: draft.delivery ? structuredClone(draft.delivery) : null,
            rack: draft.rack ?? '',
            notes: draft.notes ?? '',
            history: [{ at: new Date().toISOString(), status, by: by(), note: status === 'scheduled' ? 'Pickup booked' : 'Order created at counter' }],
            createdBy: by(),
            cancelReason: '',
          };
          recalc(d, created);
          d.orders.unshift(created);
          if (payId) {
            applyPayment(d, {
              id: payId,
              orderId: created.id,
              customerId: created.customerId,
              amount: Math.min(payAmount, created.total),
              method: draft.payment.method,
            });
          }
          return created;
        });
        const body = {
          id: orderId,
          customerId: draft.customerId,
          subscriptionId: draft.subscriptionId ?? null,
          items: draft.items ?? [],
          express: Boolean(draft.express),
          dueAt: draft.dueAt,
          status,
          discountType: draft.discountType ?? 'percent',
          discountValue: Number(draft.discountValue || 0),
          couponCode: draft.couponCode ?? '',
          deliveryChargeOverride: draft.deliveryChargeOverride ?? null,
          extraCharge: Number(draft.extraCharge || 0),
          extraChargeNote: draft.extraChargeNote ?? '',
          pickup: draft.pickup ?? null,
          delivery: draft.delivery ?? null,
          rack: draft.rack ?? '',
          notes: draft.notes ?? '',
          payment: payId ? { id: payId, amount: payAmount, method: draft.payment.method } : null,
        };
        enqueue(() => apiPost('/orders', body), { notifications: true });
        return order;
      },

      editOrder: (id, patch) => {
        const result = mutate((d) => {
          const order = d.orders.find((o) => o.id === id);
          if (!order) return null;
          Object.assign(order, structuredClone(patch));
          recalc(d, order);
          order.history.push({ at: new Date().toISOString(), status: order.status, by: by(), note: 'Order details edited' });
          return order;
        });
        enqueue(() => apiPut(`/orders/${encodeURIComponent(id)}`, patch));
        return result;
      },

      setOrderStatus: (id, status, note) => {
        const result = mutate((d) => {
          const order = d.orders.find((o) => o.id === id);
          setStatus(d, order, status, note);
          return order;
        });
        enqueue(() => apiPost(`/orders/${encodeURIComponent(id)}/status`, { status, note: note ?? '' }), { notifications: status === 'ready' });
        return result;
      },

      setOrdersStatus: (ids, status, note = '') => {
        mutate((d) => {
          ids.forEach((id) => setStatus(d, d.orders.find((o) => o.id === id), status, note));
        });
        enqueue(() => apiPost('/orders/bulk-status', { ids, status, note }), { notifications: status === 'ready' });
      },

      /** Give one rider the pickup or delivery ('pickup' | 'delivery') of many orders; when: { date, slot }, else each keeps its own. */
      assignRiders: (ids, leg, riderId, when, addresses = {}) => {
        mutate((d) => {
          ids.forEach((id) => {
            const order = d.orders.find((o) => o.id === id);
            if (!order || !canAssignRider(order, leg)) return;
            const before = tripKey(order);
            if (!order[leg]) {
              order.delivery = {
                date: dateKey(order.dueAt), slot: d.settings.slots?.[0] ?? '', address: d.customers.find((c) => c.id === order.customerId)?.address ?? '',
                riderId: '', selfPick: false, done: false,
              };
            }
            if (order[leg].riderId === riderId && (!when || (order[leg].date === when.date && (order[leg].slot ?? '') === when.slot))) {
              if (leg === 'delivery' && addresses[id]) order.delivery.address = addresses[id];
              return;
            }
            if (leg === 'delivery' && order.delivery.selfPick) {
              order.delivery.selfPick = false;
              order.delivery.address ||= d.customers.find((c) => c.id === order.customerId)?.address ?? '';
            }
            Object.assign(order[leg], { ...when, riderId, assignedAt: new Date().toISOString(), acceptedAt: null, rejected: undefined });
            if (leg === 'delivery' && addresses[id]) order.delivery.address = addresses[id];
            if (before !== tripKey(order)) recalc(d, order);
          });
        });
        enqueue(() => apiPost('/orders/bulk-assign', { ids, leg, riderId, ...when, addresses }));
      },

      cancelOrder: (id, reason) => {
        const result = mutate((d) => {
          const order = d.orders.find((o) => o.id === id);
          if (!order || order.status === 'completed' || order.status === 'cancelled') return order;
          order.cancelReason = reason ?? '';
          order.rack = '';
          setStatus(d, order, 'cancelled', reason ?? '');
          return order;
        });
        enqueue(() => apiPost(`/orders/${encodeURIComponent(id)}/cancel`, { reason: reason ?? '' }));
        return result;
      },

      cancelOrders: (ids, reason = '') => {
        mutate((d) => {
          ids.forEach((id) => {
            const order = d.orders.find((o) => o.id === id);
            if (!order || ['completed', 'cancelled'].includes(order.status)) return;
            order.cancelReason = reason;
            order.rack = '';
            setStatus(d, order, 'cancelled', reason);
          });
        });
        enqueue(() => apiPost('/orders/bulk-cancel', { ids, reason }));
      },

      deleteOrder: (id) => {
        mutate((d) => {
          d.orders = d.orders.filter((o) => o.id !== id);
          d.payments = d.payments.filter((p) => p.orderId !== id);
        });
        enqueue(() => apiDelete(`/orders/${encodeURIComponent(id)}`));
      },

      recordPayment: (payment) => {
        const id = uid('pay');
        const kind = ['topup', 'subscription'].includes(payment.kind) ? payment.kind : 'order';
        const subscriptionId = kind === 'subscription' ? payment.subscriptionId : null;
        const amount = Math.round(Number(payment.amount));
        const result = mutate((d) => applyPayment(d, {
          id,
          orderId: kind === 'order' ? payment.orderId : null,
          customerId: payment.customerId,
          amount: payment.amount,
          method: payment.method,
          note: payment.note ?? '',
          kind,
          subscriptionId,
          heldBy: payment.heldBy ?? null,
        }));
        if (!result) return null;
        enqueue(() => apiPost('/payments', {
          id,
          kind,
          orderId: kind === 'order' ? payment.orderId : null,
          ...(subscriptionId ? { subscriptionId } : {}),
          customerId: payment.customerId,
          amount,
          method: payment.method,
          note: payment.note ?? '',
          ...(payment.heldBy ? { heldBy: payment.heldBy } : {}),
        }), { notifications: true });
        return result;
      },

      deletePayment: (id) => {
        mutate((d) => {
          const p = d.payments.find((x) => x.id === id);
          if (!p) return;
          const customer = d.customers.find((c) => c.id === p.customerId);
          if (p.orderId) {
            const order = d.orders.find((o) => o.id === p.orderId);
            if (order) order.paid = Math.max(0, Number(order.paid || 0) - p.amount);
          }
          if (customer && p.method === 'wallet') customer.wallet = Number(customer.wallet || 0) + p.amount;
          if (undoesPlan(p, d.payments)) {
            d.subscriptions.forEach((s) => {
              if (s.id === p.subscriptionId) s.status = 'cancelled';
              else if (s.endedBy === p.subscriptionId) s.status = 'active';
            });
          }
          if (customer && p.kind === 'topup') customer.wallet = Math.max(0, Number(customer.wallet || 0) - p.amount);
          d.payments = d.payments.filter((x) => x.id !== id);
        });
        enqueue(() => apiDelete(`/payments/${encodeURIComponent(id)}`));
      },

      deleteCustomer: (id) => {
        mutate((d) => {
          d.subscriptions = d.subscriptions.filter((s) => s.customerId !== id);
          d.orders = d.orders.filter((o) => o.customerId !== id);
          d.customers = d.customers.filter((c) => c.id !== id);
          d.messages = d.messages.filter((m) => m.customerId !== id);
        });
        enqueue(() => apiDelete(`/customers/${encodeURIComponent(id)}`));
      },

      stockMove: (itemId, qty, reason) => {
        const amount = Number(qty);
        const result = mutate((d) => {
          const item = d.inventory.find((i) => i.id === itemId);
          if (!item) return undefined;
          const before = Number(item.qty || 0);
          item.qty = Math.max(0, Math.round((before + amount) * 100) / 100);
          d.stockMoves.unshift({
            id: uid('stk'), itemId, qty: amount, kind: amount >= 0 ? 'in' : 'out', reason, at: new Date().toISOString(), by: by(),
          });
          return item;
        });
        enqueue(() => apiPost(`/inventory/${encodeURIComponent(itemId)}/stock-moves`, { qty: amount, reason }), { notifications: true });
        return result;
      },

      setAttendance: (staffId, date, patch) => {
        const result = mutate((d) => {
          let rec = d.attendance.find((a) => a.staffId === staffId && a.date === date);
          if (rec) Object.assign(rec, patch);
          else {
            rec = { id: uid('att'), staffId, date, status: 'present', in: '', out: '', ...patch };
            d.attendance.push(rec);
          }
          return rec;
        });
        enqueue(() => apiPut('/attendance', { staffId, date, patch }));
        return result;
      },

      markNotification: (id) => {
        mutate((d) => {
          const n = d.notifications.find((x) => x.id === id);
          if (n) n.read = true;
        });
        enqueue(() => apiPost(`/notifications/${encodeURIComponent(id)}/read`, {}));
      },

      markAllNotifications: () => {
        mutate((d) => { d.notifications.forEach((n) => { n.read = true; }); });
        enqueue(() => apiPost('/notifications/read-all', {}));
      },

      clearNotifications: () => {
        mutate((d) => { d.notifications = []; });
        enqueue(() => apiDelete('/notifications'));
      },

      // Plans are money up front, so these wait for the server instead of updating optimistically.
      createSubscription: async (draft) => {
        await flush();
        const body = { id: uid('sub'), paymentId: uid('pay'), ...draft };
        try {
          await apiPost('/subscriptions', body);
        } catch (err) {
          // Same id again: an earlier try was saved but its answer was lost.
          if (!(err.status === 409 && /this id already exists/.test(err.message))) throw err;
        }
        const state = await reload();
        return { payment: state?.payments.find((p) => p.subscriptionId === body.id) ?? null };
      },

      updateSubscriptionPrice: async (id, price) => {
        await flush();
        await apiPatch(`/subscriptions/${encodeURIComponent(id)}`, { price });
        await reload();
      },

      // Runs are confirmed by the server first: cash is involved and riders may be on weak signal.
      riderAction: async (orderId, action, body) => {
        await flush();
        await apiPost(`/rider/orders/${encodeURIComponent(orderId)}/${action}`, body ?? {});
        await reload();
      },

      /** Give one rider many orders to carry; direction: a key of TRIP_FROM; when: { date, time } the rider should go. */
      assignTrip: async (ids, direction, riderId, when = {}) => {
        await flush();
        const result = await apiPost('/warehouse-trips', { ids, direction, riderId, ...when });
        await reload();
        return result;
      },

      cancelTrip: async (id) => {
        await flush();
        await apiDelete(`/warehouse-trips/${encodeURIComponent(id)}`);
        await reload();
      },

      /** answer: 'accept' or 'reject'; work: { trips, pickups, deliveries, tasks, reason? } with ids. */
      answerWork: async (answer, work) => {
        await flush();
        const result = await apiPost(`/rider/${answer}`, work);
        await reload();
        return result;
      },

      /** items: [{ orderId, pieces }] the rider brought. Returns the finished trip. */
      dropTrip: async (id, items) => {
        await flush();
        const trip = await apiPost(`/rider/trips/${encodeURIComponent(id)}/drop`, { items });
        await reload();
        return trip;
      },

      finishTask: async (id) => {
        await flush();
        await apiPost(`/rider/tasks/${encodeURIComponent(id)}/done`, {});
        await reload();
      },

      /** A step of the warehouse or washing portal; path: '<place>/...'. Without a body it is a DELETE. */
      portalAction: async (path, body = null) => {
        await flush();
        const result = await (body ? apiPost(`/portal/${path}`, body) : apiDelete(`/portal/${path}`));
        await reload();
        return result;
      },

      /** kind: 'pickups' or 'deliveries'. Returns the order. */
      addRiderRun: async (kind, body) => {
        await flush();
        const order = await apiPost(`/rider/${kind}`, body);
        await reload();
        return order;
      },

      receiveRiderCash: async (riderId, paymentIds) => {
        await flush();
        await apiPost('/payments/handover', { riderId, paymentIds });
        await reload();
      },

      /** orders: [{ orderId, amount }], the money a rider gives the shop. */
      receiveFromRider: async (riderId, method, orders) => {
        await flush();
        await apiPost('/payments/from-rider', { riderId, method, orders });
        await reload();
      },

      /** path: 'rates', 'riders/<id>' or, with correct, 'earnings/<id>'. */
      saveRiderPay: async (path, body, correct = false) => {
        await flush();
        const result = await (correct ? apiPatch : apiPut)(`/rider-pay/${path}`, body);
        await reload();
        return result;
      },

      cancelSubscription: async (id, reason) => {
        await flush();
        await apiPost(`/subscriptions/${encodeURIComponent(id)}/cancel`, { reason });
        await reload();
      },

      applyWebsitePrices: async () => {
        await flush();
        await apiPost('/admin/website-prices', {});
        await reload();
      },

      resetDemo: async () => {
        await flush();
        await apiPost('/admin/reset-demo', {});
        if (getToken()) {
          const state = await reload();
          if (!state) resetState();
        }
      },

      clearAll: async () => {
        await flush();
        await apiPost('/admin/clear-all', {});
        const state = await reload();
        if (!state) throw new Error('Data erased, but refreshing the screen failed. Reload the page.');
      },

      importData: async (data) => {
        if (!data || data.version !== 2 || !Array.isArray(data.orders)) throw new Error('This file is not a Civara backup.');
        await flush();
        await apiPost('/admin/import', data);
        const state = await reload();
        if (!state) throw new Error('Backup imported, but refreshing the screen failed. Reload the page.');
      },
    };
  }, [enqueue, flush, mutate, refresh, reload, resetState]);

  // What every screen and print shows for an order: its customer's ID, the same on all their orders.
  // Reads the latest data, so it also works for an order created a moment ago.
  const orderCode = useMemo(() => {
    let source = null;
    let ids = null;
    return (order) => {
      if (!order) return '';
      const latest = dbRef.current;
      if (source !== latest) {
        source = latest;
        ids = customerIds(latest.customers, latest.subscriptions);
      }
      return ids.get(order.customerId) ?? order.number;
    };
    // A new function when these change, so lists built with it are rebuilt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.customers, db.subscriptions]);

  const value = useMemo(() => ({ db, orderCode, ...actions }), [db, orderCode, actions]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}

// Lookup helpers built once per db change.
export function useLookups() {
  const { db } = useStore();
  return useMemo(() => {
    const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
    return {
      customers: byId(db.customers),
      staff: byId(db.staff),
      services: byId(db.services),
      garments: byId(db.garments),
      orders: byId(db.orders),
      inventory: byId(db.inventory),
    };
  }, [db.customers, db.staff, db.services, db.garments, db.orders, db.inventory]);
}
