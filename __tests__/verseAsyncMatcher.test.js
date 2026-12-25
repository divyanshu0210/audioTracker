import {NativeModules} from 'react-native';
import {identifyDetailed, identifyDetailedAsync, nearMisses, nearMissesAsync} from '../src/verses/matcher';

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
