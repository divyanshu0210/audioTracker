// Keep the library's lightweight song list in step with the full text shard.
const fs = require('fs');
const path = require('path');

const indexPath = path.join(__dirname, '../../src/verses/corpus/songbook-index.json');

function buildSongbookIndex(contents) {
  return Object.values(contents)
    .filter(record => record.id.startsWith('songbook-'))
    .map(({id, title, ref, author}) => ({id, title, ref, author}))
    .sort((a, b) => String(a.title || a.ref || a.id)
      .localeCompare(String(b.title || b.ref || b.id), 'en', {sensitivity: 'base'}));
}

function writeSongbookIndex(contents) {
  fs.writeFileSync(indexPath, JSON.stringify(buildSongbookIndex(contents)));
}

if (require.main === module) {
  const shardPath = path.join(__dirname, '../../src/verses/corpus/text/songs.json');
  writeSongbookIndex(JSON.parse(fs.readFileSync(shardPath, 'utf8')));
}

module.exports = {buildSongbookIndex, writeSongbookIndex};
