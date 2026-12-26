const {buildSongbookIndex} = require('../tools/verse-corpus/songbook-index');
const songbookIndex = require('../src/verses/corpus/songbook-index.json');
const songs = require('../src/verses/corpus/text/songs.json');
const {getBookRecords, getSongbookIndex} = require('../src/scriptureLibraryData');

test('the songbook index matches the bundled song titles and authors', () => {
  expect(songbookIndex).toEqual(buildSongbookIndex(songs));
  expect(songbookIndex.length).toBeGreaterThan(0);
});

test('song detail navigation follows the same order as the songbook list', () => {
  expect(getBookRecords('songbook').map(record => record.id))
    .toEqual(getSongbookIndex().map(record => record.id));
});
