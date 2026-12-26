import {recordsInShard} from './verses/corpusText';

export const LIBRARY_BOOKS = [
  {key: 'bg', shard: 'bg', group: 'bg', title: 'Bhagavad-gītā', short: 'BG', subtitle: 'As It Is', color: '#b7791f'},
  ...[
    'Creation',
    'The Cosmic Manifestation',
    'The Status Quo',
    'The Creation of the Fourth Order',
    'The Creative Impetus',
    'Prescribed Duties for Mankind',
    'The Science of God',
    'Withdrawal of the Cosmic Creations',
    'Liberation',
    'The Summum Bonum',
    'General History',
    'The Age of Deterioration',
  ].map((cantoName, i) => ({key: `sb-${i + 1}`, shard: `sb-${i + 1}`, group: 'sb', title: 'Śrīmad-Bhāgavatam', short: `Canto ${i + 1}`, cantoName, number: i + 1, color: '#4b7257'})),
  ...[
    {key: 'cc-adi', short: 'Ādi-līlā', number: 1},
    {key: 'cc-madhya', short: 'Madhya-līlā', number: 2},
    {key: 'cc-antya', short: 'Antya-līlā', number: 3},
  ].map(part => ({...part, shard: part.key, group: 'cc', title: 'Caitanya-caritāmṛta', color: '#6b5b95'})),
  {key: 'songbook', shard: 'songs', group: 'songbook', title: 'Vaishnava Songbook', short: 'SONGS', color: '#9a6747'},
];

const idParts = id => {
  if (id.startsWith('songbook-')) return {bookKey: 'songbook', chapter: 1, text: id.slice('songbook-'.length)};
  const bg = id.match(/^bg-(\d+)\.(\d+(?:-\d+)?)$/);
  if (bg) return {bookKey: 'bg', chapter: Number(bg[1]), text: bg[2]};
  const sb = id.match(/^sb-(\d+)\.(\d+)\.(\d+(?:-\d+)?)$/);
  if (sb) return {bookKey: `sb-${Number(sb[1])}`, chapter: Number(sb[2]), text: sb[3]};
  const cc = id.match(/^cc-(adi|madhya|antya)-(\d+)\.(\d+(?:-\d+)?)$/);
  if (cc) return {bookKey: `cc-${cc[1]}`, chapter: Number(cc[2]), text: cc[3]};
  return null;
};

const textStart = value => Number(String(value).split('-')[0]);
const recordTextCount = record => {
  const parts = idParts(record.id);
  if (!parts || !parts.text.includes('-')) return 1;

  const [startText, abbreviatedEnd] = parts.text.split('-');
  const start = Number(startText);
  let end = Number(abbreviatedEnd);
  if (end < start) {
    const sharedPrefix = startText.slice(0, startText.length - abbreviatedEnd.length);
    end = Number(`${sharedPrefix}${abbreviatedEnd}`);
  }

  return end - start + 1;
};

const compareRecords = (a, b) => {
  const pa = idParts(a.id);
  const pb = idParts(b.id);
  return pa.chapter - pb.chapter || textStart(pa.text) - textStart(pb.text);
};

export const getBook = key => LIBRARY_BOOKS.find(book => book.key === key) || null;

// The list needs only titles and authors; defer the much larger text shard
// until a song is actually opened.
export const getSongbookIndex = () => require('./verses/corpus/songbook-index.json');

export const getBookRecords = key => {
  const book = getBook(key);
  if (!book) return [];
  if (key === 'songbook') {
    const records = new Map(recordsInShard(book.shard).map(record => [record.id, record]));
    return getSongbookIndex().map(entry => records.get(entry.id)).filter(Boolean);
  }
  return recordsInShard(book.shard)
    .filter(record => idParts(record.id)?.bookKey === book.key)
    .sort(compareRecords);
};

export const getBookChapters = key => {
  const chapters = new Map();
  for (const record of getBookRecords(key)) {
    const parsed = idParts(record.id);
    if (!parsed) continue;
    if (!chapters.has(parsed.chapter)) chapters.set(parsed.chapter, []);
    chapters.get(parsed.chapter).push(record);
  }
  return [...chapters.entries()].map(([number, records]) => ({number, records}));
};

export const getChapterRecords = (key, chapter) =>
  getBookRecords(key).filter(record => idParts(record.id)?.chapter === Number(chapter));

export const getChapterTextCount = records =>
  records.reduce((count, record) => count + recordTextCount(record), 0);

export const getTextNumber = record => idParts(record?.id)?.text || '';
