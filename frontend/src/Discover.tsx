import { useState, useRef } from 'react';
import { Button, Input, Select, useAppLocale } from '@getdory/app-ui';
import {
    asRow,
    asArray,
    condition,
    display,
    intervalMs,
    isFacet,
    isTime,
    isNumber,
    allTime,
    type View,
    type WindowRange,
    type Filter,
    type Row,
    type Field,
    type Bucket,
    type Aggregation,
    type Result,
} from './model';
import { useCall, Data, useText, Value, Drawer } from './Shared';

type Controls = { view: View; fields: Field[]; edit: (v: View) => void; run: (v: View) => void };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
function inputTime(n: number | undefined, tz: string) {
    if (n === undefined || !Number.isFinite(n)) return '';
    const date = new Date(n);
    return new Date(n - (tz === 'UTC' ? 0 : date.getTimezoneOffset() * 60000)).toISOString().slice(0, 19);
}
function DateControls({ view, edit, run, fields }: Controls) {
    const t = useText();
    const dates = fields.filter(isTime);
    if (!dates.length) return null;
    const time = view.time;
    function update(patch: Partial<WindowRange>) {
        const next = { ...view, time: { ...time, ...patch } };
        if (next.time.range === 'custom' && (!next.time.from || !next.time.to || next.time.to <= next.time.from)) edit(next);
        else run(next);
    }
    return (
        <>
            <Select
                title={t.timeField}
                aria-label={t.timeField}
                value={time.field}
                onChange={(e) =>
                    update(e.target.value ? { field: e.target.value, range: time.range === 'all' ? '1h' : time.range } : allTime)
                }
            >
                <option value="">{t.noTime}</option>
                {dates.map((f) => (
                    <option key={f.name}>{f.name}</option>
                ))}
            </Select>
            {time.field && (
                <>
                    <Select
                        aria-label={t.timeRange}
                        value={time.range}
                        onChange={(e) => update({ range: e.target.value as WindowRange['range'], from: undefined, to: undefined })}
                    >
                        {(['all', '15m', '1h', '24h', '7d', 'custom'] as const).map((k) => (
                            <option key={k} value={k}>
                                {t[k]}
                            </option>
                        ))}
                    </Select>
                    {time.range === 'custom' &&
                        (['from', 'to'] as const).map((k) => (
                            <Input
                                key={k}
                                aria-label={t[k]}
                                type="datetime-local"
                                step={1}
                                value={inputTime(time[k], time.zone)}
                                onChange={(e) =>
                                    edit({
                                        ...view,
                                        time: {
                                            ...time,
                                            [k]: e.target.value ? Date.parse(e.target.value + (time.zone === 'UTC' ? 'Z' : '')) : undefined,
                                        },
                                    })
                                }
                            />
                        ))}
                    <Select title={t.zone} aria-label={t.zone} value={time.zone} onChange={(e) => update({ zone: e.target.value })}>
                        {[...new Set(['UTC', zone, time.zone])].map((v) => (
                            <option key={v}>{v}</option>
                        ))}
                    </Select>
                </>
            )}
        </>
    );
}
function Builder({ view, fields, run }: Controls) {
    const t = useText();
    const available = fields.filter((f) => f.searchable);
    const [field, setField] = useState(available[0]?.name ?? '');
    const [op, setOp] = useState<Filter['op']>('term');
    const [input, setInput] = useState('');
    const [max, setMax] = useState('');
    const [exclude, setExclude] = useState(false);
    const [open, show] = useState(false);
    if (!available.length) return null;
    const selected = available.find((f) => f.name === field) ?? available[0];
    const typed = (s: string) => (isNumber(selected) ? Number(s) : selected.type === 'boolean' ? s === 'true' : s);
    const valid =
        op === 'exists' ||
        ((op === 'range' ? !!(input || max) : !!input) && (!isNumber(selected) || [input, max].every((v) => Number.isFinite(Number(v)))));
    return (
        <>
            <Button variant="outline" aria-expanded={open} onClick={() => show(!open)}>
                + {t.filter}
            </Button>
            {open && (
                <div className="filter-build">
                    <Select aria-label={t.field} value={selected.name} onChange={(e) => setField(e.target.value)}>
                        {available.map((f) => (
                            <option key={f.name}>{f.name}</option>
                        ))}
                    </Select>
                    <Select aria-label={t.operator} value={op} onChange={(e) => setOp(e.target.value as Filter['op'])}>
                        {(['term', 'match', 'range', 'exists'] as const).map((k) => (
                            <option key={k} value={k}>
                                {t[k]}
                            </option>
                        ))}
                    </Select>
                    {op !== 'exists' && (
                        <Input
                            aria-label={op === 'range' ? t.from : t.value}
                            placeholder={op === 'range' ? '≥' : t.value}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                        />
                    )}
                    {op === 'range' && <Input aria-label={t.to} placeholder="<" value={max} onChange={(e) => setMax(e.target.value)} />}
                    <label>
                        <input type="checkbox" checked={exclude} onChange={(e) => setExclude(e.target.checked)} />
                        {t.exclude}
                    </label>
                    <Button
                        disabled={!valid}
                        onClick={() => {
                            const value =
                                op === 'range'
                                    ? { ...(input ? { gte: typed(input) } : {}), ...(max ? { lt: typed(max) } : {}) }
                                    : typed(input);
                            run({ ...view, filters: [...view.filters, { field: selected.name, op, value, exclude }] });
                            show(false);
                            setInput('');
                            setMax('');
                        }}
                    >
                        {t.apply}
                    </Button>
                </div>
            )}
        </>
    );
}
export function Discovery(
    props: Controls & { refresh: number; setRefresh: (n: number) => void; fetching: boolean; invalid: boolean; toDsl: () => void },
) {
    const t = useText();
    const { view, edit, run, refresh, setRefresh, fetching, toDsl } = props;
    const filtered = view.filters;
    return (
        <>
            <div className="searchbar">
                <Input
                    type="search"
                    className="grow"
                    aria-label={t.find}
                    placeholder={t.find}
                    value={view.term}
                    onChange={(e) => edit({ ...view, term: e.target.value })}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing && !props.invalid && !fetching) run(view);
                    }}
                />
                <DateControls {...props} />
                <Button disabled={fetching || props.invalid} onClick={() => run(view)}>
                    {t.run}
                </Button>
            </div>
            <div className="filters">
                <Builder {...props} />
                {filtered.map((f, i) => (
                    <span key={i} className="chip" data-disabled={f.disabled}>
                        <button
                            title={t.toggle}
                            onClick={() =>
                                run({ ...view, filters: filtered.map((v, n) => (i === n ? { ...v, disabled: !v.disabled } : v)) })
                            }
                        >
                            {f.exclude ? '− ' : ''}
                            {f.field} {f.op === 'exists' ? t.exists : f.op === 'range' ? display(f.value) : '= ' + display(f.value)}
                        </button>
                        <button
                            aria-label={t.invert + ' ' + f.field}
                            title={t.invert}
                            onClick={() => run({ ...view, filters: filtered.map((v, n) => (i === n ? { ...v, exclude: !v.exclude } : v)) })}
                        >
                            ±
                        </button>
                        <button
                            aria-label={t.remove + ' ' + f.field}
                            onClick={() => run({ ...view, filters: filtered.filter((_, n) => i !== n) })}
                        >
                            ×
                        </button>
                    </span>
                ))}
                {filtered.length > 0 && <button onClick={() => run({ ...view, filters: [] })}>{t.clear}</button>}
                <span className="flex" />
                {view.mode === 'documents' && (
                    <Select aria-label={t.auto} title={t.auto} value={refresh} onChange={(e) => setRefresh(Number(e.target.value))}>
                        <option value="0">{t.manual}</option>
                        {[15, 30, 60, 300].map((s) => (
                            <option value={s} key={s}>
                                {t.auto} · {s}s
                            </option>
                        ))}
                    </Select>
                )}
                <button disabled={props.invalid} onClick={toDsl}>
                    {t.toDsl} ↗
                </button>
            </div>
        </>
    );
}
const colors = Array.from(
    { length: 5 },
    (_, i) =>
        'var(--chart-' + (i + 1) + ', color-mix(in srgb, var(--ink) ' + [98, 72, 50, 32, 16][i] + '%, var(--foreground, CanvasText)))',
);
export function Timeline({
    body,
    out,
    view,
    fields,
    run,
}: {
    body: Row;
    out: Result;
    view: View;
    fields: Field[];
    run: (v: View) => void;
}) {
    const t = useText(),
        lang = useAppLocale();
    const [start, begin] = useState<number>();
    const [end, move] = useState<number>();
    const [hover, over] = useState<number>();
    const ref = useRef<HTMLDivElement>(null);
    const [collapsed, setCollapsed] = useState(false);
    const timeline = asRow(out.aggregations?.timeline);
    const buckets = asArray(timeline.buckets) as Bucket[];
    if (!buckets.length) return null;
    const spec = asRow(asRow(asRow(body.aggs).timeline).date_histogram);
    const ms = intervalMs(String(spec.fixed_interval));
    const max = Math.max(...buckets.map((b) => b.doc_count), 1);
    const shares = new Map<string, number>();
    for (const b of buckets)
        for (const g of b.groups?.buckets ?? []) shares.set(String(g.key), (shares.get(String(g.key)) ?? 0) + g.doc_count);
    const legend = [...shares]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k]) => k);
    const when = (b: Bucket) =>
        new Date(Number(b.key)).toLocaleString(lang, {
            timeZone: view.time.zone,
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: ms < 60000 ? '2-digit' : undefined,
        });
    function point(x: number) {
        const box = ref.current!.getBoundingClientRect();
        return Math.max(0, Math.min(buckets.length - 1, Math.floor(((x - box.left) / box.width) * buckets.length)));
    }
    function zoom(a: number, b: number) {
        const from = Number(buckets[Math.min(a, b)].key),
            to = Number(buckets[Math.max(a, b)].key) + ms;
        run({ ...view, time: { ...view.time, from, to, range: 'custom' } });
    }
    return (
        <section className="timeline">
            <div className="row">
                <button onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
                    {collapsed ? '▸' : '▾'} {view.time.field} <small>· {String(spec.fixed_interval)}</small>
                </button>
                <small>{hover !== undefined && buckets[hover] ? when(buckets[hover]) + ' · ' + buckets[hover].doc_count : t.zoom}</small>
                <span className="flex" />
                <Select
                    aria-label={t.split}
                    value={view.time.split}
                    onChange={(e) => run({ ...view, time: { ...view.time, split: e.target.value } })}
                >
                    <option value="">{t.split}</option>
                    {fields.filter(isFacet).map((f) => (
                        <option key={f.name}>{f.name}</option>
                    ))}
                </Select>
            </div>
            {!collapsed && (
                <>
                    <div
                        ref={ref}
                        className="bars"
                        onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            ref.current?.setPointerCapture(e.pointerId);
                            begin(point(e.clientX));
                            move(point(e.clientX));
                        }}
                        onPointerMove={(e) => {
                            over(point(e.clientX));
                            if (start !== undefined) move(point(e.clientX));
                        }}
                        onPointerLeave={() => over(undefined)}
                        onPointerCancel={() => begin(undefined)}
                        onPointerUp={(e) => {
                            if (start !== undefined) zoom(start, point(e.clientX));
                            begin(undefined);
                        }}
                    >
                        {buckets.map((b, i) => {
                            const groups = legend.map((k) => b.groups?.buckets.find((x) => String(x.key) === k)?.doc_count ?? 0);
                            const rest = b.doc_count - groups.reduce((a, b) => a + b, 0);
                            return (
                                <button
                                    key={b.key}
                                    title={when(b) + ' · ' + b.doc_count}
                                    aria-label={when(b) + ' · ' + b.doc_count}
                                    onClick={(e) => {
                                        if (!e.detail) zoom(i, i);
                                    }}
                                    data-range={
                                        start !== undefined && end !== undefined && i >= Math.min(start, end) && i <= Math.max(start, end)
                                    }
                                >
                                    {groups.map((n, j) => (
                                        <i key={j} style={{ height: (n / max) * 100 + '%', background: colors[j] }} />
                                    ))}
                                    {!!rest && (
                                        <i
                                            style={{
                                                height: (rest / max) * 100 + '%',
                                                background: legend.length ? 'var(--quiet)' : 'var(--ink)',
                                            }}
                                        />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                    <div className="row ticks">
                        <small>{when(buckets[0])}</small>
                        <span className="flex" />
                        {legend.map((v, i) => (
                            <small key={v}>
                                <i style={{ background: colors[i] }} />
                                {v}
                            </small>
                        ))}
                        <span className="flex" />
                        <small>{when(buckets.at(-1)!)}</small>
                    </div>
                </>
            )}
        </section>
    );
}
export function Stats({ view, field, add, close }: { view: View; field: Field; add: (f: Filter) => void; close: () => void }) {
    const t = useText();
    const [now] = useState(() => Date.now());
    const body = {
        query: condition(view.term, view.filters, view.time, now),
        size: 0,
        track_total_hits: true,
        aggs: {
            missing: { missing: { field: field.name } },
            ...(isFacet(field) ? { top: { terms: { field: field.name, size: 10 } } } : {}),
        },
    };
    const stats = useCall<Result>('search', { index: view.index, body }, field.aggregatable);
    return (
        <Drawer title={field.name} close={close}>
            <p>
                {field.type} · {field.searchable ? t.searchable : t.noSearch} · {field.aggregatable ? t.aggregatable : t.noAgg}
            </p>
            {field.aggregatable && (
                <Data source={stats}>
                    {(out) => (
                        <>
                            <small>{t.subset}</small>
                            <button className="keyval" onClick={() => add({ field: field.name, op: 'exists', value: null, exclude: true })}>
                                {t.missing}
                                <b>
                                    <Value value={asRow(out.aggregations?.missing).doc_count} />
                                </b>
                            </button>
                            {isFacet(field) && <h3>{t.top}</h3>}
                            {(asArray(asRow(out.aggregations?.top).buckets) as Bucket[]).map((b) => (
                                <div className="row" key={b.key}>
                                    <button className="keyval grow" onClick={() => add({ field: field.name, op: 'term', value: b.key })}>
                                        {display(b.key)}
                                        <b>
                                            <Value value={b.doc_count} />
                                        </b>
                                    </button>
                                    <button
                                        title={t.exclude}
                                        aria-label={t.exclude + ' ' + display(b.key)}
                                        onClick={() => add({ field: field.name, op: 'term', value: b.key, exclude: true })}
                                    >
                                        −
                                    </button>
                                </div>
                            ))}
                            {out.timedOut || out.shards?.failed ? <p role="alert">{t.partial}</p> : null}
                        </>
                    )}
                </Data>
            )}
        </Drawer>
    );
}
export function Aggregator({ view, fields, edit }: Pick<Controls, 'view' | 'fields' | 'edit'>) {
    const t = useText();
    const agg = view.agg;
    const change = (patch: Partial<Aggregation>) => edit({ ...view, agg: { ...agg, ...patch } });
    const groups = (group: Aggregation['group']) =>
        fields.filter(group === 'date_histogram' ? isTime : group === 'terms' ? isFacet : isNumber);
    const measures = (metric: Aggregation['metric']) => fields.filter(metric === 'cardinality' ? isFacet : isNumber);
    return (
        <div className="filters agg-controls">
            <label>
                {t.group}
                <Select
                    value={agg.group}
                    onChange={(e) => {
                        const group = e.target.value as Aggregation['group'];
                        change({ group, field: groups(group)[0]?.name ?? '' });
                    }}
                >
                    {(['none', 'terms', 'date_histogram', 'histogram', 'range'] as const).map((k) => (
                        <option key={k} value={k} disabled={k !== 'none' && !groups(k).length}>
                            {t[k]}
                        </option>
                    ))}
                </Select>
            </label>
            {agg.group !== 'none' && (
                <Select aria-label={t.field} value={agg.field} onChange={(e) => change({ field: e.target.value })}>
                    {groups(agg.group).map((f) => (
                        <option key={f.name}>{f.name}</option>
                    ))}
                </Select>
            )}
            {agg.group === 'terms' && (
                <Input
                    type="number"
                    aria-label={t.size}
                    min={1}
                    max={100}
                    value={agg.size}
                    onChange={(e) => change({ size: Number(e.target.value) })}
                />
            )}
            {agg.group === 'date_histogram' && (
                <Select aria-label={t.interval} value={agg.dateInterval} onChange={(e) => change({ dateInterval: e.target.value })}>
                    {['1m', '5m', '15m', '1h', '6h', '1d', '7d'].map((k) => (
                        <option key={k}>{k}</option>
                    ))}
                </Select>
            )}
            {agg.group === 'histogram' && (
                <Input
                    aria-label={t.interval}
                    type="number"
                    min={0.01}
                    step="any"
                    value={agg.interval}
                    onChange={(e) => change({ interval: Number(e.target.value) })}
                />
            )}
            {agg.group === 'range' && (
                <Input
                    aria-label={t.bounds}
                    placeholder={t.bounds}
                    value={agg.bounds}
                    onChange={(e) => change({ bounds: e.target.value })}
                />
            )}
            <label>
                {t.metric}
                <Select
                    value={agg.metric}
                    onChange={(e) => {
                        const metric = e.target.value as Aggregation['metric'];
                        change({ metric, target: measures(metric)[0]?.name ?? '' });
                    }}
                >
                    {(['count', 'sum', 'avg', 'min', 'max', 'cardinality', 'percentiles'] as const).map((k) => (
                        <option key={k} value={k} disabled={k !== 'count' && !measures(k).length}>
                            {t[k]}
                        </option>
                    ))}
                </Select>
            </label>
            {agg.metric !== 'count' && (
                <Select aria-label={t.target} value={agg.target} onChange={(e) => change({ target: e.target.value })}>
                    {measures(agg.metric).map((f) => (
                        <option key={f.name}>{f.name}</option>
                    ))}
                </Select>
            )}
        </div>
    );
}
