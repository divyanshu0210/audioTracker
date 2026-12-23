/** One-off live YouTube search export for youtubePolicyCategoryQueries.js. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';
import {createRequire} from 'node:module';
import {transformSync} from '@babel/core';
import {Innertube} from 'youtubei.js';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const queriesPath = path.join(appRoot, 'src/Search/YouTube/youtubePolicyCategoryQueries.js');
const outputPath = process.env.YOUTUBE_POLICY_XLSX_OUTPUT
  || path.join(appRoot, 'YouTube_Policy_Category_Search_Results.xlsx');
const excludeWorkbookPath = process.env.YOUTUBE_POLICY_EXCLUDE_WORKBOOK || '';
const additionsWorkbookPath = process.env.YOUTUBE_POLICY_ADDITIONS_FROM_WORKBOOK || '';
const workDir = process.env.YOUTUBE_POLICY_RUN_DIR
  || path.join(os.tmpdir(), 'audioTracker-youtube-policy-query-export');
const resultFile = path.join(workDir, 'results.jsonl');
const summaryFile = path.join(workDir, 'summary.jsonl');
const stateFile = path.join(workDir, 'state.json');
const wait = promisify(setTimeout);
const PAGE_DELAY_MS = 250;
const TARGET_PER_QUERY = 50;
const WORKER_COUNT = 16;

function loadQueries() {
  const source = fs.readFileSync(queriesPath, 'utf8');
  const transformed = transformSync(source, {
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  }).code;
  const moduleBox = {exports: {}};
  new Function('exports', 'require', transformed)(moduleBox.exports, require);
  return moduleBox.exports.youtubePolicyCategoryQueries.flatMap(category =>
    ['en', 'hi'].flatMap(language =>
      category.queries[language].map((query, index) => ({
        category: category.identifier,
        categoryName: category.category,
        language,
        query,
        categoryQueryNumber: index + 1,
      })),
    ),
  );
}

async function excludeQueriesPresentInWorkbook(queries) {
  if (!excludeWorkbookPath) return queries;
  const workbook = await JSZip.loadAsync(fs.readFileSync(excludeWorkbookPath));
  const worksheet = workbook.file('xl/worksheets/sheet1.xml');
  if (!worksheet) throw new Error(`Query Summary sheet not found in ${excludeWorkbookPath}`);
  const xmlText = await worksheet.async('string');
  const decode = value => value.replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const existing = new Set();
  for (const row of xmlText.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [...row[1].matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>/g)];
    const text = cells[4]?.[1].match(/<t[^>]*>([\s\S]*?)<\/t>/);
    if (text) existing.add(decode(text[1]));
  }
  const filtered = queries.filter(query => !existing.has(query.query));
  console.log(`Excluded ${queries.length - filtered.length} query strings already present in ${excludeWorkbookPath}.`);
  return filtered;
}

async function selectQueriesAddedAfterWorkbook(queries) {
  if (!additionsWorkbookPath) return queries;
  const workbook = await JSZip.loadAsync(fs.readFileSync(additionsWorkbookPath));
  const worksheet = workbook.file('xl/worksheets/sheet1.xml');
  if (!worksheet) throw new Error(`Query Summary sheet not found in ${additionsWorkbookPath}`);
  const xmlText = await worksheet.async('string');
  const decode = value => value.replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const maximumNumber = new Map();
  for (const row of xmlText.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [...row[1].matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>/g)];
    const valueAt = index => {
      const text = cells[index]?.[1].match(/<t[^>]*>([\s\S]*?)<\/t>/);
      const number = cells[index]?.[1].match(/<v>([\s\S]*?)<\/v>/);
      return text ? decode(text[1]) : number?.[1] || '';
    };
    const category = valueAt(1);
    const language = valueAt(3);
    const categoryQueryNumber = Number(valueAt(5));
    if (!category || !language || !categoryQueryNumber) continue;
    const key = `${category}\u0000${language}`;
    maximumNumber.set(key, Math.max(maximumNumber.get(key) || 0, categoryQueryNumber));
  }
  const filtered = queries.filter(query => query.categoryQueryNumber >
    (maximumNumber.get(`${query.category}\u0000${query.language}`) || 0));
  console.log(`Selected ${filtered.length} queries numbered after those in ${additionsWorkbookPath}.`);
  return filtered;
}

const cleanText = value => {
  if (typeof value === 'string') return value;
  if (value?.text) return value.text;
  if (value?.simpleText) return value.simpleText;
  return '';
};

function normalizeResult(item) {
  const type = String(item?.type || '').toLowerCase();
  let resultType;
  let id;
  let channel = '';
  let description = '';
  if (type.includes('video') || type.includes('shortslockup')) {
    resultType = 'video';
    id = item.video_id || item.id;
    channel = cleanText(item.author?.name || item.author);
    description = cleanText(item.description_snippet);
  } else if (type.includes('playlist')) {
    resultType = 'playlist';
    id = item.id;
    channel = cleanText(item.author?.name || item.author);
    description = cleanText(item.description);
  } else if (type.includes('channel')) {
    resultType = 'channel';
    id = item.id;
    channel = cleanText(item.author?.name || item.title);
    description = cleanText(item.description);
  } else {
    return null;
  }
  const title = cleanText(item.title);
  if (!id || !title) return null;
  return {
    resultType,
    id: String(id),
    title,
    description,
    channel,
    published: cleanText(item.published),
    duration: cleanText(item.length_text),
    views: cleanText(item.view_count),
    url: resultType === 'video'
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
      : resultType === 'channel'
        ? `https://www.youtube.com/channel/${encodeURIComponent(id)}`
        : `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`,
  };
}

async function append(file, text) {
  await fs.promises.appendFile(file, text, 'utf8');
}

async function saveState(state) {
  const temporary = `${stateFile}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(temporary, JSON.stringify(state));
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rename(temporary, stateFile);
      return;
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error?.code) || attempt >= 9) throw error;
      await wait(100 * (attempt + 1));
    }
  }
}

function xml(value) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function cell(value, type = 'String') {
  if (type === 'Number') return `<c t="n"><v>${Number(value) || 0}</v></c>`;
  return `<c t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}

async function writeWorksheet(file, headers, rowSource) {
  const stream = fs.createWriteStream(file, {encoding: 'utf8'});
  stream.write('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  stream.write('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>');
  let rowNumber = 1;
  const writeRow = values => {
    stream.write(`<row r="${rowNumber++}">${values.map(value =>
      Array.isArray(value) ? cell(value[0], value[1]) : cell(value),
    ).join('')}</row>`);
  };
  writeRow(headers);
  await rowSource(writeRow);
  stream.end('</sheetData></worksheet>');
  await new Promise((resolve, reject) => {
    stream.once('finish', resolve);
    stream.once('error', reject);
  });
}

async function makeWorkbook(queries) {
  const summaryXml = path.join(workDir, 'sheet1.xml');
  const resultsXml = path.join(workDir, 'sheet2.xml');
  const summaryLines = fs.createReadStream(summaryFile, {encoding: 'utf8'});
  await writeWorksheet(summaryXml,
    ['Overall query #', 'Category ID', 'Category', 'Language', 'Search query', 'Query # in category', 'Results collected', 'Status', 'Error'],
    async writeRow => {
      let buffer = '';
      for await (const chunk of summaryLines) {
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const row = JSON.parse(line);
          writeRow([
            [row.queryIndex + 1, 'Number'], row.category, row.categoryName, row.language, row.query,
            [row.categoryQueryNumber, 'Number'], [row.resultsCollected, 'Number'],
            row.status, row.error || '',
          ]);
        }
      }
    },
  );

  const resultLines = fs.createReadStream(resultFile, {encoding: 'utf8'});
  await writeWorksheet(resultsXml,
    ['Overall query #', 'Category ID', 'Category', 'Language', 'Search query', 'Rank', 'Result type', 'YouTube ID', 'Title', 'Description snippet', 'Channel', 'Published', 'Duration', 'Views', 'URL'],
    async writeRow => {
      let buffer = '';
      for await (const chunk of resultLines) {
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const row = JSON.parse(line);
          writeRow([
            [row.queryIndex + 1, 'Number'], row.category, row.categoryName, row.language, row.query,
            [row.rank, 'Number'], row.resultType, row.id, row.title,
            row.description, row.channel, row.published, row.duration,
            row.views, row.url,
          ]);
        }
      }
    },
  );

  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Query Summary" sheetId="1" r:id="rId1"/><sheet name="Search Results" sheetId="2" r:id="rId2"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', fs.createReadStream(summaryXml), {streamFiles: true});
  zip.file('xl/worksheets/sheet2.xml', fs.createReadStream(resultsXml), {streamFiles: true});
  const output = fs.createWriteStream(outputPath);
  await pipeline(zip.generateNodeStream({
    type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE',
    compressionOptions: {level: 3},
  }), output);
  console.log(`Workbook written: ${outputPath} (${queries.length} queries)`);
}

async function main() {
  let queries = loadQueries();
  if (additionsWorkbookPath) queries = await selectQueriesAddedAfterWorkbook(queries);
  else queries = await excludeQueriesPresentInWorkbook(queries);
  if (process.argv.includes('--dry-run')) {
    console.log(JSON.stringify({
      queryCount: queries.length,
      categories: new Set(queries.map(query => query.category)).size,
      languages: [...new Set(queries.map(query => query.language))],
      outputPath,
      excludeWorkbookPath: excludeWorkbookPath || null,
      additionsWorkbookPath: additionsWorkbookPath || null,
    }, null, 2));
    return;
  }
  await fs.promises.mkdir(workDir, {recursive: true});
  if (!fs.existsSync(resultFile)) await fs.promises.writeFile(resultFile, '');
  if (!fs.existsSync(summaryFile)) await fs.promises.writeFile(summaryFile, '');
  let state = fs.existsSync(stateFile)
    ? JSON.parse(await fs.promises.readFile(stateFile, 'utf8'))
    : {nextQuery: 0, resultsBytes: 0, summaryBytes: 0};
  // Migrate the sequential checkpoint: every query before nextQuery was committed.
  if (!Array.isArray(state.completed)) {
    state.completed = Array.from({length: state.nextQuery}, (_, index) => index);
    state.completedCount = state.completed.length;
    await saveState(state);
  }
  if ((await fs.promises.stat(resultFile)).size !== state.resultsBytes) {
    await fs.promises.truncate(resultFile, state.resultsBytes);
  }
  if ((await fs.promises.stat(summaryFile)).size !== state.summaryBytes) {
    await fs.promises.truncate(summaryFile, state.summaryBytes);
  }
  const resultsHandle = await fs.promises.open(resultFile, 'a');
  const summaryHandle = await fs.promises.open(summaryFile, 'a');
  const completed = new Set(state.completed);
  let nextIndex = 0;
  let writes = Promise.resolve();
  let stopLaunching = false;
  const clients = [];
  let successes = 0;
  let errors = 0;

  try {
    async function worker(workerIndex) {
      for (;;) {
      if (stopLaunching) return;
      while (nextIndex < queries.length && completed.has(nextIndex)) nextIndex++;
      if (nextIndex >= queries.length) return;
      const queryIndex = nextIndex++;
      const queryInfo = queries[queryIndex];
      let rows = [];
      let errorText = '';
      try {
        clients[workerIndex] ||= await Innertube.create({
          retrieve_player: false, enable_safety_mode: true, lang: 'en', location: 'US',
        });
        let feed = await clients[workerIndex].search(queryInfo.query, {});
        const seen = new Set();
        for (let page = 0; page < 8 && rows.length < TARGET_PER_QUERY; page++) {
          for (const item of feed.results || []) {
            const result = normalizeResult(item);
            if (!result) continue;
            const key = `${result.resultType}:${result.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            rows.push(result);
            if (rows.length === TARGET_PER_QUERY) break;
          }
          if (rows.length >= TARGET_PER_QUERY || !feed.has_continuation) break;
          await wait(PAGE_DELAY_MS);
          feed = await feed.getContinuation();
        }
      } catch (error) {
        errorText = String(error?.message || error).slice(0, 1000);
      }

      const resultText = rows.map((row, index) => JSON.stringify({
        ...queryInfo, queryIndex, ...row, rank: index + 1,
      })).join('\n') + (rows.length ? '\n' : '');
      const summary = {
        ...queryInfo, queryIndex,
        resultsCollected: rows.length,
        status: errorText ? (rows.length ? 'partial_error' : 'error')
          : rows.length === TARGET_PER_QUERY ? 'complete' : 'fewer_than_50',
        error: errorText,
      };
      const summaryText = `${JSON.stringify(summary)}\n`;
      if (errorText && /429|rate|too many|captcha|bot|blocked/i.test(errorText)) {
        stopLaunching = true;
      }
      writes = writes.then(async () => {
        await resultsHandle.write(resultText);
        await summaryHandle.write(summaryText);
        completed.add(queryIndex);
        let contiguous = 0;
        while (completed.has(contiguous)) contiguous++;
        state = {
          nextQuery: contiguous,
          completed: [...completed].sort((a, b) => a - b),
          completedCount: completed.size,
          resultsBytes: state.resultsBytes + Buffer.byteLength(resultText),
          summaryBytes: state.summaryBytes + Buffer.byteLength(summaryText),
        };
        await saveState(state);
        successes += summary.status === 'complete' ? 1 : 0;
        errors += summary.status === 'error' || summary.status === 'partial_error' ? 1 : 0;
        console.log(`Progress ${completed.size}/${queries.length}; exact-50=${successes}; errors=${errors}; last=${queryInfo.language}/${queryInfo.category} #${queryIndex + 1}: ${rows.length}${errorText ? ` (${errorText})` : ''}`);
      });
      await writes;
      if (stopLaunching) {
        console.log('YouTube appears to be throttling or challenging requests. Active workers are finishing; checkpoint is safe to resume.');
        return;
      }
      await wait(PAGE_DELAY_MS);
      }
    }
    await Promise.all(Array.from({length: WORKER_COUNT}, (_, index) => worker(index)));
    await writes;
  } finally {
    await resultsHandle.close();
    await summaryHandle.close();
  }

  if (completed.size === queries.length) {
    await makeWorkbook(queries);
  } else {
    console.log(`Checkpoint retained at ${workDir}; ${completed.size}/${queries.length} queries committed. Rerun to resume.`);
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
