import { lazy, Suspense } from 'react';
import { MapPinOff } from 'lucide-react';
import { EmptyState } from '../../components/ui/EmptyState';

function MapLoadFailed() {
  return (
    <EmptyState
      Icon={MapPinOff}
      title="The map didn't load"
      text="Check your connection and reload. The task list works without it."
      actionLabel="Reload"
      onAction={() => location.reload()}
    />
  );
}

// Leaflet and the map code load the first time the map opens, so the join
// screen and the task list start without them. Offline it opens only once the
// generated service worker (D4, #116) precaches the chunk.
const GameMapView = lazy(() =>
  import('./GameMapView').then(
    (module) => ({ default: module.GameMapView }),
    () => ({ default: MapLoadFailed }),
  ),
);

export function GameMap() {
  return (
    <Suspense
      fallback={
        <div role="status" aria-label="Loading the map" className="h-full w-full bg-surface-raised animate-pulse motion-reduce:animate-none" />
      }
    >
      <GameMapView />
    </Suspense>
  );
}
