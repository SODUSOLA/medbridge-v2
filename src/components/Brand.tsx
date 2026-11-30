export function Brand({ size = 32, dark = false }: { size?: number; dark?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <path d="M12 44 Q32 14 52 44" fill="none" stroke="#5EEAD4" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M8 44 H56" stroke={dark ? '#0B1B3A' : '#F8FAFC'} strokeWidth="5.5" strokeLinecap="round" />
      <path d="M22 44 V33 M32 44 V27 M42 44 V33" stroke="#5EEAD4" strokeWidth="3.5" strokeLinecap="round" />
      <rect x="29" y="6" width="6" height="15" rx="2" fill={dark ? '#0B1B3A' : '#F8FAFC'} />
      <rect x="24.5" y="10.5" width="15" height="6" rx="2" fill={dark ? '#0B1B3A' : '#F8FAFC'} />
    </svg>
  );
}

export function Wordmark({ dark = false }: { dark?: boolean }) {
  return (
    <div className="row" style={{ gap: 10 }}>
      <div style={{ width: 44, height: 44, borderRadius: 15, background: dark ? '#fff' : '#0B1B3A', display: 'grid', placeItems: 'center' }}>
        <Brand size={30} dark={dark} />
      </div>
      <div>
        <div style={{ fontWeight: 800, fontSize: 19, letterSpacing: '-0.02em', color: dark ? '#fff' : '#0B1B3A', lineHeight: 1.1 }}>MedBridge</div>
        <div style={{ fontSize: 11.5, color: dark ? '#9FB0CC' : '#64748B', fontWeight: 600 }}>Anticipate. Optimize. Connect.</div>
      </div>
    </div>
  );
}
