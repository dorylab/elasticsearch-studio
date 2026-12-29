import { record, valid, type Row } from './common';

const logs = {
    '@timestamp': 'date',
    service: 'keyword',
    status: 'integer',
    message: 'text',
    latency: 'long',
    trace_id: 'keyword',
    region: 'keyword',
    release: 'keyword',
};
const products = { title: 'text', description: 'text', brand: 'keyword', category: 'keyword', price: 'double', available: 'boolean' };
const services = ['checkout', 'gateway', 'catalog', 'payments', 'inventory'];
function documents(index: string, now: number): Row[] {
    return Array.from({ length: 300 }, (_, i) => {
        if (index === 'products') {
            const brand = ['Aurora', 'Hudson', 'Meadow', 'Willow'][i % 4];
            const title = [
                'Travel speaker',
                'Studio headphones',
                'Wireless speaker',
                'Gaming headset',
                'Wireless headphones',
                'Desktop microphone',
            ][i % 6];
            return {
                title: brand + ' ' + title + ' ' + String(i + 101),
                description: [
                    'Portable wireless audio',
                    'Wireless microphone for studio recording',
                    'Clear voice, compact design',
                    'Reference headphones and accessories',
                    i % 6 === 4 ? 'Spatial sound and long battery life' : 'Noise cancelling wireless headphones',
                ][i % 5],
                brand,
                category: ['Audio', 'Accessories', 'Studio'][i % 3],
                price: ((i * 37) % 299) + 15,
                available: i % 5 !== 0,
            };
        }
        const sequence = i % 60;
        const age =
            Math.floor(i / 60) * 680000 + Math.round(660000 * (0.49 + (sequence / 60 - 0.49) ** 3 * 3.4 + (sequence / 60 - 0.49) * 0.18));
        const fail = i % 13 === 0 || (i > 60 && i < 100 && i % 2 === 0);
        const service = fail ? 'payments' : services[i % 5];
        const status = fail ? 503 : i % 11 === 0 ? 404 : 200;
        return {
            '@timestamp': new Date(now - age).toISOString(),
            service,
            status,
            message: fail
                ? 'Upstream timeout on payment authorization'
                : status === 404
                  ? 'Order was not found'
                  : [
                        'Order submitted successfully',
                        'Session token refreshed',
                        'Product detail fetched',
                        'Payment authorized',
                        'Stock reservation confirmed',
                    ][i % 5],
            latency: fail ? 1450 + i * 11 : 20 + ((i * 39) % 310),
            trace_id: 'tr-' + (84012 - Math.floor(i / 5)),
            region: ['us-east', 'eu-west', 'ap-south'][i % 3],
            ...(i % 8 ? { release: 'v2.' + (i < 110 ? '8' : '7') } : {}),
        };
    });
}
const asRow = (v: unknown): Row => (record(v) ? v : {});
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);
const number = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : Number(v));
function score(doc: Row, value: unknown): number {
    const q = asRow(value);
    if (q.match_none) return 0;
    if (q.bool) {
        const b = asRow(q.bool);
        if (array(b.filter).some((f) => !score(doc, f)) || array(b.must_not).some((f) => score(doc, f))) return 0;
        const scores = array(b.must).map((f) => score(doc, f));
        return scores.every(Boolean) ? scores.reduce((a, b) => a + b, 0) || 1 : 0;
    }
    if (record(q.exists)) return doc[String(q.exists.field)] !== undefined ? 1 : 0;
    if (record(q.range))
        return Object.entries(q.range).every(([key, range]) => {
            const n = number(doc[key]);
            return Object.entries(asRow(range)).every(([op, v]) =>
                op === 'gte'
                    ? n >= number(v)
                    : op === 'gt'
                      ? n > number(v)
                      : op === 'lt'
                        ? n < number(v)
                        : op === 'lte'
                          ? n <= number(v)
                          : true,
            );
        })
            ? 1
            : 0;
    if (record(q.term)) return Object.entries(q.term).every(([k, v]) => String(doc[k]) === String(v)) ? 1 : 0;
    const search = asRow(q.multi_match || q.simple_query_string || q.query_string);
    const [key, text] = Object.entries(asRow(q.match))[0] ?? [];
    if (key || search.query) {
        const words = String(text ?? search.query)
            .toLowerCase()
            .split(/\s+/)
            .filter(Boolean);
        const fields = key ? [key] : Array.isArray(search.fields) ? search.fields : Object.keys(doc);
        let sum = 0;
        const seen = new Set<string>();
        for (const field of fields) {
            const [f, w] = String(field).split('^');
            const count = words.filter((word) => {
                const has = String(doc[f] ?? '')
                    .toLowerCase()
                    .includes(word);
                if (has) seen.add(word);
                return has;
            }).length;
            sum += count * Number(w ?? 1);
        }
        return search.default_operator === 'and' && words.some((w) => !seen.has(w)) ? 0 : sum;
    }
    return 1;
}
function aggregate(rows: Row[], options: unknown): Row {
    return Object.fromEntries(
        Object.entries(asRow(options)).map(([name, v]) => {
            const agg = asRow(v);
            const op = Object.keys(agg).find((k) => k !== 'aggs' && k !== 'aggregations') ?? '';
            const spec = asRow(agg[op]);
            const field = String(spec.field);
            const values = rows.map((row) => row[field]).filter((v) => v !== undefined);
            const nums = values
                .map(number)
                .filter(Number.isFinite)
                .sort((a, b) => a - b);
            const total = nums.reduce((a, b) => a + b, 0);
            if (op === 'missing' || op === 'filter')
                return [name, { doc_count: op === 'missing' ? rows.length - values.length : rows.filter((r) => score(r, spec)).length }];
            if (op === 'percentiles')
                return [
                    name,
                    {
                        values: Object.fromEntries(
                            (Array.isArray(spec.percents) ? spec.percents : [50, 95, 99]).map((p) => [
                                p,
                                nums[Math.floor(((nums.length - 1) * Number(p)) / 100)] ?? null,
                            ]),
                        ),
                    },
                ];
            if (op === 'range')
                return [
                    name,
                    {
                        buckets: array(spec.ranges)
                            .map(asRow)
                            .map((r) => {
                                const matches = rows.filter(
                                    (row) =>
                                        number(row[field]) >= Number(r.from ?? -Infinity) && number(row[field]) < Number(r.to ?? Infinity),
                                );
                                return {
                                    ...r,
                                    key: String(r.from ?? '*') + '–' + String(r.to ?? '*'),
                                    doc_count: matches.length,
                                    ...aggregate(matches, agg.aggs),
                                };
                            }),
                    },
                ];
            if (['terms', 'date_histogram', 'histogram'].includes(op)) {
                const bins = new Map<number | string | boolean, Row[]>();
                const [, size, unit] = String(spec.fixed_interval ?? '1m').match(/^(\d+)(\w+)$/) ?? [];
                const width =
                    op === 'date_histogram'
                        ? Number(size) * ({ s: 1000, m: 60000, h: 3600000, d: 86400000 }[unit] ?? 60000)
                        : Number(spec.interval);
                for (const row of rows) {
                    const val = row[field];
                    if (val == null) continue;
                    const key = op === 'terms' ? (val as string | number | boolean) : Math.floor(number(val) / width) * width;
                    if (!bins.has(key)) bins.set(key, []);
                    bins.get(key)!.push(row);
                }
                if (op === 'date_histogram' && spec.min_doc_count === 0 && width > 0) {
                    const bounds = asRow(spec.extended_bounds);
                    let left = 300;
                    for (let n = Math.floor(Number(bounds.min) / width) * width; n <= Number(bounds.max) && left > 0; n += width, left--) {
                        if (!bins.has(n)) bins.set(n, []);
                    }
                }
                const buckets = Array.from(bins, ([key, group]) => ({
                    key,
                    doc_count: group.length,
                    ...(op === 'date_histogram' ? { key_as_string: new Date(Number(key)).toISOString() } : {}),
                    ...aggregate(group, agg.aggs ?? agg.aggregations),
                }));
                return [
                    name,
                    {
                        ...(op === 'terms' && {
                            doc_count_error_upper_bound: 0,
                            sum_other_doc_count: buckets.slice(Number(spec.size ?? 200)).reduce((n, b) => n + b.doc_count, 0),
                        }),
                        buckets: buckets
                            .sort((a, b) => (op === 'terms' ? b.doc_count - a.doc_count : Number(a.key) - Number(b.key)))
                            .slice(0, Number(spec.size ?? 200)),
                    },
                ];
            }
            const value =
                op === 'cardinality'
                    ? new Set(values).size
                    : op === 'value_count'
                      ? values.length
                      : op === 'sum'
                        ? total
                        : op === 'min'
                          ? nums[0]
                          : op === 'max'
                            ? nums.at(-1)
                            : nums.length
                              ? total / nums.length
                              : null;
            return [name, { value: value ?? null }];
        }),
    );
}

