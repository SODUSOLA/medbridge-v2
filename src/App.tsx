import { useStore } from './store';
import { useRoute } from './router';
import { Layout } from './components/Layout';
import { Toasts } from './components/ui';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { Demand } from './pages/Demand';
import { Inventory } from './pages/Inventory';
import { Procurement } from './pages/Procurement';
import { Network } from './pages/Network';
import { Signals } from './pages/Signals';
import { Impact } from './pages/Impact';
import { Settings } from './pages/Settings';
import { LuFlaskConical, LuX } from 'react-icons/lu';
import { useState } from 'react';

export function App() {
  const { session } = useStore();
  const route = useRoute();
  if (!session) return (<><Login /><Toasts /></>);
  const P = { overview: Overview, demand: Demand, inventory: Inventory, procurement: Procurement, network: Network, signals: Signals, impact: Impact, settings: Settings }[route.page];
  return (
    <>
      <Layout page={route.page}>
        <DemoBanner />
        <P params={route.params} />
      </Layout>
      <Toasts />
    </>
  );
}

function DemoBanner() {
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem('mb:banner') === '0'; } catch { return false; } });
  if (hidden) return null;
  return (
    <div className="demo-banner" role="note">
      <LuFlaskConical size={16} />
      <span style={{ flex: 1 }}><span className="hide-sm">Demonstration environment: hospital, supplier and network records are synthetic, and public-health figures are illustrative values, not official statistics. No patient data is used.</span><span className="mobile-inline">Demo environment · synthetic data, illustrative figures, no patient data.</span></span>
      <button className="btn ghost xs" onClick={() => { try { sessionStorage.setItem('mb:banner', '0'); } catch { /* ignore */ } setHidden(true); }} aria-label="Dismiss"><LuX /></button>
    </div>
  );
}
