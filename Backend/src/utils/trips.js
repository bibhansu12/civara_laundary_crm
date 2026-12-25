/**
 * Warehouse trips: a rider carries clothes from the store to the warehouse, on to washing, back to the
 * warehouse once washed, or from there to the store for a customer who collects.
 * A trip is open until the rider drops the clothes (doneAt). An order is in at most one open trip.
 */

/** Order statuses that can be put on a trip; mirrors TRIP_FROM in frontend/src/utils/constants.js. */
export const TRIP_FROM = {
  to_warehouse: ['received'],
  to_washing: ['at_warehouse'],
  from_washing: ['wash_completed', 'ironing'],
  to_store: ['ready'],
};

export const TRIP_DIRECTIONS = Object.keys(TRIP_FROM);

/** Take an order off open trips it no longer fits (`force`: off every open trip). A trip left empty is removed. */
export function releaseFromTrips(d, order, force = false) {
  d.warehouseTrips = d.warehouseTrips.filter((trip) => {
    if (trip.doneAt || !trip.items.some((x) => x.orderId === order.id)) return true;
    if (!force && TRIP_FROM[trip.direction].includes(order.status)) return true;
    trip.items = trip.items.filter((x) => x.orderId !== order.id);
    return trip.items.length > 0;
  });
}
