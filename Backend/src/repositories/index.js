import database from '../db/index.js';
import { createStateRepository } from './stateRepository.js';

export const stateRepository = createStateRepository({ database });
export * as collectionRepository from './collectionRepository.js';
