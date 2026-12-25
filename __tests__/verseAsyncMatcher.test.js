import {NativeModules} from 'react-native';
import {identifyDetailed, identifyDetailedAsync, nearMisses, nearMissesAsync} from '../src/verses/matcher';
import {applyTuning} from '../src/verses/tuning';

jest.mock('react-native', () => ({NativeModules: {VerseRecognition: {}}}));

const candidate = {
  id: 'test-verse', ref: 'Test 1', score: 40,
  runChars: 35, solidRatio: 0.7, coverage: 0.5,
};
const text = 'देहिनोऽस्मिन्यथा देहे कौमारं यौवनं जरा तथा देहान्तरप्राप्तिः';

beforeAll(() => {
  NativeModules.VerseRecognition.matchHashes = jest.fn(() => [candidate]);
  NativeModules.VerseRecognition.matchHashesAsync = jest.fn(async () => [candidate]);
});

beforeEach(() => {
  NativeModules.VerseRecognition.matchHashes.mockClear();
  NativeModules.VerseRecognition.matchHashesAsync.mockReset().mockResolvedValue([candidate]);
  applyTuning({});
});

test('background matching applies the same rules and query as synchronous matching', async () => {
  const sync = identifyDetailed(text);
  const asyncResult = await identifyDetailedAsync(text);
  expect(asyncResult).toEqual(sync);
  expect(NativeModules.VerseRecognition.matchHashesAsync.mock.calls[0])
    .toEqual(NativeModules.VerseRecognition.matchHashes.mock.calls[0]);
});

test('background diagnostic candidates match the existing result', async () => {
  expect(await nearMissesAsync(text)).toEqual(nearMisses(text));
});

const shortText = 'धर्मस्थापनहेतुसाधु';
const shortCandidate = {
  id: 'cc-madhya-17.185', ref: 'CC Madhya 17.185', book: 'cc',
  score: 8, runChars: 12, solidRatio: 0.875, coverage: 0.2,
};

test('accepts a distinctive short CC or BG quote on the fallback path', async () => {
  for (const book of ['cc', 'bg']) {
    const hit = {...shortCandidate, book};
    NativeModules.VerseRecognition.matchHashesAsync.mockResolvedValueOnce([hit]);
    expect(await identifyDetailedAsync(shortText)).toEqual({
      hit, why: 'matched (short quotation)', shortQuote: true,
    });
  }
});

test.each([
  ['low solidity', {...shortCandidate, solidRatio: 0.84}],
  ['shorter than 12', {...shortCandidate, runChars: 11}],
  ['a song', {...shortCandidate, book: 'songs'}],
])('rejects short quotes with %s', async (_label, hit) => {
  NativeModules.VerseRecognition.matchHashesAsync.mockResolvedValue([hit]);
  expect((await identifyDetailedAsync(shortText)).hit).toBeNull();
});

test('rejects a short quote if a rival from any book is close', async () => {
  NativeModules.VerseRecognition.matchHashesAsync.mockResolvedValue([
    shortCandidate, {...shortCandidate, id: 'sb-1.1.1', book: 'sb', score: 6},
  ]);
  expect((await identifyDetailedAsync(shortText)).hit).toBeNull();
});

test('does not bypass a penalised entry or match only stale text', async () => {
  applyTuning({penalise: [shortCandidate.id]});
  NativeModules.VerseRecognition.matchHashesAsync.mockResolvedValue([shortCandidate]);
  expect((await identifyDetailedAsync(shortText)).hit).toBeNull();
  applyTuning({});
  expect((await identifyDetailedAsync(shortText, 'कृष्ण')).hit).toBeNull();
});

test('checks the latest fragment if the full history has no ordinary match', async () => {
  NativeModules.VerseRecognition.matchHashesAsync
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([shortCandidate]);
  const result = await identifyDetailedAsync(text, shortText);
  expect(result.hit).toEqual(shortCandidate);
  expect(result.shortQuote).toBe(true);
  expect(NativeModules.VerseRecognition.matchHashesAsync.mock.calls.map(call => call[1]))
    .toEqual([22, 0]);
});

test('does not let the short-quote path bypass an ordinary tie', async () => {
  const rival = {...candidate, id: 'other', score: candidate.score * 0.95};
  NativeModules.VerseRecognition.matchHashesAsync.mockResolvedValue([candidate, rival]);
  const result = await identifyDetailedAsync(text, shortText);
  expect(result.hit).toBeNull();
  expect(result.why).toMatch(/^tie:/);
  expect(NativeModules.VerseRecognition.matchHashesAsync).toHaveBeenCalledTimes(1);
});
