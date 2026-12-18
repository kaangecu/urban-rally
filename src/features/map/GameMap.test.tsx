import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GameMap } from './GameMap';

vi.mock('./GameMapView', () => ({ GameMapView: () => <p>Leaflet map</p> }));

describe('GameMap', () => {
  it('loads the map code on first open, with a placeholder until it arrives', async () => {
    render(<GameMap />);
    expect(screen.getByRole('status', { name: 'Loading the map' })).toBeInTheDocument();
    expect(await screen.findByText('Leaflet map')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading the map' })).not.toBeInTheDocument();
  });
});
