import { listAttendance, setAttendance } from '../services/attendanceService.js';

export function list(_req, res) {
  res.json(listAttendance());
}

export async function put(req, res) {
  res.json(await setAttendance(req.body));
}
