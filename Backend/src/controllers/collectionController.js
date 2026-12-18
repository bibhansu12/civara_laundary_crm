import { createRecord, deleteRecord, listRecords, updateRecord } from '../services/collectionService.js';

/** Builds thin CRUD controllers for one collection (customers, services, ...). */
export function collectionController(collection) {
  return {
    list(_req, res) {
      res.json(listRecords(collection));
    },
    async create(req, res) {
      res.status(201).json(await createRecord(collection, req.body, req.staff.id));
    },
    async update(req, res) {
      res.json(await updateRecord(collection, req.params.id, req.body, req.staff.id));
    },
    async remove(req, res) {
      res.json(await deleteRecord(collection, req.params.id, req.staff.id));
    },
  };
}
