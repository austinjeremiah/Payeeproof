import type { CSSProperties, ReactNode } from 'react';
import { T } from '@/lib/theme';

export interface Column<R> {
  key: string; head?: ReactNode; /** percent */ width: number; align?: 'left' | 'right' | 'center';
  cell: (row: R) => ReactNode; cellStyle?: (row: R) => CSSProperties | undefined;
}
/** The first column is the row header. While `loading`, shows skeleton rows with the real column widths. */
export function Table<R>({ columns, rows, rowKey, minWidth = 760, onRowClick, loading, skeletonRows = 5, empty }: {
  columns: Column<R>[]; rows: R[]; rowKey: (row: R) => string; minWidth?: number; onRowClick?: (row: R) => void; loading?: boolean; skeletonRows?: number; empty?: ReactNode;
}) {
  if (!loading && rows.length === 0 && empty) return <>{empty}</>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="pt" style={{ width: '100%', minWidth }}>
        <thead><tr>{columns.map((c) => <th key={c.key} scope="col" style={{ width: `${c.width}%`, textAlign: c.align ?? 'left' }}>{c.head ?? <br />}</th>)}</tr></thead>
        <tbody>
          {loading
            ? Array.from({ length: skeletonRows }, (_, i) => <tr key={i}>{columns.map((c) => <td key={c.key} style={{ textAlign: c.align ?? 'left' }}><Skeleton width="70%" /></td>)}</tr>)
            : rows.map((r) => (
              <tr key={rowKey(r)} style={onRowClick ? { cursor: 'pointer' } : undefined}
                onClick={onRowClick && ((e) => { if (!(e.target as HTMLElement).closest('a,button,input,label')) onRowClick(r); })}>
                {columns.map((c, i) => {
                  const style = { textAlign: c.align ?? 'left', ...c.cellStyle?.(r) } as const;
                  return i === 0 ? <th key={c.key} scope="row" style={style}>{c.cell(r)}</th> : <td key={c.key} style={style}>{c.cell(r)}</td>;
                })}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}
export const Skeleton = ({ width = '100%', height = 14 }: { width?: number | string; height?: number }) =>
  <span className="skel" style={{ display: 'inline-block', width, maxWidth: '100%', height, borderRadius: 4, background: T.raise, verticalAlign: 'middle' }} />;
