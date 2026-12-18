import config from '../config/index.js';
import { createMysqlDatabase } from './mysqlDatabase.js';

/** Single shared MySQL database connection for the running server. */
const database = await createMysqlDatabase({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.name,
  dataFile: config.dataFile,
});

export default database;
