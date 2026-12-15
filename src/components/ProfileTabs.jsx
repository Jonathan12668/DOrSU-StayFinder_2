import { useEffect, useRef } from 'react';

// Sticky profile tab bar (shared layout): underline on the active tab,
// roving tabindex with arrow/Home/End keys and automatic activation,
// horizontally scrollable on touch screens with the active tab kept in
// view. Semantics follow the ARIA tabs pattern (tablist/tab).
export default function ProfileTabs({ tabs, value, onChange, ariaLabel = 'Profile sections' }) {
  const btnRefs = useRef([]);

  useEffect(() => {
    const activeIndex = tabs.findIndex((t) => t.id === value);
    btnRefs.current[activeIndex]?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [value, tabs]);

  function activate(index, focus = true) {
    const tab = tabs[index];
    if (!tab) return;
    onChange(tab.id);
    if (focus) btnRefs.current[index]?.focus();
  }

  function onKeyDown(event) {
    const current = tabs.findIndex((t) => t.id === value);
    let next = null;
    if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    activate(next);
  }

  return (
    <div className="sf-profile-tabs" role="tablist" aria-label={ariaLabel} onKeyDown={onKeyDown}>
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(el) => { btnRefs.current[index] = el; }}
          type="button"
          role="tab"
          id={`sf-tab-${tab.id}`}
          className={`sf-profile-tab${tab.id === value ? ' is-active' : ''}`}
          aria-selected={tab.id === value}
          tabIndex={tab.id === value ? 0 : -1}
          onClick={() => activate(index, false)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
