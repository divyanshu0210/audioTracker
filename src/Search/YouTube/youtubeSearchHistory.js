import {getDb} from '../../database/database';
import {runNativeMenteeSyncNow} from '../../appMentor/menteeNotesSync';

const localDate = value => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export function getYouTubeSearchHistoryForDates(startDate, endDate) {
  const db = getDb();
  return new Promise((resolve, reject) => db.readTransaction(tx => {
    tx.executeSql(
      `SELECT query, searched_at, local_date FROM youtube_search_history
       WHERE local_date BETWEEN ? AND ? ORDER BY searched_at DESC`,
      [startDate, endDate],
      (_, result) => {
        const rows = [];
        for (let i = 0; i < result.rows.length; i++) {
          const row = result.rows.item(i);
          rows.push({query: row.query, searchedAt: row.searched_at, date: row.local_date});
        }
        resolve(rows);
      },
      (_, error) => { reject(error); return false; },
    );
  }, reject));
}

export async function getYouTubeSearchHistory() {
  try {
    const db = getDb();
    return await new Promise((resolve, reject) => db.readTransaction(tx => {
      tx.executeSql(
        'SELECT query, searched_at FROM youtube_search_history ORDER BY searched_at DESC, rowid DESC',
        [],
        (_, result) => {
          const history = [];
          for (let i = 0; i < result.rows.length; i++) {
            const row = result.rows.item(i);
            history.push({query: row.query, searchedAt: row.searched_at});
          }
          resolve(history);
        },
        (_, error) => { reject(error); return false; },
      );
    }, reject));
  } catch (error) {
    console.warn('Could not load YouTube search history:', error?.message || error);
    return [];
  }
}

export async function addYouTubeSearchHistory(query) {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return getYouTubeSearchHistory();

  try {
    const db = getDb();
    const searchedAt = new Date().toISOString();
    const updatedAt = searchedAt.replace('T', ' ').slice(0, 19);
    await new Promise((resolve, reject) => db.transaction(tx => {
      tx.executeSql(
        `INSERT INTO youtube_search_history
           (query_key, query, searched_at, local_date, updated_at)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT(query_key) DO UPDATE SET
         query=excluded.query,
         searched_at=excluded.searched_at,
         local_date=excluded.local_date,
         updated_at=excluded.updated_at`,
        [normalizedQuery.toLocaleLowerCase(), normalizedQuery, searchedAt, localDate(searchedAt), updatedAt],
      );
    }, reject, resolve));
    runNativeMenteeSyncNow();
  } catch (error) {
    console.warn('Could not save YouTube search history:', error?.message || error);
  }
  return getYouTubeSearchHistory();
}

export async function clearYouTubeSearchHistory() {
  try {
    const db = getDb();
    await new Promise((resolve, reject) => db.transaction(tx => {
      tx.executeSql('DELETE FROM youtube_search_history');
    }, reject, resolve));
    return true;
  } catch (error) {
    console.warn('Could not clear YouTube search history:', error?.message || error);
    return false;
  }
}
