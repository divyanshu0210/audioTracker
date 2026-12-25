import usePlayerTimeStore from '../src/music/VLCPlayer/usePlayerTimeStore';

test('unchanged player status does not notify subscribers', () => {
  usePlayerTimeStore.setState({currentTime: 0, isBuffering: true});
  const listener = jest.fn();
  const unsubscribe = usePlayerTimeStore.subscribe(listener);

  usePlayerTimeStore.getState().setIsBuffering(true);
  usePlayerTimeStore.getState().setCurrentTime(0);
  expect(listener).not.toHaveBeenCalled();

  usePlayerTimeStore.getState().setIsBuffering(false);
  usePlayerTimeStore.getState().setCurrentTime(1000);
  expect(listener).toHaveBeenCalledTimes(2);
  expect(usePlayerTimeStore.getState().currentTime).toBe(1000);
  unsubscribe();
});
