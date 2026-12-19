export type Row = Record<string, unknown>;
export type Hit = {
    _id: string;
    _index: string;
    _score?: number | null;
    _source?: Row;
    highlight?: Record<string, string[]>;
    sort?: unknown[];
};
export type Result = {
    rows: Hit[];
    cursor?: string;
    took: number;
    total?: { value: number; relation: string };
    aggregations?: Row;
    shards?: { failed: number };
    timedOut?: boolean;
};
export type Resource = { name: string; kind: 'indices' | 'aliases' | 'data_streams' };
export type Field = { name: string; type: string; searchable: boolean; aggregatable: boolean; conflict: boolean };
export type Filter = { field: string; op: 'term' | 'match' | 'exists' | 'range'; value: unknown; exclude?: boolean; disabled?: boolean };
export type WindowRange = {
    field: string;
    range: 'all' | '15m' | '1h' | '24h' | '7d' | 'custom';
    from?: number;
    to?: number;
    zone: string;
    split: string;
};
export type Bucket = {
    key: string | number;
    key_as_string?: string;
    doc_count: number;
    from?: number;
    to?: number;
    metric?: { value?: number; values?: Record<string, number> };
    groups?: { buckets: Bucket[] };
};
export type Group = 'terms' | 'date_histogram' | 'histogram' | 'range' | 'none';
export type Metric = 'count' | 'sum' | 'avg' | 'min' | 'max' | 'cardinality' | 'percentiles';
export type Aggregation = {
    group: Group;
    field: string;
    metric: Metric;
    target: string;
    interval: number;
    dateInterval: string;
    size: number;
    bounds: string;
};
export type Variant = { fields: { name: string; weight: number }[] };
export type Lab = { text: string; a: Variant; b: Variant };
export const modes = ['documents', 'lab', 'query', 'aggregate', 'indices', 'overview'] as const;
export type Mode = (typeof modes)[number];
export type View = {
    index: string;
    mode: Mode;
    dsl: string;
    columns: string[] | null;
    term: string;
    filters: Filter[];
    time: WindowRange;
    agg: Aggregation;
    lab: Lab;
    sort?: { field: string; order: 'asc' | 'desc' };
    size: number;
};
export type Snapshot = { label: string; view: View };
export const pretty = (v: unknown) => JSON.stringify(v, null, 2);
export const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
export const asRow = (v: unknown): Row => (isRow(v) ? v : {});
export const asArray = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
export const display = (v: unknown) => (v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export const numbers = ['integer', 'long', 'short', 'byte', 'double', 'float', 'half_float', 'scaled_float', 'unsigned_long'];
export const isTime = (f: Field) => ['date', 'date_nanos'].includes(f.type) && f.aggregatable;
export const isNumber = (f: Field) => numbers.includes(f.type) && f.aggregatable;
export const isFacet = (f: Field) =>
    f.aggregatable && (isNumber(f) || ['keyword', 'boolean', 'ip', 'constant_keyword', 'wildcard', 'version'].includes(f.type));
export function readFields(caps: unknown, mapping?: unknown): Field[] {
    const fields: Field[] = [];
    for (const [name, types] of Object.entries(asRow(asRow(caps).fields))) {
        const entries = Object.values(asRow(types))
            .filter(isRow)
            .filter((t) => !t.metadata_field && t.type !== 'unmapped');
        if (!entries.length || name.startsWith('_')) continue;
        const first = entries[0];
        fields.push({
            name,
            type: entries.map((t) => t.type).join(' / '),
            searchable: entries.length === 1 && !!first.searchable,
            aggregatable: entries.length === 1 && !!first.aggregatable,
            conflict: entries.length > 1,
        });
    }
    if (fields.length) return fields;
    // Older read-only grants may allow mapping but not field capabilities.
    for (const index of Object.values(asRow(mapping))) {
        for (const [name, entry] of Object.entries(asRow(asRow(asRow(index).mappings).properties))) {
            if (fields.some((f) => f.name === name)) continue;
            fields.push({ name, type: String(asRow(entry).type ?? 'object'), searchable: false, aggregatable: false, conflict: false });
        }
    }
    return fields;
}
export const allTime: WindowRange = { field: '', range: 'all', zone: 'UTC', split: '' };
export const defaultDSL = pretty({ query: { match_all: {} }, size: 50 });
export function initial(index: string, fields: Field[], preview = false): View {
    const date = fields.find((f) => isTime(f) && f.name === '@timestamp') ?? fields.find(isTime);
    const term = fields.find((f) => f.type === 'keyword' && f.aggregatable) ?? fields.find(isFacet);
    const text = fields.filter((f) => f.searchable && f.type === 'text').slice(0, 2);
    const weights = (reverse: boolean) => ({
        fields: (text.length ? text : term ? [term] : []).map((f, i) => ({ name: f.name, weight: i === Number(reverse) ? 3 : 1 })),
    });
    return {
        index,
        mode: 'documents',
        dsl: defaultDSL,
        term: '',
        filters: [],
        size: 50,
        columns: null,
        time: { ...allTime, field: date?.name ?? '', range: date?.name === '@timestamp' ? '1h' : 'all' },
        agg: {
            group: term ? 'terms' : 'none',
            field: term?.name ?? '',
            metric: 'count',
            target: fields.find(isNumber)?.name ?? '',
            size: 10,
            dateInterval: '1m',
            interval: 50,
            bounds: '0, 100, 500',
        },
        lab: { text: preview ? (index === 'products' ? 'wireless headphones' : 'payment') : '', a: weights(false), b: weights(true) },
    };
}
export function filterQuery(f: Filter) {
    return f.op === 'exists' ? { exists: { field: f.field } } : { [f.op]: { [f.field]: f.value } };
}
export function condition(term: string, filters: Filter[], range?: WindowRange, now = Date.now()): Row {
    const include: Row[] = [];
    const exclude: Row[] = [];
    for (const f of filters) if (!f.disabled) (f.exclude ? exclude : include).push(filterQuery(f));
    if (range && range.field && range.range !== 'all') {
        const [from, to] = timeBounds(range, now);
        include.push({ range: { [range.field]: { gte: new Date(from).toISOString(), lt: new Date(to).toISOString() } } });
    }
    const must = term.trim() ? [{ simple_query_string: { query: term.trim(), default_operator: 'and', lenient: true } }] : [];
    return !must.length && !include.length && !exclude.length
        ? { match_all: {} }
        : {
              bool: {
                  ...(must.length ? { must } : {}),
                  ...(include.length ? { filter: include } : {}),
                  ...(exclude.length ? { must_not: exclude } : {}),
              },
          };
}
const durations = { '15m': 900000, '1h': 3600000, '24h': 86400000, '7d': 604800000 };
export function timeBounds(t: WindowRange, now: number): [number, number] {
    if (t.range === 'custom' && t.from !== undefined && t.to !== undefined && t.to > t.from) return [t.from, t.to];
    if (t.range === 'custom' || t.range === 'all') throw Error('INVALID_TIME');
    return [now - durations[t.range], now];
}
export function intervalMs(label: string) {
    const unit = label.at(-1) ?? '';
    return Number(label.slice(0, -1)) * ({ s: 1000, m: 60000, h: 3600000, d: 86400000 }[unit] ?? 0);
}
export function discover(view: View, now = Date.now()): Row {
    const { time, filters, term, sort, size } = view;
    const body: Row = { query: condition(term, filters, time, now), size };
    if (sort) body.sort = [{ [sort.field]: sort.order }];
    else if (time.field) body.sort = [{ [time.field]: 'desc' }];
    if (time.field && time.range !== 'all') {
        const [from, to] = timeBounds(time, now);
        const gap = (to - from) / 64;
        const fixed_interval =
            ['1s', '5s', '10s', '30s', '1m', '5m', '10m', '30m', '1h', '3h', '6h', '12h', '1d', '7d', '30d'].find(
                (i) => intervalMs(i) >= gap,
            ) ?? Math.ceil(gap / 86400000) + 'd';
        body.aggs = {
            timeline: {
                date_histogram: {
                    field: time.field,
                    fixed_interval,
                    time_zone: time.zone,
                    min_doc_count: 0,
                    extended_bounds: { min: from, max: to - 1 },
                },
                ...(time.split ? { aggs: { groups: { terms: { field: time.split, size: 5 } } } } : {}),
            },
        };
    }
    return body;
}
export function parseDSL(value: string) {
    const data: unknown = JSON.parse(value);
    if (!isRow(data)) throw Error('INVALID_QUERY');
    return data;
}
export function aggregate(view: View, now = Date.now()): Row {
    const { agg: a } = view;
    const body: Row = { query: condition(view.term, view.filters, view.time, now), size: 0, track_total_hits: true };
    const metrics: Row = {};
    if (a.metric !== 'count') {
        if (!a.target) throw Error('INVALID_QUERY');
        metrics.metric = { [a.metric]: { field: a.target, ...(a.metric === 'percentiles' ? { percents: [50, 95, 99] } : {}) } };
    }
    if (a.group === 'none') body.aggs = a.metric === 'count' ? { count: { filter: { match_all: {} } } } : metrics;
    else {
        if (!a.field) throw Error('INVALID_QUERY');
        const spec: Row = { field: a.field };
        if (a.group === 'terms') {
            if (!Number.isInteger(a.size) || a.size < 1 || a.size > 100) throw Error('INVALID_QUERY');
            spec.size = a.size;
        }
        if (a.group === 'date_histogram')
            Object.assign(spec, { fixed_interval: a.dateInterval, time_zone: view.time.zone, min_doc_count: 1 });
        if (a.group === 'histogram') {
            if (!Number.isFinite(a.interval) || a.interval <= 0) throw Error('INVALID_QUERY');
            Object.assign(spec, { interval: a.interval, min_doc_count: 1 });
        }
        if (a.group === 'range') {
            const cuts = a.bounds.split(',').map((s) => (s.trim() ? Number(s) : NaN));
            if (cuts.length > 50 || cuts.some((v, i) => !Number.isFinite(v) || (i > 0 && v <= cuts[i - 1]))) throw Error('INVALID_QUERY');
            spec.ranges = Array.from({ length: cuts.length + 1 }, (_, i) => ({
                ...(i ? { from: cuts[i - 1] } : {}),
                ...(i < cuts.length ? { to: cuts[i] } : {}),
            }));
        }
        body.aggs = { groups: { [a.group]: spec, ...(a.metric !== 'count' ? { aggs: metrics } : {}) } };
    }
    return body;
}
export function bucketFilter(a: Aggregation, b: Bucket): Filter {
    if (a.group === 'terms') return { field: a.field, op: 'term', value: b.key };
    const from = a.group === 'range' ? b.from : Number(b.key);
    const to = a.group === 'range' ? b.to : Number(b.key) + (a.group === 'date_histogram' ? intervalMs(a.dateInterval) : a.interval);
    return {
        field: a.field,
        op: 'range',
        value: { ...(from !== undefined ? { gte: from } : {}), ...(to !== undefined ? { lt: to } : {}) },
    };
}
export function searchBody(text: string, variant: Variant): Row | undefined {
    const valid = variant.fields.filter((f) => f.name && f.weight >= 0.1 && f.weight <= 100);
    if (!text.trim() || !valid.length || valid.length !== variant.fields.length) return undefined;
    const fields = valid.map((f) => f.name + '^' + f.weight);
    return {
        query: { multi_match: { query: text.trim(), fields } },
        highlight: { fields: Object.fromEntries(valid.map((f) => [f.name, {}])) },
        size: 20,
    };
}
export function ranks(a: Hit[], b: Hit[]) {
    const key = (h: Hit) => JSON.stringify([h._index, h._id]);
    const hits = new Map([...b, ...a].map((h) => [key(h), h]));
    return Array.from(hits, ([id, hit]) => ({ hit, a: a.findIndex((x) => key(x) === id) + 1, b: b.findIndex((x) => key(x) === id) + 1 }));
}
export function flatten(data: Row, prefix = '', depth = 0): Row {
    const entries = Object.entries(data).flatMap(([k, v]): [string, unknown][] =>
        isRow(v) && depth < 12 && Object.keys(v).length ? Object.entries(flatten(v, prefix + k + '.', depth + 1)) : [[prefix + k, v]],
    );
    return Object.fromEntries(entries);
}
export function row(hit: Hit) {
    return { ...flatten(asRow(hit._source)), _id: hit._id, _index: hit._index, _score: hit._score } as Row;
}
export function csv(rows: Row[], keys: string[]) {
    function quote(v: unknown) {
        const s = v === undefined ? '' : display(v);
        const prefix = typeof v === 'string' && /^[\s]*[=+\-@]/.test(s) ? "'" : '';
        return '"' + prefix + s.replaceAll('"', '""') + '"';
    }
    return [keys.map(quote).join(','), ...rows.map((r) => keys.map((k) => quote(r[k])).join(','))].join('\r\n');
}
