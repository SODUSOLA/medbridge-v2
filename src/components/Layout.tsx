import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  LuLayoutGrid, LuBrainCircuit, LuPackage, LuShoppingCart, LuNetwork, LuRadar, LuLeaf, LuSettings, LuPlus, LuBell, LuSearch,
  LuLogOut, LuHospital, LuPackageMinus, LuPackagePlus, LuSend, LuFileText, LuFlaskConical, LuUserCog, LuTriangleAlert, LuCircleCheck,
} from 'react-icons/lu';
import { navigate, type Page } from '../router';
import { ROLES, useStore } from '../store';
import { allRecommendations, facility } from '../lib/engine';
import type { RoleId } from '../types';
import { initials } from '../lib/util';
import { Brand } from './Brand';
import { PageScrollUI } from './ui';

const NAV: { page: Page; label: string; icon: ReactNode }[] = [
  { page: 'overview', label: 'Overview', icon: <LuLayoutGrid /> },
  { page: 'demand', label: 'Demand Intelligence', icon: <LuBrainCircuit /> },
  { page: 'inventory', label: 'Inventory', icon: <LuPackage /> },
  { page: 'procurement', label: 'Procurement', icon: <LuShoppingCart /> },
  { page: 'network', label: 'Resource Network', icon: <LuNetwork /> },
  { page: 'signals', label: 'Public Health Signals', icon: <LuRadar /> },
  { page: 'impact', label: 'Impact & Reports', icon: <LuLeaf /> },
];

export const PAGE_META: Record<Page, { title: string; sub: string }> = {
  overview: { title: 'Overview', sub: 'Your facility’s resource situation at a glance' },
  demand: { title: 'Demand Intelligence', sub: 'Forecasts, external signals and explainable recommendations' },
  inventory: { title: 'Inventory', sub: 'Stock, batches, expiry and movements (FEFO)' },
  procurement: { title: 'Procurement', sub: 'Turn intelligence into reviewed purchasing decisions' },
  network: { title: 'Resource Network', sub: 'Discover eligible resources at participating facilities' },
  signals: { title: 'Public Health Signals', sub: 'External surveillance context for resource planning' },
  impact: { title: 'Impact & Reports', sub: 'SDG 12 · measured, estimated and simulated outcomes' },
  settings: { title: 'Settings', sub: 'Facility, roles, planning rules and data sources' },
};

export function Layout({ page, children }: { page: Page; children: ReactNode }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const me = facility(db, fid);
  const recs = useMemo(() => allRecommendations(db, fid), [db, fid]);
  const critical = recs.filter((r) => r.risk === 'critical').length;
  const incoming = db.transfers.filter((t) => t.supplyingFacilityId === fid && t.status === 'Submitted').length;
  const [fab, setFab] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; y: number; h: boolean; show: boolean }>({ x: 0, y: 0, h: false, show: false });
  const [bump, setBump] = useState(0);

  // Slide the pop-out indicator to the active section.
  useLayoutEffect(() => {
    const place = () => {
      const rail = railRef.current;
      const btn = rail?.querySelector<HTMLElement>('.rail-item.active');
      if (!rail || !btn || btn.offsetWidth === 0 || btn.offsetParent === null) { setInd((v) => ({ ...v, show: false })); return; }
      const horizontal = getComputedStyle(rail).flexDirection === 'row';
      let x = btn.offsetLeft + btn.offsetWidth / 2;
      let y = btn.offsetTop + btn.offsetHeight / 2;
      let p = btn.offsetParent as HTMLElement | null;
      while (p && p !== rail) { x += p.offsetLeft; y += p.offsetTop; p = p.offsetParent as HTMLElement | null; }
      setInd({ x, y, h: horizontal, show: true });
    };
    place();
    const ro = new ResizeObserver(place);
    if (railRef.current) ro.observe(railRef.current);
    window.addEventListener('resize', place);
    return () => { ro.disconnect(); window.removeEventListener('resize', place); };
  }, [page, critical, incoming]);
  useEffect(() => setBump((b) => b + 1), [page]);

  return (
    <div className="shell">
      <nav className="rail-wrap" aria-label="Main navigation">
        <button className="rail-logo" onClick={() => navigate('overview')} aria-label="MedBridge home" style={{ border: 0 }}>
          <Brand size={34} />
        </button>
        <div className="rail" ref={railRef}>
          <span key={bump} className={`rail-indicator ${ind.h ? 'h' : 'v'} ${ind.show ? '' : 'hidden'}`} style={{ ['--ix' as string]: `${ind.x}px`, ['--iy' as string]: `${ind.y}px` }} aria-hidden>
            <span className="rail-indicator-pop" />
          </span>
          {NAV.slice(0, 1).map((n) => <RailItem key={n.page} {...n} active={page === n.page} />)}
          <div style={{ position: 'relative' }}>
            <button className="rail-fab" onClick={() => setFab((v) => !v)} aria-label="Quick actions" aria-expanded={fab}><LuPlus /></button>
            {fab && <QuickActions onClose={() => setFab(false)} />}
          </div>
          {NAV.slice(1).map((n) => (
            <RailItem key={n.page} {...n} active={page === n.page} badge={n.page === 'network' ? incoming : n.page === 'demand' ? critical : 0} />
          ))}
          <div className="rail-bottom">
            <div className="rail-sep" />
            <RailItem page="settings" label="Settings" icon={<LuSettings />} active={page === 'settings'} />
            <button className="rail-item" onClick={actions.logout} aria-label="Sign out"><LuLogOut /><span className="tip">Sign out</span></button>
            <div className="avatar" title={session!.name} style={{ marginTop: 6 }}>{initials(session!.name)}</div>
          </div>
        </div>
      </nav>
      <PageScrollUI />
      <main className="main">
        <TopBar page={page} facilityName={me.name} facilityLga={`${me.lga}, ${me.state}`} />
        <div key={page} className="page-enter">{children}</div>
      </main>
    </div>
  );
}

