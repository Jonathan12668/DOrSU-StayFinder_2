// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PhotoMosaic from './PhotoMosaic';

afterEach(() => cleanup());

const tiles = (n) =>
  Array.from({ length: n }, (_, i) => ({ src: `https://cdn.example/${i}.webp`, alt: `Room photo ${i + 1} of ${n} at Sunrise BH` }));

describe('PhotoMosaic', () => {
  it('renders the tasteful placeholder when there are no photos', () => {
    render(<PhotoMosaic photos={[]} placeholderLabel="No room photos yet" />);
    expect(screen.getByRole('img', { name: 'No room photos yet' })).toBeTruthy();
    expect(screen.queryAllByRole('img')).toHaveLength(1);
  });

  it('uses layout classes for 1, 2, 3, 4 and 5 photos', () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const { container, unmount } = render(<PhotoMosaic photos={tiles(n)} />);
      expect(container.querySelector(`.sf-mosaic-${n}`)).toBeTruthy();
      expect(container.querySelectorAll('.sf-mosaic-tile')).toHaveLength(n);
      expect(container.querySelectorAll('img')).toHaveLength(n);
      unmount();
    }
  });

  it('shows a "+1" overlay on the last tile for 6 photos (5-tile layout)', () => {
    const { container } = render(<PhotoMosaic photos={tiles(6)} onOpen={() => {}} />);
    expect(container.querySelector('.sf-mosaic-5')).toBeTruthy();
    expect(container.querySelectorAll('.sf-mosaic-tile')).toHaveLength(5);
    expect(container.querySelector('.sf-mosaic-more')?.textContent).toBe('+1');
  });

  it('counts all hidden photos in the overlay', () => {
    const { container } = render(<PhotoMosaic photos={tiles(9)} onOpen={() => {}} />);
    expect(container.querySelector('.sf-mosaic-more')?.textContent).toBe('+4');
  });

  it('lazy-loads tiles with descriptive alt text', () => {
    render(<PhotoMosaic photos={tiles(3)} />);
    const imgs = screen.getAllByRole('img');
    expect(imgs).toHaveLength(3);
    expect(imgs[1].getAttribute('alt')).toBe('Room photo 2 of 3 at Sunrise BH');
    expect(imgs[0].getAttribute('loading')).toBe('lazy');
    expect(imgs[0].getAttribute('decoding')).toBe('async');
  });

  it('opens the lightbox at the tapped tile index', () => {
    const onOpen = vi.fn();
    render(<PhotoMosaic photos={tiles(5)} onOpen={onOpen} />);
    const buttons = screen.getAllByRole('button');
    fireEvent.click(buttons[3]);
    expect(onOpen).toHaveBeenCalledWith(3);
    expect(buttons[3].getAttribute('aria-label')).toContain('Room photo 4 of 5');
  });

  it('renders plain tiles (no buttons) without onOpen', () => {
    render(<PhotoMosaic photos={tiles(2)} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('fixes the block aspect ratio via style', () => {
    const { container } = render(<PhotoMosaic photos={tiles(1)} aspect="16 / 10" />);
    expect(container.querySelector('.sf-mosaic')?.getAttribute('style')).toContain('aspect-ratio: 16 / 10');
  });
});
