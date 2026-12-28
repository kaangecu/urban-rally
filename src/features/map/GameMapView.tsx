import { memo, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, useMap, Circle } from 'react-leaflet';
import { DivIcon, type LatLngExpression } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed } from 'lucide-react';
import { useEventStore } from '../../store/eventStore';
import { useMapStore } from '../../store/mapStore';
import { useTrackUserLocation } from '../../hooks/useTrackUserLocation';
import { useTaskStore } from '../../store/taskStore';
import { useAuthStore } from '../../store/authStore';
import type { Task } from '../../../shared/schema';
import { formatPoints } from '../../utils/format';
import { getTaskTypeInfo } from '../../utils/taskTypes';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { TaskTypeTag } from '../../components/ui/TaskTypeTag';
import { getTileLayer } from '../../config/app.config';
import { getThemeName } from '../../utils/theme';
import { getMarkerState, getStartView, type MarkerState } from './markers';
import { markerIcon } from './markerIcon';

// Map controller component to handle center/zoom updates
function MapController() {
  const map = useMap();
  const center = useMapStore((state) => state.center);
  const zoom = useMapStore((state) => state.zoom);

  useEffect(() => {
    if (center) {
      map.setView(center, zoom);
    }
  }, [center, zoom, map]);

  return null;
}

const userIcon = new DivIcon({
  className: '',
  html: '<span class="ur-me"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

// User location marker component
function UserLocationMarker() {
  const userLocation = useMapStore((state) => state.userLocation);
  const focusOnUser = useMapStore((state) => state.focusOnUser);
  const centredRef = useRef(false);
  useTrackUserLocation();

  // Centre on the player once, when they are first located
  useEffect(() => {
    if (userLocation && !centredRef.current) {
      centredRef.current = true;
      focusOnUser();
    }
  }, [userLocation, focusOnUser]);

  if (!userLocation) return null;

  return (
    <Marker position={[userLocation.lat, userLocation.lng]} icon={userIcon} title="Your location" keyboard={false} />
  );
}

// Task marker component
interface TaskMarkerProps {
  task: Task;
  state: MarkerState;
  selected: boolean;
}

// memo: a location tick re-renders GameMap, but only markers whose state changed re-render
const TaskMarker = memo(function TaskMarker({ task, state, selected }: TaskMarkerProps) {
  const setSelectedMarkerId = useMapStore((state) => state.setSelectedMarkerId);

  if (!task.coordinates) return null;

  return (
    <>
      <Marker
        position={[task.coordinates.lat, task.coordinates.lng]}
        icon={markerIcon(task, state, selected)}
        eventHandlers={{
          click: () => setSelectedMarkerId(task.id),
        }}
      />
      {/* Show radius circle for GPS tasks */}
      {(task.type === 'GPS' || task.type === 'GPS_LOCATION') && task.radius && (
        <Circle
          center={[task.coordinates.lat, task.coordinates.lng]}
          radius={task.radius}
          pathOptions={{ className: 'ur-radius', weight: 2, dashArray: '5, 5', fillOpacity: 0.1 }}
        />
      )}
    </>
  );
});

export function TaskPeek({ task, state, onClose }: { task: Task | null; state: MarkerState; onClose: () => void }) {
  const setSelectedTask = useTaskStore((store) => store.setSelectedTask);
  if (!task) return null;
  const { label, Icon } = getTaskTypeInfo(task.type);
  const completed = state === 'done';
  // Expired or not unlocked yet: the server would refuse it, so it can't be started from here
  const closed = state === 'expired' || state === 'locked';

  return (
    <Sheet
      open
      title={task.title}
      onClose={onClose}
      footer={
        <Button
          block
          disabled={closed}
          onClick={() => {
            onClose();
            setSelectedTask(task);
          }}
        >
          Open
        </Button>
      }
    >
      <div className="flex flex-col items-start gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <TaskTypeTag label={label} Icon={Icon} sponsored={!!task.sponsorName} />
          {completed ? (
            <Badge variant="done">{formatPoints(task.points)} earned</Badge>
          ) : (
            <Badge variant="points">{formatPoints(task.points, { signed: true })}</Badge>
          )}
        </div>
        {task.description && <p className="line-clamp-3">{task.description}</p>}
        {closed && <p className="text-text-muted">{state === 'expired' ? 'This task has expired.' : 'This task opens later.'}</p>}
      </div>
    </Sheet>
  );
}

export function GameMapView() {
  const team = useAuthStore((state) => state.team);
  const tenant = useAuthStore((state) => state.tenant);
  const tasks = useTaskStore((state) => state.tasks);
  const tiles = getTileLayer(getThemeName(tenant));
  const event = useEventStore((state) => state.event);
  // One selector per value, so the map only re-renders for what it shows
  const center = useMapStore((state) => state.center);
  const zoom = useMapStore((state) => state.zoom);
  const userLocation = useMapStore((state) => state.userLocation);
  const selectedMarkerId = useMapStore((state) => state.selectedMarkerId);
  const centreSource = useMapStore((state) => state.centreSource);
  const setStartView = useMapStore((state) => state.setStartView);
  const setSelectedMarkerId = useMapStore((state) => state.setSelectedMarkerId);
  const setMapReady = useMapStore((state) => state.setMapReady);
  const focusOnUser = useMapStore((state) => state.focusOnUser);

  // Start on the event area (mapCenter, mapZoom), or on the middle of the tasks
  // until the event has loaded, then move to the event area once. The player's
  // own position takes over once known, and nothing moves the map after that.
  useEffect(() => {
    const view = getStartView(centreSource, tasks, event);
    if (!view) return;
    const same = center && center[0] === view.center[0] && center[1] === view.center[1];
    if (!same || view.source !== centreSource) setStartView(view);
    setMapReady(true);
  }, [center, centreSource, tasks, event, setStartView, setMapReady]);

  if (!center) return null;

  const tasksWithLocation = tasks.filter((task) => task.coordinates);
  const isCompleted = (task: Task) => team?.completedTaskIds.includes(task.id) ?? false;
  const selectedTask = tasksWithLocation.find((task) => task.id === selectedMarkerId) ?? null;
  const eventEnd = event?.endDate instanceof Date ? event.endDate : undefined;
  const markerState = (task: Task) => getMarkerState(task, { completed: isCompleted(task), userLocation, eventEnd });

  return (
    <div className="h-full relative">
      <MapContainer center={center as LatLngExpression} zoom={zoom} className="h-full w-full z-0" zoomControl={false}>
        {/* key remounts the layer when the theme changes */}
        {/* CORS request, so the service worker caches a real response, not an opaque one (vite.config.ts) */}
        <TileLayer key={tiles.url} crossOrigin="" attribution={tiles.attribution} url={tiles.url} />

        <MapController />
        <UserLocationMarker />

        {tasksWithLocation.map((task) => (
          <TaskMarker
            key={task.id}
            task={task}
            state={markerState(task)}
            selected={task.id === selectedMarkerId}
          />
        ))}
      </MapContainer>

      <button
        type="button"
        aria-label="Centre on my location"
        onClick={focusOnUser}
        disabled={!userLocation}
        className="ur-glass absolute top-4 right-4 z-10 grid place-items-center size-11 rounded-pill text-text shadow-nav disabled:text-text-faint focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2"
      >
        <LocateFixed className="size-6" aria-hidden="true" />
      </button>

      <TaskPeek
        task={selectedTask}
        state={selectedTask ? markerState(selectedTask) : 'open'}
        onClose={() => setSelectedMarkerId(null)}
      />
    </div>
  );
}
