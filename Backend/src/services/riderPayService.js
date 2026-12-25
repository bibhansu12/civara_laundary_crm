import { ApiError } from '../utils/errors.js';
import { earnedAmount, recount } from '../utils/riderPay.js';
import { stateRepository } from '../repositories/index.js';
import { findById } from '../repositories/collectionRepository.js';

/** The shop's rates. They count for work finished from now on. */
export function setRates(rates) {
  return stateRepository.mutate((d) => {
    d.settings.riderPay = { ...d.settings.riderPay, ...rates };
    return d.settings.riderPay;
  });
}

/** A monthly salary, or (salary 0) pay by work with the rider's own rates where they differ from the shop's. */
export function setRiderPay(id, { salary, rates }) {
  return stateRepository.mutate((d) => {
    const rider = findById(d, 'staff', id);
    if (rider?.role !== 'rider') throw ApiError.notFound('Rider not found.');
    rider.salary = salary;
    rider.riderRates = rates;
    return rider;
  });
}

/** Use the rates of now for work already finished, from a day on. */
export function recountEarnings({ from }) {
  return stateRepository.mutate((d) => recount(d, from));
}

/** Correct one job, for example when nobody weighed the clothes. */
export function correctEarning(id, { qty, rate }) {
  return stateRepository.mutate((d) => {
    const entry = findById(d, 'riderEarnings', id);
    if (!entry) throw ApiError.notFound('This job was not found.');
    entry.kg = qty;
    entry.rate = entry.onSalary ? 0 : rate;
    entry.amount = earnedAmount(entry);
    entry.fixed = true;
    return entry;
  });
}
