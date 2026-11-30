import { useState, type ReactElement } from 'react';
import { LuShieldCheck, LuUserCog, LuPill, LuShoppingCart, LuPackage, LuNetwork, LuArrowRight, LuLock, LuInfo } from 'react-icons/lu';
import { useStore, ROLES } from '../store';
import { DEMO_USERS } from '../data/seed';
import type { RoleId } from '../types';
import { Wordmark } from '../components/Brand';
import { navigate } from '../router';

const ROLE_ICONS: Record<RoleId, ReactElement> = {
  admin: <LuUserCog size={17} />, pharmacist: <LuPill size={17} />, procurement: <LuShoppingCart size={17} />, inventory: <LuPackage size={17} />, network: <LuNetwork size={17} />,
};

export function Login() {
  const { db, actions } = useStore();
  const [fid, setFid] = useState('eko');
  const [role, setRole] = useState<RoleId>('admin');
  const [loading, setLoading] = useState(false);
  const fac = db.facilities.find((f) => f.id === fid)!;
  const user = DEMO_USERS.find((u) => u.role === role)!;
  const domain = fac.email.split('@')[1];
  const name = fid === 'eko' ? user.name : fid === 'lekki' ? { admin: 'Dr. Tobi Lawal', pharmacist: 'Pharm. Bola Ajayi', procurement: 'Chidi Nwosu', inventory: 'Sade Akinola', network: 'Yusuf Bello' }[role] : { admin: 'Dr. Kemi Adeyemi', pharmacist: 'Pharm. Uche Obi', procurement: 'Funmi Alade', inventory: 'Emeka Okeke', network: 'Halima Sani' }[role];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setTimeout(() => {
      actions.login({ name, role, facilityId: fid, email: `${user.email.split('@')[0]}@${domain}` });
      navigate('overview');
    }, 550);
  };

  return (
    <div className="login">
      <div className="login-art">
        <Wordmark dark />
        <svg viewBox="0 0 420 260" style={{ position: 'absolute', right: -30, top: 110, width: '62%', opacity: 0.9 }} aria-hidden>
          <defs>
            <linearGradient id="la" x1="0" x2="1"><stop offset="0" stopColor="#5EEAD4" stopOpacity=".0" /><stop offset="1" stopColor="#5EEAD4" stopOpacity=".55" /></linearGradient>
          </defs>
          <path d="M0 200 C80 190 120 120 200 130 S330 60 420 40" fill="none" stroke="url(#la)" strokeWidth="3" />
          <path d="M0 230 C90 225 140 175 220 170 S340 120 420 100" fill="none" stroke="#5EEAD4" strokeOpacity=".22" strokeWidth="2" strokeDasharray="6 7" />
          {[[60, 196], [200, 130], [300, 92], [380, 52]].map(([x, y], i) => (
            <g key={i}><circle cx={x} cy={y} r="14" fill="#5EEAD4" opacity=".12" /><circle cx={x} cy={y} r="6" fill="#5EEAD4" /></g>
          ))}
          <path d="M60 196 L200 130 L300 92 L380 52" fill="none" stroke="#fff" strokeOpacity=".15" />
        </svg>
        <h1>Anticipate what you’ll need. <span>Find it before you run out.</span></h1>
        <p>MedBridge combines facility consumption, public-health signals and a trusted hospital network so pharmacists and procurement teams can act early, buy smarter and share eligible resources safely.</p>
        <div className="row wrap" style={{ marginTop: 24, gap: 8 }}>
          {['Explainable forecasts', 'FEFO inventory', 'Verified transfer workflow', 'SDG 12 reporting'].map((t) => (
            <span key={t} className="badge" style={{ background: 'rgba(255,255,255,.1)', color: '#E2E8F0', padding: '6px 12px' }}>{t}</span>
          ))}
        </div>
      </div>

      <div className="login-form">
        <form className="box" onSubmit={submit}>
          <span className="badge b-violet" style={{ marginBottom: 14 }}><LuInfo size={12} /> Demonstration access</span>
          <h2 style={{ fontSize: 28, fontWeight: 800 }}>Sign in to MedBridge</h2>
          <p className="muted" style={{ marginTop: 6 }}>Choose a demo facility and role. Each facility’s inventory and procurement records are kept separate, and each role sees only what it is permitted to.</p>

          <div className="field" style={{ marginTop: 22 }}>
            <label htmlFor="fac">Facility</label>
            <select id="fac" className="select" value={fid} onChange={(e) => setFid(e.target.value)}>
              {db.facilities.filter((f) => f.hasInventory).map((f) => <option key={f.id} value={f.id}>{f.name} · {f.lga}</option>)}
            </select>
            <span className="hint">Scenario: {fac.scenario}</span>
          </div>

          <div className="field" style={{ marginTop: 16 }}>
            <label>Role</label>
            <div className="role-grid">
              {(Object.keys(ROLES) as RoleId[]).map((r) => (
                <button type="button" key={r} className={`role-card ${role === r ? 'on' : ''}`} onClick={() => setRole(r)} aria-pressed={role === r}>
                  <span className="ri">{ROLE_ICONS[r]}</span>
                  <span><b>{ROLES[r].label}</b><span>{ROLES[r].blurb}</span></span>
                </button>
              ))}
            </div>
          </div>

          <div className="notice grey" style={{ marginTop: 16 }}>
            <LuLock size={16} />
            <div>Signing in as <b>{name}</b> ({`${user.email.split('@')[0]}@${domain}`}). Demo access uses no password; production would use Supabase Auth with role-based policies.</div>
          </div>

          <button className="btn primary" type="submit" style={{ width: '100%', height: 48, marginTop: 18, fontSize: 14 }} disabled={loading}>
            {loading ? 'Signing in…' : <>Enter MedBridge <LuArrowRight /></>}
          </button>
          <div className="row small muted" style={{ marginTop: 16, gap: 8 }}>
            <LuShieldCheck size={16} /> All hospital, supplier and network data in this demo is synthetic. No patient data is used.
          </div>
        </form>
      </div>
    </div>
  );
}