// Local fixtures exercise the generated queries without a network connection.
export function sample() {
    const views = new Map<string, { index: string; now: number }>();
    let seq = 0;
    return async function send(method: string, path: string, signal: AbortSignal, body: Row = {}): Promise<Row> {
        signal.throwIfAborted();
        const names = ['logs-production', 'products', 'events'];
        const key = String(asRow(body.pit).id ?? '');
        const snapshot = views.get(key);
        const index = snapshot?.index ?? path.split('/')[1];
        const now = snapshot?.now ?? Date.now();
        const schema: Row = index === 'products' ? products : logs;
        if (path.startsWith('/_resolve'))
            return { indices: names.map((name) => ({ name })), aliases: [{ name: 'logs-current' }], data_streams: [{ name: 'metrics' }] };
        if (path.startsWith('/_cluster/health'))
            return {
                cluster_name: 'demo',
                status: 'green',
                number_of_nodes: 2,
                number_of_data_nodes: 2,
                active_primary_shards: 3,
                active_shards: 6,
                unassigned_shards: 0,
            };
        if (path.startsWith('/_cat/nodes'))
            return {
                rows: [1, 2].map((n) => ({
                    name: 'node-0' + n,
                    'node.role': 'dim',
                    master: n === 1 ? '*' : '-',
                    'heap.percent': 22 + n * 8,
                    cpu: n * 6,
                    'disk.used': 123456789 * n,
                    'disk.avail': 987654321 * n,
                })),
            };
        if (path.startsWith('/_cat/shards'))
            return {
                rows: names.flatMap((index) =>
                    ['p', 'r'].map((prirep, i) => ({
                        index,
                        shard: 0,
                        prirep,
                        state: 'STARTED',
                        docs: 300,
                        store: 124052,
                        node: 'node-0' + (i + 1),
                    })),
                ),
            };
        if (path.startsWith('/_pit') && method === 'DELETE') {
            views.delete(String(body.id));
            return {};
        }
        if (path.includes('/_pit')) {
            const id = String(++seq);
            views.set(id, { index, now });
            return { id };
        }
        if (path.endsWith('_mapping'))
            return { [index]: { mappings: { properties: Object.fromEntries(Object.entries(schema).map(([k, type]) => [k, { type }])) } } };
        if (path.includes('_field_caps'))
            return {
                fields: Object.fromEntries(
                    Object.entries(schema).map(([k, type]) => [
                        k,
                        { [String(type)]: { type, searchable: true, aggregatable: type !== 'text' } },
                    ]),
                ),
            };
        if (path.endsWith('_settings')) return { [index]: { settings: { index: { number_of_shards: 1, number_of_replicas: 1 } } } };
        if (path.includes('_analyze'))
            return {
                tokens: String(body.text)
                    .toLowerCase()
                    .split(/\s+/)
                    .map((token, position) => ({ token, position, type: '<ALPHANUM>' })),
            };
        const source = documents(index, now);
        if (path.includes('_explain/')) {
            const doc = source[Number(path.split('/').at(-1)) - 1];
            valid(doc);
            const value = score(doc, body.query);
            return { matched: !!value, explanation: { value, description: 'Sample score', details: [] } };
        }
        let entries = source.map((doc, i) => ({ doc, _id: String(i + 1), _score: score(doc, body.query) })).filter((e) => e._score > 0);
        const aggregations = aggregate(
            entries.map((e) => ({ ...e.doc, _index: index })),
            body.aggs ?? body.aggregations,
        );
        if (body.post_filter) entries = entries.filter((e) => score(e.doc, body.post_filter));
        const sort = array(body.sort)[0];
        const [field, dir] = Object.entries(asRow(sort))[0] ?? [];
        entries.sort((a, b) =>
            field
                ? (String(dir) === 'asc' ? 1 : -1) * String(a.doc[field]).localeCompare(String(b.doc[field]), 'en', { numeric: true })
                : b._score - a._score,
        );
        const start = Array.isArray(body.search_after) ? Number(body.search_after[0]) + 1 : Number(body.from ?? 0);
        const match = asRow(asRow(body.query).multi_match);
        const words = String(match.query ?? '')
            .split(/\s+/)
            .filter((word) => /^[\p{L}\p{N}]+$/u.test(word));
        const hits = entries.slice(start, start + Number(body.size ?? 10)).map(({ doc, _id, _score }, i) => {
            const highlight = Object.fromEntries(
                Object.entries(doc)
                    .filter(([, v]) => typeof v === 'string' && words.some((word) => v.toLowerCase().includes(word.toLowerCase())))
                    .map(([k, v]) => [k, [String(v).replace(new RegExp(words.join('|'), 'gi'), '<em>$&</em>')]]),
            );
            return { _id, _index: index, _score, _source: doc, ...(body.highlight ? { highlight } : {}), sort: [start + i] };
        });
        const profile = body.profile
            ? {
                  profile: {
                      shards: [
                          {
                              id: '[node-01][' + index + '][0]',
                              searches: [
                                  {
                                      query: [
                                          {
                                              type: 'BooleanQuery',
                                              description: 'filter',
                                              time_in_nanos: 1234500,
                                              children: [{ type: 'TermQuery', description: 'term', time_in_nanos: 245000 }],
                                          },
                                      ],
                                  },
                              ],
                              aggregations: [],
                          },
                      ],
                  },
              }
            : {};
        return {
            took: 3,
            timed_out: false,
            _shards: { successful: 1, failed: 0, total: 1 },
            hits: { total: { value: entries.length, relation: 'eq' }, hits },
            ...(body.aggs || body.aggregations ? { aggregations } : {}),
            ...profile,
        };
    };
}
