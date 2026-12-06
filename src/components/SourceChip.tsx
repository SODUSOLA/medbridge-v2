import { LuActivity, LuPackage, LuShoppingCart, LuRadar, LuNetwork, LuBrainCircuit, LuCloudRain, LuGlobe } from 'react-icons/lu';
import type { ReactElement } from 'react';
import { SOURCE_META, type SourceId } from '../lib/sources';

const ICON: Record<SourceId, ReactElement> = {
  consumption: <LuActivity />, inventory: <LuPackage />, procurement: <LuShoppingCart />, signal: <LuRadar />,
  network: <LuNetwork />, forecast: <LuBrainCircuit />, weather: <LuCloudRain />, who: <LuGlobe />,
};

export function SourceIcon({ id }: { id: SourceId }) {
  return ICON[id];
}

export function SourceChip({ id, compact = false, full = false }: { id: SourceId; compact?: boolean; full?: boolean }) {
  const m = SOURCE_META[id];
  return (
    <span className={`src-chip src-${m.tone} ${compact ? 'compact' : ''}`} title={`${m.label}: ${m.detail}`} aria-label={`Source: ${m.label}`}>
      {ICON[id]}
      {!compact && <span>{full ? m.label : m.short}</span>}
    </span>
  );
}

export function SourceChips({ ids, compact, full, lead }: { ids: SourceId[]; compact?: boolean; full?: boolean; lead?: string }) {
  if (!ids.length) return null;
  return (
    <span className="src-row">
      {lead && <span className="src-lead">{lead}</span>}
      {ids.map((id) => <SourceChip key={id} id={id} compact={compact} full={full} />)}
    </span>
  );
}