function RailItem({ page, label, icon, active, badge }: { page: Page; label: string; icon: ReactNode; active: boolean; badge?: number }) {
  return (
    <button className={`rail-item ${active ? 'active' : ''}`} onClick={() => navigate(page)} aria-label={label} aria-current={active ? 'page' : undefined}>
      {icon}
      {!!badge && <span className="rail-badge">{badge}</span>}
      <span className="tip">{label}</span>
    </button>
  );
}

function useOutside(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => document.addEventListener('mousedown', h));
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [onClose]);
  return ref;
}

function QuickActions({ onClose }: { onClose: () => void }) {
  const ref = useOutside(onClose);
  const go = (p: Page, params: Record<string, string>) => { onClose(); navigate(p, params); };
  return (
    <div ref={ref} className="menu" style={{ left: 'calc(100% + 14px)', right: 'auto', top: -6 }}>
      <div className="xs muted strong" style={{ padding: '4px 10px 6px', textTransform: 'uppercase', letterSpacing: '.06em' }}>Quick actions</div>
      <button className="mi" onClick={() => go('inventory', { action: 'issue' })}><LuPackageMinus /> Record stock issued</button>
      <button className="mi" onClick={() => go('inventory', { action: 'receive' })}><LuPackagePlus /> Record incoming stock</button>
      <button className="mi" onClick={() => go('network', { tab: 'find' })}><LuSend /> Request a resource</button>
      <button className="mi" onClick={() => go('procurement', { tab: 'orders', action: 'new' })}><LuFileText /> New purchase order</button>
      <button className="mi" onClick={() => go('demand', {})}><LuFlaskConical /> Review forecasts</button>
    </div>
  );
}

function TopBar({ page, facilityName, facilityLga }: { page: Page; facilityName: string; facilityLga: string }) {
  const meta = PAGE_META[page];
  return (
    <header className="topbar">
      <button className="mobile-brand" onClick={() => navigate('overview')} aria-label="MedBridge home"><Brand size={24} /></button>
      <div className="page-title">
        <h1>{meta.title}</h1>
        <p>{meta.sub}</p>
      </div>
      <div className="top-actions">
        <GlobalSearch />
        <div className="facility-chip hide-sm" title="Your facility. Records are isolated per facility.">
          <span className="fi"><LuHospital size={16} /></span>
          <div><b>{facilityName}</b><span>{facilityLga}</span></div>
        </div>
        <Notifications />
        <UserMenu />
      </div>
    </header>
  );
}

