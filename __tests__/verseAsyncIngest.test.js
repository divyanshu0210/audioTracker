import useVerseStore from '../src/verses/useVerseStore';
import {identifyDetailedAsync} from '../src/verses/matcher';

jest.mock('../src/verses/matcher', () => ({
  identifyDetailedAsync: jest.fn(),
  nearMissesAsync: jest.fn(async () => []),
}));
jest.mock('../src/verses/feedback', () => ({
  enqueue: jest.fn(async () => {}),
  flush: jest.fn(async () => {}),
}));

const noMatch = {hit: null, why: 'none'};
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
};

beforeEach(() => {
  identifyDetailedAsync.mockReset();
  useVerseStore.getState().reset();
  useVerseStore.getState().setEnabled(true);
});

test('processes recognized windows in arrival order', async () => {
  const first = deferred();
  identifyDetailedAsync.mockReturnValueOnce(first.promise).mockResolvedValue(noMatch);
  const one = useVerseStore.getState().ingest('first window', 1);
  const two = useVerseStore.getState().ingest('second window', 1);
  await Promise.resolve();
  expect(identifyDetailedAsync).toHaveBeenCalledTimes(1);
  first.resolve(noMatch);
  await Promise.all([one, two]);
  expect(identifyDetailedAsync).toHaveBeenCalledTimes(2);
  expect(useVerseStore.getState().heardText()).toBe('first window second window');
});

test.each(['onSeek', 'reset', 'disable'])(
  '%s invalidates a pending result without holding up new audio',
  async action => {
    const first = deferred();
    identifyDetailedAsync.mockReturnValueOnce(first.promise).mockResolvedValue(noMatch);
    const old = useVerseStore.getState().ingest('old window', 1);
    await Promise.resolve();
    if (action === 'disable') {
      useVerseStore.getState().setEnabled(false);
      useVerseStore.getState().setEnabled(true);
    } else {
      useVerseStore.getState()[action]();
    }
    const next = useVerseStore.getState().ingest('new window', 1);
    await next;
    first.resolve({hit: {id: 'stale'}, why: 'stale'});
    await old;
    expect(useVerseStore.getState().current).toBeNull();
    expect(useVerseStore.getState().heardText()).toContain('new window');
    if (action !== 'disable') {
      expect(useVerseStore.getState().heardText()).not.toContain('old window');
    }
  },
);

test('a failed lookup does not block later windows', async () => {
  identifyDetailedAsync.mockRejectedValueOnce(new Error('failed')).mockResolvedValue(noMatch);
  const first = useVerseStore.getState().ingest('first window', 1);
  const second = useVerseStore.getState().ingest('second window', 1);
  await expect(first).rejects.toThrow('failed');
  await expect(second).resolves.toBeUndefined();
  expect(identifyDetailedAsync).toHaveBeenCalledTimes(2);
});

test('a qualifying short quote can be shown without a second recognition pass', async () => {
  const hit = {id: 'cc-madhya-17.185', runChars: 12, solidRatio: 0.875, coverage: 0.2};
  identifyDetailedAsync.mockResolvedValue({hit, why: 'matched (short quotation)', shortQuote: true});
  await useVerseStore.getState().ingest('धर्मस्थापनहेतुसाधु', 1);
  expect(useVerseStore.getState().current?.id).toBe(hit.id);
});

test('low-confidence speech does not reach the short-quote matcher', async () => {
  await useVerseStore.getState().ingest('धर्मस्थापनहेतुसाधु', 0.18);
  expect(identifyDetailedAsync).not.toHaveBeenCalled();
});
