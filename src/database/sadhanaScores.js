import AsyncStorage from '@react-native-async-storage/async-storage';
import useDbStore from './dbStore';
import {SADHANA_FIELDS} from '../sadhanaReminder/sadhanaFields';

let databasePromise = null;

const withDb = async () => {
  const store = useDbStore.getState();
  if (store.db) return store.db;
  if (databasePromise) return databasePromise;
  const userId = await AsyncStorage.getItem('userId');
  if (!userId) throw new Error('User ID not found');
  databasePromise = store.initDb(userId);
  return databasePromise;
};

const asSqlTimestamp = value => {
  const date = value ? new Date(value) : new Date();
  return date.toISOString().replace('T', ' ').slice(0, 19);
};

const asIsoTimestamp = value => {
  if (!value) return value;
  return value.includes('T') ? `${value}Z` : `${value.replace(' ', 'T')}Z`;
};

const query = (db, sql, args = []) =>
  new Promise((resolve, reject) => {
    db.readTransaction(tx => {
      tx.executeSql(
        sql,
        args,
        (_, result) => resolve(result),
        (_, error) => {
          reject(error);
          return false;
        },
      );
    }, reject);
  });

const execute = (db, sql, args = []) =>
  new Promise((resolve, reject) => {
    db.transaction(tx => {
      tx.executeSql(
        sql,
        args,
        (_, result) => resolve(result),
        (_, error) => {
          reject(error);
          return false;
        },
      );
    }, reject);
  });

const rowToScore = row => {
  if (!row) return null;
  const score = {date: row.date, updatedAt: asIsoTimestamp(row.updated_at)};
  SADHANA_FIELDS.forEach(field => {
    const value = row[field.key];
    score[field.key] = field.type === 'yesNo'
      ? value == null ? null : Boolean(value)
      : value == null ? '' : String(value);
  });
  return score;
};

const scoreArgs = (date, score) => [
  date,
  ...SADHANA_FIELDS.map(field => {
    const value = score[field.key];
    if (value === '' || value === null || value === undefined) return null;
    if (field.type === 'yesNo') return value ? 1 : 0;
    return field.numeric ? Number(value) : value;
  }),
  asSqlTimestamp(score.updatedAt),
];

const columns = SADHANA_FIELDS.map(field => field.key).join(', ');
const placeholders = SADHANA_FIELDS.map(() => '?').join(', ');
const updates = SADHANA_FIELDS.map(field => `${field.key}=excluded.${field.key}`).join(', ');

export const getSadhanaScore = async date => {
  const db = await withDb();
  const result = await query(db, `SELECT date, ${columns}, updated_at FROM sadhana_scores WHERE date = ?`, [date]);
  return result.rows.length ? rowToScore(result.rows.item(0)) : null;
};

export const saveSadhanaScore = async (date, score) => {
  const db = await withDb();
  await execute(
    db,
    `INSERT INTO sadhana_scores (date, ${columns}, updated_at)
     VALUES (?, ${placeholders}, ?)
     ON CONFLICT(date) DO UPDATE SET ${updates}, updated_at=excluded.updated_at`,
    scoreArgs(date, score),
  );
};