function GlobalSearch() {
  const { db, session } = useStore();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const ref = useOutside(() => { setOpen(false); setExpanded(false); });
  const term = q.trim().toLowerCase();
  const prods = term ? (db.stock[session!.facilityId] ?? []).map((s) => db.products.find((p) => p.id === s.productId)!).filter((p) => `${p.id} ${p.name} ${p.category} ${p.strength} ${p.name.split(/[\s-]+/).map((w) => w[0]).join('')}`.toLowerCase().includes(term)).slice(0, 6) : [];
  const facs = term ? db.facilities.filter((f) => `${f.name} ${f.lga}`.toLowerCase().includes(term)).slice(0, 4) : [];
  return (
    <div className={`search-wrap ${expanded ? 'expanded' : ''}`} ref={ref}>
    <button className="icon-btn search-toggle" onClick={() => setExpanded((v) => !v)} aria-label="Search" aria-expanded={expanded}><LuSearch size={18} /></button>
    <div className="search">
      <LuSearch size={16} />
      <input placeholder="Search products, facilities…" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} aria-label="Search" autoFocus={expanded} />
      {open && term && (
        <div className="search-results">
          {!prods.length && !facs.length && <div className="small muted" style={{ padding: 10 }}>No matches for “{q}”.</div>}
          {prods.map((p) => (
            <button key={p.id} onClick={() => { setOpen(false); setQ(''); navigate('demand', { product: p.id }); }}>
              <span className="act-ico"><LuPackage /></span>
              <span><b className="small">{p.name}</b><br /><span className="xs muted">{p.strength} · {p.category}</span></span>
            </button>
          ))}
          {facs.map((f) => (
            <button key={f.id} onClick={() => { setOpen(false); setQ(''); navigate('network', { tab: 'directory', facility: f.id }); }}>
              <span className="act-ico"><LuHospital /></span>
              <span><b className="small">{f.name}</b><br /><span className="xs muted">{f.type} · {f.lga}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
    </div>
  );
}

function Notifications() {
  const { db, session } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useOutside(() => setOpen(false));
  const fid = session!.facilityId;
  const recs = useMemo(() => allRecommendations(db, fid), [db, fid]);
  const items = [
    ...db.transfers.filter((t) => t.supplyingFacilityId === fid && t.status === 'Submitted').map((t) => ({ k: t.id, icon: <LuSend />, tone: 'blue', text: `${facility(db, t.requestingFacilityId).short} requests ${t.qty} × ${db.products.find((p) => p.id === t.productId)!.name}`, go: () => navigate('network', { tab: 'requests' }) })),
    ...recs.filter((r) => r.risk === 'critical').map((r) => ({ k: r.productId, icon: <LuTriangleAlert />, tone: 'red', text: `${r.product.name}: stockout projected in ${Math.floor(r.daysWithArrivals)} days`, go: () => navigate('demand', { product: r.productId }) })),
  ];
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="icon-btn" onClick={() => setOpen((v) => !v)} aria-label={`Notifications (${items.length})`}>
        <LuBell size={18} />
        {items.length > 0 && <span className="dot" />}
      </button>
      {open && (
        <div className="menu" style={{ width: 340 }}>
          <div className="xs muted strong" style={{ padding: '4px 10px 6px', textTransform: 'uppercase', letterSpacing: '.06em' }}>Needs attention</div>
          {!items.length && <div className="row small muted" style={{ padding: 10 }}><LuCircleCheck /> All clear</div>}
          {items.map((i) => (
            <button key={i.k} className="mi" onClick={() => { setOpen(false); i.go(); }} style={{ fontWeight: 500, alignItems: 'flex-start' }}>
              <span className={`badge b-${i.tone}`} style={{ padding: 6 }}>{i.icon}</span>
              <span className="small">{i.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { session, actions } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useOutside(() => setOpen(false));
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="row" onClick={() => setOpen((v) => !v)} style={{ border: 0, background: 'transparent', padding: 0, gap: 8 }} aria-label="Account menu">
        <span className="avatar">{initials(session!.name)}</span>
      </button>
      {open && (
        <div className="menu">
          <div style={{ padding: '6px 10px 10px' }}>
            <b style={{ display: 'block' }}>{session!.name}</b>
            <span className="small muted">{ROLES[session!.role].label} · {session!.email}</span>
          </div>
          <div className="divider" style={{ margin: '4px 0 8px' }} />
          <div className="xs muted strong" style={{ padding: '0 10px 6px', textTransform: 'uppercase', letterSpacing: '.06em' }}>Demo: view as role</div>
          {(Object.keys(ROLES) as RoleId[]).map((r) => (
            <button key={r} className="mi" onClick={() => { actions.switchRole(r); setOpen(false); }} style={{ fontWeight: r === session!.role ? 700 : 500 }}>
              <LuUserCog /> {ROLES[r].label} {r === session!.role && <span className="badge b-teal" style={{ marginLeft: 'auto' }}>Current</span>}
            </button>
          ))}
          <div className="divider" style={{ margin: '8px 0' }} />
          <button className="mi" onClick={() => { setOpen(false); navigate('settings'); }}><LuSettings /> Settings</button>
          <button className="mi" onClick={actions.logout}><LuLogOut /> Sign out</button>
        </div>
      )}
    </div>
  );
}
