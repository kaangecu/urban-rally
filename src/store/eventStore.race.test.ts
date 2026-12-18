import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from '../../shared/schema';
import { getEventById } from '../services/event.service';
import { useEventStore } from './eventStore';

vi.mock('../services/event.service', () => ({ getEventById: vi.fn() }));

const read = vi.mocked(getEventById);
const event = (id: string) => ({ id, name: id }) as Event;
function deferred() {
  let resolve!: (value: Event) => void;
  const promise = new Promise<Event>((done) => (resolve = done));
  return { promise, resolve };
}

describe('eventStore with reads in flight', () => {
  beforeEach(() => {
    read.mockReset();
    useEventStore.getState().clear();
  });

  it('keeps the newer event when an older read finishes last', async () => {
    const first = deferred();
    const second = deferred();
    read.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const a = useEventStore.getState().loadEvent('e1');
    const b = useEventStore.getState().loadEvent('e2');
    second.resolve(event('e2'));
    await b;
    first.resolve(event('e1'));
    await a;

    expect(useEventStore.getState().event?.id).toBe('e2');
  });

  it('reads once when the same event is asked for twice at the same time', async () => {
    const only = deferred();
    read.mockReturnValueOnce(only.promise);

    const a = useEventStore.getState().loadEvent('e1');
    const b = useEventStore.getState().loadEvent('e1');
    only.resolve(event('e1'));
    await Promise.all([a, b]);

    expect(read).toHaveBeenCalledOnce();
    expect(useEventStore.getState().event?.id).toBe('e1');
  });

  it('drops a read that finishes after clear (logout)', async () => {
    const only = deferred();
    read.mockReturnValueOnce(only.promise);

    const a = useEventStore.getState().loadEvent('e1');
    useEventStore.getState().clear();
    only.resolve(event('e1'));
    await a;

    expect(useEventStore.getState().event).toBeNull();
  });
});
