import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [existingPath, additionsPath, outputPath] = process.argv.slice(2).map(file =>
  path.resolve(file),
);

if (!existingPath || !additionsPath || !outputPath) {
  throw new Error('Usage: node tools/youtube-policy-query-merge.mjs <existing.xlsx> <additions.xlsx> <combined.xlsx>');
}
if (fs.existsSync(outputPath)) throw new Error(`Refusing to overwrite existing workbook: ${outputPath}`);

function rowsFrom(xml) {
  const match = xml.match(/<sheetData>([\s\S]*?)<\/sheetData>/);
  if (!match) throw new Error('Worksheet is missing sheetData.');
  return [...match[1].matchAll(/<row\b[^>]*r="(\d+)"[^>]*>[\s\S]*?<\/row>/g)]
    .map(row => ({number: Number(row[1]), xml: row[0]}));
}

function firstNumber(rowXml) {
  const match = rowXml.match(/<c\b[^>]*>\s*<v>([-\d.]+)<\/v>\s*<\/c>/);
  return match ? Number(match[1]) : null;
}

function withRowNumber(rowXml, number) {
  return rowXml.replace(/(<row\b[^>]*\br=")\d+("[^>]*>)/, `$1${number}$2`);
}

function shiftFirstNumber(rowXml, offset) {
  let shifted = false;
  const result = rowXml.replace(/(<c\b[^>]*>\s*<v>)([-\d.]+)(<\/v>\s*<\/c>)/, (_all, start, value, end) => {
    shifted = true;
    return `${start}${Number(value) + offset}${end}`;
  });
  if (!shifted) throw new Error('Could not shift query number in appended worksheet row.');
  return result;
}

function combineSheet(existingXml, additionsXml, offset) {
  const existingRows = rowsFrom(existingXml);
  const additionRows = rowsFrom(additionsXml);
  const appended = additionRows.slice(1).map((row, index) =>
    withRowNumber(shiftFirstNumber(row.xml, offset), existingRows.length + index + 1),
  );
  const combinedRows = [...existingRows.map(row => row.xml), ...appended].join('');
  return existingXml.replace(/<sheetData>[\s\S]*?<\/sheetData>/, `<sheetData>${combinedRows}</sheetData>`);
}

async function* worksheetRows(entry) {
  let buffer = '';
  let inSheetData = false;
  const stream = entry.nodeStream();
  const chunks = [];
  let ended = false;
  let failure;
  let wake;
  stream.on('data', chunk => { chunks.push(chunk); wake?.(); });
  stream.on('end', () => { ended = true; wake?.(); });
  stream.on('error', error => { failure = error; ended = true; wake?.(); });
  while (!ended || chunks.length) {
    if (!chunks.length) {
      await new Promise(resolve => { wake = resolve; });
      wake = null;
      continue;
    }
    const chunk = chunks.shift();
    buffer += chunk.toString('utf8');
    if (!inSheetData) {
      const start = buffer.indexOf('<sheetData>');
      if (start < 0) continue;
      buffer = buffer.slice(start + '<sheetData>'.length);
      inSheetData = true;
    }
    for (;;) {
      const start = buffer.indexOf('<row');
      const end = buffer.indexOf('</row>', start);
      if (start < 0 || end < 0) break;
      yield buffer.slice(start, end + '</row>'.length);
      buffer = buffer.slice(end + '</row>'.length);
    }
    if (buffer.includes('</sheetData>')) return;
  }
  if (failure) throw failure;
  if (!inSheetData) throw new Error('Worksheet stream is missing sheetData.');
}

function setRowNumber(rowXml, number) {
  return rowXml.replace(/(<row\b[^>]*\br=")\d+("[^>]*>)/, `$1${number}$2`);
}

async function writeCombinedResults(existingEntry, additionsEntry, outputPath, prefix, suffix, offset) {
  let rowNumber = 0;
  async function* xmlChunks() {
    yield prefix;
    for await (const row of worksheetRows(existingEntry)) {
      const number = Number(row.match(/<row\b[^>]*\br="(\d+)"/)?.[1]) || 0;
      rowNumber = Math.max(rowNumber, number);
      yield row;
    }
    let skipHeader = true;
    for await (const row of worksheetRows(additionsEntry)) {
      if (skipHeader) { skipHeader = false; continue; }
      rowNumber += 1;
      yield setRowNumber(shiftFirstNumber(row, offset), rowNumber);
    }
    yield suffix;
  }
  const temporaryXml = path.join(os.tmpdir(), `youtube-policy-results-merged-${process.pid}.xml`);
  await pipeline(Readable.from(xmlChunks()), fs.createWriteStream(temporaryXml, {flags: 'wx'}));
  return temporaryXml;
}

async function main() {
  const existing = await JSZip.loadAsync(fs.readFileSync(existingPath));
  const additions = await JSZip.loadAsync(fs.readFileSync(additionsPath));
  const readSheet = async (archive, name) => {
    const entry = archive.file(name);
    if (!entry) throw new Error(`Workbook is missing ${name}`);
    return entry.async('string');
  };
  const oldSummary = await readSheet(existing, 'xl/worksheets/sheet1.xml');
  const newSummary = await readSheet(additions, 'xl/worksheets/sheet1.xml');
  const oldSummaryRows = rowsFrom(oldSummary);
  const oldQueryIds = oldSummaryRows.slice(1).map(row => firstNumber(row.xml)).filter(Number.isFinite);
  if (!oldQueryIds.length) throw new Error('Existing workbook has no query summary rows.');
  const offset = Math.max(...oldQueryIds);
  existing.file('xl/worksheets/sheet1.xml', combineSheet(oldSummary, newSummary, offset));

  const oldResults = existing.file('xl/worksheets/sheet2.xml');
  const newResults = additions.file('xl/worksheets/sheet2.xml');
  const sheetDataStart = oldSummary.indexOf('<sheetData>');
  const sheetDataEnd = oldSummary.indexOf('</sheetData>', sheetDataStart);
  const prefix = oldSummary.slice(0, sheetDataStart + '<sheetData>'.length);
  const suffix = oldSummary.slice(sheetDataEnd);
  const mergedResultsPath = await writeCombinedResults(
    oldResults, newResults, outputPath, prefix, suffix, offset,
  );
  existing.file('xl/worksheets/sheet2.xml', fs.createReadStream(mergedResultsPath), {streamFiles: true});

  await fs.promises.mkdir(path.dirname(outputPath), {recursive: true});
  await pipeline(existing.generateNodeStream({
    type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE',
    compressionOptions: {level: 3},
  }), fs.createWriteStream(outputPath, {flags: 'wx'}));
  await fs.promises.unlink(mergedResultsPath);
  console.log(`Combined workbook written: ${outputPath}`);
  console.log(`Existing queries: ${oldQueryIds.length}; additions: ${rowsFrom(newSummary).length - 1}; total: ${oldQueryIds.length + rowsFrom(newSummary).length - 1}`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
