import { useEffect, type ReactNode } from 'react';
import { LuCircleCheck, LuCircleAlert, LuInfo, LuX, LuInbox } from 'react-icons/lu';
import type { Risk } from '../lib/engine';
import { useStore } from '../store';

export function Card({ title, sub, actions, children, className = '', id }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`card ${className}`} id={id}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions && <div className="actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({ tone = 'grey', children, icon }: { tone?: 'teal' | 'amber' | 'red' | 'blue' | 'grey' | 'violet' | 'navy'; children: ReactNode; icon?: ReactNode }) {
  return <span className={`badge b-${tone}`}>{icon}{children}</span>;
}

const RISK: Record<Risk, { tone: 'red' | 'amber' | 'blue' | 'teal'; label: string }> = {
  critical: { tone: 'red', label: 'Critical' },
  high: { tone: 'amber', label: 'High risk' },
  watch: { tone: 'blue', label: 'Watch' },
  ok: { tone: 'teal', label: 'Healthy' },
};
export function RiskBadge({ risk }: { risk: Risk }) {
  const r = RISK[risk];
  return <Badge tone={r.tone}><span className="dot-s" style={{ background: 'currentColor' }} />{r.label}</Badge>;
}

export function Confidence({ level, label = true }: { level: 1 | 2 | 3; label?: boolean }) {
  const txt = level === 3 ? 'High' : level === 2 ? 'Medium' : 'Low';
  return (
    <span className="row" style={{ gap: 6, display: 'inline-flex' }} title={`${txt} confidence`}>
      <span className={`conf c${level}`} aria-hidden><i /><i /><i /></span>
      {label && <span className="small semi">{txt}</span>}
    </span>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)} aria-pressed={o.value === value}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: { value: T; label: string; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={t.value === value} className={t.value === value ? 'on' : ''} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, sub, onClose, children, footer, wide }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div style={{ flex: 1 }}>
            <h3>{title}</h3>
            {sub && <p>{sub}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><LuX /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ title, sub, onClose, children, head }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; head?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <>
      <div className="drawer-ov" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ fontSize: 18, fontWeight: 800 }}>{title}</h3>
            {sub && <div className="muted small" style={{ marginTop: 2 }}>{sub}</div>}
            {head}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><LuX /></button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
}

export function Field({ label, hint, error, children, full }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; full?: boolean }) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>{label}</label>
      {children}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty">
      <div className="e-ico">{icon ?? <LuInbox size={22} />}</div>
      <b>{title}</b>
      {children && <div className="small" style={{ maxWidth: 360 }}>{children}</div>}
    </div>
  );
}

export function Kpi({ label, value, foot, icon, tone, onClick }: { label: string; value: ReactNode; foot?: ReactNode; icon: ReactNode; tone?: 'dark' | 'teal'; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`kpi ${tone ?? ''}`} onClick={onClick}>
      <div className="kpi-top">
        <span className="kpi-ico">{icon}</span>
        <span className="kpi-label">{label}</span>
      </div>
      <div className="kpi-body">
        <div className="kpi-val num">{value}</div>
        {foot && <div className="kpi-foot">{foot}</div>}
      </div>
    </Tag>
  );
}

export function Notice({ tone = 'info', children, icon }: { tone?: 'info' | 'warn' | 'good' | 'danger' | 'grey'; children: ReactNode; icon?: ReactNode }) {
  const I = tone === 'good' ? LuCircleCheck : tone === 'warn' || tone === 'danger' ? LuCircleAlert : LuInfo;
  return <div className={`notice ${tone}`}>{icon ?? <I size={16} />}<div>{children}</div></div>;
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === 'error' ? <LuCircleAlert size={18} /> : <LuCircleCheck size={18} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%', style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skel" style={{ height: h, width: w, ...style }} />;
}

export function DemoTag({ children = 'Demo data' }: { children?: ReactNode }) {
  return <Badge tone="violet">{children}</Badge>;
}

export function ProgressBar({ value, tone = 'teal' }: { value: number; tone?: 'teal' | 'amber' | 'red' | 'blue' }) {
  const c = tone === 'teal' ? 'var(--teal-500)' : tone === 'amber' ? 'var(--amber-500)' : tone === 'red' ? 'var(--red-500)' : 'var(--blue-500)';
  return <div className="bar"><i style={{ width: `${Math.max(2, Math.min(100, value * 100))}%`, background: c }} /></div>;
}
