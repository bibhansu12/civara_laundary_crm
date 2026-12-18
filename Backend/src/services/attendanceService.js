import { ApiError } from '../utils/errors.js';
import { uid } from '../utils/util.js';
import { stateRepository } from '../repositories/index.js';
import { findById } from '../repositories/collectionRepository.js';

/** Upsert one staff member's attendance for a date (mirrors StoreContext.setAttendance). */
export function setAttendance({ staffId, date, patch }) {
  return stateRepository.mutate((d) => {
    if (!findById(d, 'staff', staffId)) throw ApiError.notFound('Staff member not found.');
    let rec = d.attendance.find((a) => a.staffId === staffId && a.date === date);
    if (rec) {
      Object.assign(rec, patch);
    } else {
      rec = { id: uid('att'), staffId, date, status: 'present', in: '', out: '', ...patch };
      d.attendance.push(rec);
    }
    return rec;
  });
}

export function listAttendance() {
  return structuredClone(stateRepository.rawState().attendance);
}

