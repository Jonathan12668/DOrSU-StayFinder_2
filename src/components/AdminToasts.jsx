import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

/** Fire a toast anywhere in the app: toast('Saved', 'success'|'error'|'info') */
export function toast(message, type = 'success') {
  window.dispatchEvent(new CustomEvent('sf-toast', { detail: { message, type } }));
}

export default function AdminToasts() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const handler = event => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts(current => [...current.slice(-4), { id, ...event.detail }]);
      window.setTimeout(() => {
        setToasts(current => current.filter(item => item.id !== id));
      }, 4500);
    };
    window.addEventListener('sf-toast', handler);
    return () => window.removeEventListener('sf-toast', handler);
  }, []);

  if (!toasts.length) return null;
  return (
    <div className="sf-toasts" aria-live="polite">
      {toasts.map(item => (
        <div key={item.id} className={`sf-toast sf-toast-${item.type}`} role={item.type === 'error' ? 'alert' : 'status'}>
          {item.type === 'error' ? <AlertTriangle size={18} /> : item.type === 'info' ? <Info size={18} /> : <CheckCircle2 size={18} />}
          <span>{item.message}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setToasts(current => current.filter(t => t.id !== item.id))}>
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
