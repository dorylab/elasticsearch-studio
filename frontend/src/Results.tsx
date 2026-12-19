import { useState, useRef } from 'react';
import { Button, EmptyState, Select, useDory, useAppLocale } from '@getdory/app-ui';
import {
    asArray,
    asRow,
    csv,
    display,
    isFacet,
    row,
    bucketFilter,
    type Hit,
    type View,
    type Row,
    type Field,
    type Filter,
    type Result,
    type Bucket,
} from './model';
import { JsonTree, JsonCode, JsonView } from './JsonViewer';
import { Drawer, RequestView, Explain, Value, Highlight, Diff, Problem, useText, useCan } from './Shared';
import { Profile } from './Metadata';

type Props = {
    out: Result;
    body: Row;
    applied: View;
    view: View;
    fields: Field[];
    page: number;
    offset: number;
    elapsed: number;
    previous?: () => void;
    next?: () => void;
    edit: (v: View) => void;
    run: (v: View) => void;
    add: (f: Filter) => void;
    stats: (f: Field) => void;
    openContext: (v: View) => void;
    explain: boolean;
};
function ExportMenu({ out, buckets, keys }: { out: Result; buckets: boolean; keys: string[] }) {
    const api = useDory();
    const download = useCan('downloadFile');
    const t = useText();
    const [error, report] = useState<unknown>();
    async function send(format: string) {
        report(undefined);
        try {
            const list = asArray(asRow(out.aggregations?.groups).buckets);
            const rows = buckets ? (list.length ? list : [out.aggregations ?? {}]) : out.rows;
            const data = buckets ? rows : out.rows.map(row);
            const columns = buckets ? [...new Set(data.flatMap((r) => Object.keys(r)))] : keys;
            const content =
                format === 'csv'
                    ? csv(data, columns)
                    : format === 'jsonl'
                      ? rows.map((r) => JSON.stringify(r)).join('\n')
                      : JSON.stringify(rows);
            await api.driver.invoke('downloadFile', { filename: 'es-' + (buckets ? 'buckets' : 'page') + '.' + format, content });
        } catch (e) {
            if (!(e instanceof Error && e.message === 'CANCELLED')) report(e);
        }
    }
    return (
        <>
            {download && (
                <Select aria-label={t.export} value="" onChange={(e) => void send(e.target.value)}>
                    <option value="" disabled>
                        {buckets ? t.exportAgg : t.export}
                    </option>
                    {['csv', 'json', 'jsonl'].map((k) => (
                        <option key={k} value={k}>
                            {k.toUpperCase()}
                        </option>
                    ))}
                </Select>
            )}
            {error ? <Problem error={error} /> : null}
        </>
    );
}
function Aggregates({ out, applied, add }: { out: Result; applied: View; add: (f: Filter) => void }) {
    const t = useText();
    const entries = Object.entries(out.aggregations ?? {});
    return (
        <div className="scroll">
            {entries.map(([name, item]) => {
                const buckets = asArray(asRow(item).buckets) as Bucket[];
                const metric = (b: Bucket) => b.metric?.value ?? Object.values(b.metric?.values ?? {})[0] ?? b.doc_count;
                const max = Math.max(1, ...buckets.map((b) => Math.abs(metric(b))));
                return (
                    <section key={name} className="agg">
                        <h3>
                            {name} <small>{applied.mode === 'aggregate' ? t[applied.agg.metric] : ''}</small>
                        </h3>
                        {buckets.length > 0 && (
                            <div className="chart">
                                {buckets.slice(0, 200).map((b, i) => (
                                    <button
                                        key={i}
                                        disabled={applied.mode !== 'aggregate'}
                                        title={applied.mode === 'aggregate' ? t.drill : undefined}
                                        onClick={() => add(bucketFilter(applied.agg, b))}
                                    >
                                        <span>{b.key_as_string ?? display(b.key)}</span>
                                        <span>
                                            <i style={{ width: (Math.abs(metric(b)) / max) * 100 + '%' }} />
                                        </span>
                                        <b>
                                            {b.metric?.values ? (
                                                Object.entries(b.metric.values).map(([k, v]) => (
                                                    <span key={k}>
                                                        P{k} <Value value={v} />{' '}
                                                    </span>
                                                ))
                                            ) : (
                                                <Value value={b.metric ? b.metric.value : b.doc_count} />
                                            )}
                                        </b>
                                    </button>
                                ))}
                                {buckets.length > 200 && <small>{t.truncated}</small>}
                            </div>
                        )}
                        <details open={!buckets.length}>
                            <summary>{t.response}</summary>
                            <JsonView data={item} />
                        </details>
                    </section>
                );
            })}
            {!entries.length && <EmptyState />}
        </div>
    );
}
function ColumnMenu({
    field,
    keys,
    move,
    remove,
    stats,
    sort,
}: {
    field: Field | undefined;
    keys: string[];
    move: (n: number) => void;
    remove: () => void;
    stats: () => void;
    sort: (order: 'asc' | 'desc') => void;
}) {
    const t = useText();
    return (
        <div className="row">
            <button onClick={() => move(-1)} aria-label={t.left}>
                ←
            </button>
            <button onClick={() => move(1)} aria-label={t.right}>
                →
            </button>
            <button disabled={keys.length < 2} onClick={remove}>
                {t.hide}
            </button>
            {field?.aggregatable && (
                <>
                    <button onClick={() => sort('asc')}>{t.asc}</button>
                    <button onClick={() => sort('desc')}>{t.desc}</button>
                    <button onClick={stats}>{t.stats}</button>
                </>
            )}
        </div>
    );
}
function Grid({
    rows,
    keys,
    inspect,
    selected,
    check,
    compare,
    column,
    menu,
    fields,
    add,
    filterable,
}: {
    rows: Hit[];
    keys: string[];
    inspect: (v: number) => void;
    selected?: number;
    check: (v: number) => void;
    compare: number[];
    column: (key: string) => void;
    menu: string;
    fields: Field[];
    add: (f: Filter) => void;
    filterable: boolean;
}) {
    const t = useText();
    const [scroll, setScroll] = useState(0);
    const [cell, select] = useState('');
    const ref = useRef<HTMLDivElement>(null);
    const height = 35;
    const start = rows.length <= 60 ? 0 : Math.max(0, Math.floor(scroll / height) - 8);
    const end =
        rows.length <= 60
            ? rows.length
            : Math.min(rows.length, start + Math.max(42, Math.ceil((ref.current?.clientHeight ?? 0) / height) + 18));
    return (
        <div className="dory-table grid" onScroll={(e) => setScroll(e.currentTarget.scrollTop)} ref={ref}>
            <table>
                <thead>
                    <tr>
                        <th>#</th>
                        {keys.map((k) => (
                            <th key={k}>
                                <button aria-pressed={menu === k} onClick={() => column(k)}>
                                    {k} ⌄
                                </button>
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {start > 0 && <tr aria-hidden="true" style={{ height: start * height }} />}
                    {rows.slice(start, end).map((hit, n) => {
                        const item = row(hit);
                        const i = n + start;
                        return (
                            <tr key={i} data-selected={selected === i}>
                                <td>
                                    <input
                                        type="checkbox"
                                        aria-label={t.compare + ' ' + (i + 1)}
                                        checked={compare.includes(i)}
                                        onChange={() => check(i)}
                                    />
                                    <button aria-label={t.inspect + ' ' + (i + 1)} onClick={() => inspect(i)}>
                                        {i + 1} ↗
                                    </button>
                                </td>
                                {keys.map((k) => {
                                    const value = item[k];
                                    const f = fields.find((f) => f.name === k || f.name === k + '.keyword');
                                    const facet = f?.searchable && (isFacet(f) || f.type === 'text' || f.type === 'date');
                                    const active =
                                        filterable && facet && value != null && typeof value !== 'object' && cell === i + ':' + k;
                                    return (
                                        <td
                                            key={k}
                                            title={display(value).slice(0, 512)}
                                            onClick={() => (facet && filterable ? select(i + ':' + k) : inspect(i))}
                                        >
                                            {active && (
                                                <span className="inline-filter">
                                                    {[false, true].map((exclude) => (
                                                        <button
                                                            key={String(exclude)}
                                                            aria-label={exclude ? t.exclude : t.include}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                add({
                                                                    field: f.name,
                                                                    op: f.type === 'text' ? 'match' : 'term',
                                                                    value,
                                                                    exclude,
                                                                });
                                                            }}
                                                        >
                                                            {exclude ? '−' : '+'}
                                                        </button>
                                                    ))}
                                                </span>
                                            )}
                                            {hit.highlight?.[k]?.[0] ? (
                                                <Highlight value={hit.highlight[k][0]} />
                                            ) : (
                                                display(value).slice(0, 256)
                                            )}
                                        </td>
                                    );
                                })}
                            </tr>
                        );
                    })}
                    {end < rows.length && <tr aria-hidden="true" style={{ height: (rows.length - end) * height }} />}
                </tbody>
            </table>
            {!rows.length && <EmptyState />}
        </div>
    );
}
export function Results(p: Props) {
    const { out, applied, body, edit, run, view, fields, add } = p;
    const t = useText(),
        language = useAppLocale();
    const [mode, show] = useState<'table' | 'JSON' | 'tree' | 'aggregate' | 'raw' | 'profile'>(
        out.aggregations && !out.rows.length ? 'aggregate' : 'table',
    );
    const [selected, inspect] = useState<number>();
    const [checked, check] = useState<number[]>([]);
    const [comparing, compare] = useState(false);
    const [column, open] = useState('');
    const [chooser, choose] = useState(false);
    const profile = useCan('profileSearch');
    const detail = selected !== undefined ? out.rows[selected] : undefined;
    const available = [...new Set(out.rows.flatMap((hit) => Object.keys(row(hit))))];
    const keys = view.columns ?? available.slice(0, 100);
    const field = fields.find((f) => f.name === column);
    const update = (columns: string[] | null) => {
        edit({ ...view, columns });
        open('');
    };
    const buckets = !!out.aggregations && (mode === 'aggregate' || !out.rows.length);
    function move(n: number) {
        const columns = keys.filter((k) => k !== column);
        columns.splice(Math.max(0, keys.indexOf(column) + n), 0, column);
        update(columns);
    }
    return (
        <>
            <div className="strip meta">
                <div className="row">
                    {(['table', 'tree', 'JSON', 'aggregate', 'raw', 'profile'] as const)
                        .filter((k) =>
                            k === 'aggregate'
                                ? out.aggregations && view.mode !== 'documents'
                                : k === 'profile'
                                  ? profile
                                  : k === 'table' || k === 'tree' || k === 'JSON'
                                    ? out.rows.length || !out.aggregations
                                    : true,
                        )
                        .map((k) => (
                            <button
                                key={k}
                                aria-pressed={mode === k}
                                onClick={() => {
                                    show(k);
                                    inspect(undefined);
                                    compare(false);
                                    open('');
                                }}
                            >
                                {k === 'JSON' ? k : t[k]}
                            </button>
                        ))}
                    {mode === 'table' && (
                        <button aria-pressed={chooser} onClick={() => choose(!chooser)}>
                            {t.columns}
                        </button>
                    )}
                    {mode === 'table' && checked.length === 2 && (
                        <Button
                            variant="outline"
                            onClick={() => {
                                compare(true);
                                inspect(undefined);
                            }}
                        >
                            {t.compare}
                        </Button>
                    )}
                </div>
                <span className="flex" />
                <ExportMenu out={out} buckets={buckets} keys={keys} />
            </div>
            {mode === 'table' && chooser && (
                <div className="picker">
                    <button onClick={() => update(null)}>{t.reset}</button>
                    {available.map((k) => (
                        <label key={k}>
                            <input
                                type="checkbox"
                                checked={keys.includes(k)}
                                disabled={keys.length === 1 && keys.includes(k)}
                                onChange={() => update(keys.includes(k) ? keys.filter((v) => v !== k) : [...keys, k])}
                            />
                            {k}
                        </label>
                    ))}
                </div>
            )}
            {column && (
                <div className="filters">
                    <strong>{column}</strong>
                    <ColumnMenu
                        field={view.mode === 'documents' ? field : undefined}
                        keys={keys}
                        move={move}
                        remove={() => update(keys.filter((k) => k !== column))}
                        stats={() => {
                            open('');
                            if (field) p.stats(field);
                        }}
                        sort={(order) => run({ ...view, sort: { field: column, order } })}
                    />
                </div>
            )}
            {(out.timedOut || !!out.shards?.failed) && (
                <div role="alert">
                    {t.partial} {display(out.shards)}
                </div>
            )}
            <div className="results">
                {mode === 'raw' ? (
                    <RequestView body={body} out={out} />
                ) : mode === 'profile' ? (
                    <Profile index={view.index} body={body} close={() => show(out.rows.length ? 'table' : 'aggregate')} />
                ) : mode === 'aggregate' ? (
                    <Aggregates out={out} applied={applied} add={add} />
                ) : mode === 'tree' ? (
                    <div className="scroll">
                        <JsonTree data={out.rows} />
                    </div>
                ) : mode === 'JSON' ? (
                    <JsonCode data={out.rows} />
                ) : (
                    <Grid
                        rows={out.rows}
                        keys={keys}
                        selected={selected}
                        inspect={(i) => {
                            inspect(i);
                            compare(false);
                        }}
                        compare={checked}
                        check={(i) => {
                            check(checked.includes(i) ? checked.filter((n) => n !== i) : [...checked.slice(-1), i]);
                            compare(false);
                        }}
                        column={(k) => open(k === column ? '' : k)}
                        menu={column}
                        fields={fields}
                        add={add}
                        filterable={view.mode === 'documents'}
                    />
                )}
                {detail && selected !== undefined && (
                    <Drawer key={detail._id} title={t.inspect + ' · ' + detail._id} close={() => inspect(undefined)}>
                        <div className="row">
                            <button disabled={selected === 0} aria-label={t.previous} onClick={() => inspect(selected - 1)}>
                                ←
                            </button>
                            <button disabled={selected === out.rows.length - 1} aria-label={t.next} onClick={() => inspect(selected + 1)}>
                                →
                            </button>
                            {p.explain && <Explain index={view.index} id={detail._id} body={body} />}
                        </div>
                        {view.mode === 'documents' && (
                            <div className="filters">
                                {row(detail).trace_id != null && (
                                    <button
                                        onClick={() =>
                                            p.openContext({
                                                ...applied,
                                                term: '',
                                                time: { ...applied.time, range: 'all' },
                                                filters: [{ field: 'trace_id', op: 'term', value: row(detail).trace_id }],
                                            })
                                        }
                                    >
                                        {t.trace}
                                    </button>
                                )}
                                {view.time.field && Number.isFinite(Date.parse(String(row(detail)[view.time.field]))) && (
                                    <button
                                        onClick={() => {
                                            const n = Date.parse(String(row(detail)[view.time.field]));
                                            p.openContext({
                                                ...applied,
                                                term: '',
                                                time: { ...applied.time, from: n - 60000, to: n + 60000, range: 'custom' },
                                                filters: [],
                                            });
                                        }}
                                    >
                                        {t.context}
                                    </button>
                                )}
                            </div>
                        )}
                        <JsonView data={detail} />
                    </Drawer>
                )}
                {comparing && checked.length === 2 && (
                    <Drawer title={t.compare} close={() => compare(false)}>
                        <Diff
                            left={row(out.rows[checked[0]])}
                            right={row(out.rows[checked[1]])}
                            labels={[out.rows[checked[0]]._id, out.rows[checked[1]]._id]}
                        />
                    </Drawer>
                )}
            </div>
            <div className="strip status">
                <small>
                    {out.total && (
                        <>
                            <b>
                                {out.total.value.toLocaleString(language)}
                                {out.total.relation === 'gte' ? '+' : ''}
                            </b>{' '}
                            {out.total.value === 1 && out.total.relation !== 'gte' ? t.hit : t.hits} ·{' '}
                        </>
                    )}
                    {out.rows.length > 0 && (
                        <>
                            {out.rows.length === 1 ? (
                                <>
                                    {p.offset + 1} {t.singleRow}
                                </>
                            ) : (
                                <>
                                    {p.offset + 1}–{p.offset + out.rows.length} {t.rows}
                                </>
                            )}{' '}
                            ·{' '}
                        </>
                    )}
                    {t.server} {out.took} ms · {t.elapsed} {p.elapsed} ms
                </small>
                {out.rows.length > 0 && (
                    <div className="row">
                        {view.mode === 'documents' && (
                            <Select aria-label={t.size} value={view.size} onChange={(e) => run({ ...view, size: Number(e.target.value) })}>
                                {[25, 50, 100, 200].map((n) => (
                                    <option key={n}>{n}</option>
                                ))}
                            </Select>
                        )}
                        <button aria-label={t.previous} disabled={!p.previous} onClick={p.previous}>
                            ← {t.previous}
                        </button>
                        <small>
                            {t.page} {p.page}
                        </small>
                        <button aria-label={t.next} disabled={!p.next} onClick={p.next}>
                            {t.next} →
                        </button>
                    </div>
                )}
            </div>
        </>
    );
}
