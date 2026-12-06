/** Where a piece of intelligence comes from. Shown as chips next to alerts, needs and evidence. */
export type SourceId = 'consumption' | 'inventory' | 'procurement' | 'signal' | 'network' | 'forecast' | 'weather' | 'who';

export const SOURCE_META: Record<SourceId, { label: string; short: string; tone: 'teal' | 'navy' | 'amber' | 'violet' | 'blue' | 'grey' | 'sky'; detail: string }> = {
  consumption: { label: 'Hospital consumption', short: 'Consumption', tone: 'teal', detail: 'Weekly issue records from this facility (synthetic in the demo).' },
  inventory: { label: 'Inventory records', short: 'Inventory', tone: 'navy', detail: 'Current stock, batches and expiry dates in this facility’s inventory.' },
  procurement: { label: 'Procurement & supplier data', short: 'Procurement', tone: 'amber', detail: 'Purchase orders, supplier lead times, prices and availability.' },
  signal: { label: 'External signal · NCDC', short: 'NCDC signal', tone: 'violet', detail: 'Public-health surveillance figures (demo values until real data is imported).' },
  network: { label: 'Resource network', short: 'Network', tone: 'blue', detail: 'Surplus listed by verified participating facilities.' },
  forecast: { label: 'MedBridge forecast', short: 'Forecast', tone: 'grey', detail: 'Model output computed from the facility’s own consumption history.' },
  weather: { label: 'Weather · NASA POWER', short: 'Weather', tone: 'sky', detail: 'Daily rainfall and temperature for Lagos from NASA POWER (Open-Meteo for the latest days and outlook), fetched through the MedBridge API.' },
  who: { label: 'WHO Global Health Observatory', short: 'WHO GHO', tone: 'blue', detail: 'National health indicators for Nigeria, fetched live through the MedBridge API.' },
};

export interface Evidence { text: string; source: SourceId }
