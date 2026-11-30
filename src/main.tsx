import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { StoreProvider } from './store';

// Label table cells with their column header so tables can stack into cards on phones.
function labelCells() {
  document.querySelectorAll<HTMLTableCellElement>('table.stack td:not([data-l])').forEach((c) => {
    let i = 0;
    let p = c.previousElementSibling as HTMLTableCellElement | null;
    while (p) { i += p.colSpan || 1; p = p.previousElementSibling as HTMLTableCellElement | null; }
    const head = c.closest('table')?.tHead?.rows[0];
    let col = 0;
    let label = '';
    if (head) for (const h of Array.from(head.cells)) { if (col === i) { label = h.textContent?.trim() ?? ''; break; } col += h.colSpan || 1; }
    c.dataset.l = c.colSpan > 1 ? '' : label;
  });
}
new MutationObserver(labelCells).observe(document.documentElement, { childList: true, subtree: true });

createRoot(document.getElementById('root')!).render(
  <StoreProvider>
    <App />
  </StoreProvider>,
);

// Test hook used by automated UI checks.
import { navigate } from './router';
(window as unknown as { __mbNavigate: typeof navigate }).__mbNavigate = navigate;
