// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ProfileTabs from './ProfileTabs';

// jsdom lacks scrollIntoView.
window.HTMLElement.prototype.scrollIntoView = vi.fn();

afterEach(() => cleanup());

const tabs = [
  { id: 'posts', label: 'Posts' },
  { id: 'about', label: 'About' },
  { id: 'photos', label: 'Photos' },
];

describe('ProfileTabs', () => {
  it('marks the active tab with aria-selected and roving tabindex', () => {
    render(<ProfileTabs tabs={tabs} value="about" onChange={() => {}} />);
    expect(screen.getByRole('tab', { name: 'Posts' }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tab', { name: 'About' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'About' }).tabIndex).toBe(0);
    expect(screen.getByRole('tab', { name: 'Photos' }).tabIndex).toBe(-1);
  });

  it('activates tabs on click', () => {
    const onChange = vi.fn();
    render(<ProfileTabs tabs={tabs} value="posts" onChange={onChange} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
    expect(onChange).toHaveBeenCalledWith('photos');
  });

  it('moves with arrow keys and wraps around', () => {
    const onChange = vi.fn();
    render(<ProfileTabs tabs={tabs} value="photos" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('posts');
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith('about');
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'Home' });
    expect(onChange).toHaveBeenCalledWith('posts');
  });
});
