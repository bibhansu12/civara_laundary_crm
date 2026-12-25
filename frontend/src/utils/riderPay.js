import { dateKey, todayKey } from './format';
import { inRange } from './dateRange';

const sum = (list, key = 'amount') => list.reduce((a, x) => a + Number(x[key] || 0), 0);

/** paidByWork is what a rider's own login gets instead of the salary. */
export const isOnSalary = (rider) => Number(rider.salary) > 0 || rider.paidByWork === false;

/**
 * What one rider gets: { rider, kind: 'work' | 'salary', kg, earned, paid, due }. earned and paid follow the dates; due is
 * everything not paid yet, for a salary what is left of this month. A rider who changed from pay by work
 * to a salary can have both until the work is paid.
 */
export function payLines(db, rider, range) {
  const list = [];
  const jobs = db.riderEarnings.filter((e) => e.riderId === rider.id);
  const given = db.expenses.filter((e) => e.staffId === rider.id);
  const inDates = (e) => inRange(dateKey(e.at), range);
  const paid = given.filter((e) => e.payFor === 'rider_work');
  const due = sum(jobs) - sum(paid);
  const now = jobs.filter((e) => !e.onSalary && inDates(e));
  if (isOnSalary(rider) ? due !== 0 : rider.active || due !== 0) {
    list.push({ rider, kind: 'work', kg: sum(now, 'kg'), earned: sum(now), paid: sum(paid.filter((e) => inRange(e.date, range))), due });
  }
  if (rider.salary > 0 && rider.active) {
    const salary = given.filter((e) => e.category === 'Salary' && !e.payFor);
    const month = todayKey().slice(0, 7);
    list.push({
      rider, kind: 'salary', kg: sum(jobs.filter((e) => e.onSalary && inDates(e)), 'kg'), earned: rider.salary,
      paid: sum(salary.filter((e) => inRange(e.date, range))), due: Math.max(0, rider.salary - sum(salary.filter((e) => e.date.startsWith(month)))),
    });
  }
  return list;
}
