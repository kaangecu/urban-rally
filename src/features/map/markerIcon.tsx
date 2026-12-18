import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { LucideIcon } from 'lucide-react';
import { DivIcon } from 'leaflet';
import type { Task } from '../../../shared/schema';
import { getTaskTypeInfo, TASK_TYPE_ICONS } from '../../utils/taskTypes';
import { getMarkerLabel, type MarkerState } from './markers';

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The SVG of each task type icon, rendered once when this module loads. Not
// react-dom/server's renderToStaticMarkup, which would put ~190 KB of server
// renderer in the client bundle, and not during a render, where flushSync can't run.
function iconMarkup(Icon: LucideIcon): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(<Icon className="ur-marker__icon" aria-hidden="true" />));
  const html = host.innerHTML;
  root.unmount();
  return html;
}
const iconSvg = new Map(TASK_TYPE_ICONS.map((Icon) => [Icon, iconMarkup(Icon)]));

// Leaflet replaces the marker element whenever it gets a new icon object, which drops keyboard focus,
// so hand back the same DivIcon until the marker's look or name actually changes
const cache = new Map<string, DivIcon>();

export function markerIcon(task: Task, state: MarkerState, selected: boolean): DivIcon {
  const label = getMarkerLabel(task, state);
  const key = `${task.type}|${state}|${selected}|${label}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const icon = iconSvg.get(getTaskTypeInfo(task.type).Icon) ?? '';
  const divIcon = new DivIcon({
    className: '',
    // The name lives in the icon (Leaflet gives it role="button"), so it updates whenever the icon does
    html: `<span class="ur-marker ur-marker--${state}${selected ? ' ur-marker--selected' : ''}"><span class="ur-marker__shape"></span>${icon}<span class="sr-only">${escapeHtml(label)}</span></span>`,
    iconSize: [44, 44],
    iconAnchor: [22, 44],
  });
  cache.set(key, divIcon);
  return divIcon;
}
