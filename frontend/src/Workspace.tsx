import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDory, Button, Loading, Select } from '@getdory/app-ui';
import {
    aggregate,
    discover,
    parseDSL,
    pretty,
    defaultDSL,
    isFacet,
    type Row,
    type View,
    type Field,
    type Filter,
    type Result,
} from './model';
import { Discovery, Aggregator, Timeline, Stats } from './Discover';
import { Results } from './Results';
import { Problem, useText } from './Shared';
import Editor from './Editor';

type Task = { body: Row; applied: View; id: number; cursor?: string };
type Page = { out: Result; elapsed: number; page: number; offset: number };
type Props = {
    stats?: Field;
    inspect: (f?: Field) => void;
    view: View;
    fields: Field[];
    edit: (view: View) => void;
    openDsl: (body: Row) => void;
    record: (view: View) => void;
    open: (v: View) => void;
    explain: boolean;
};
const compile = (v: View) => (v.mode === 'aggregate' ? aggregate(v) : v.mode === 'query' ? parseDSL(v.dsl) : discover(v));
function first(view: View): Task | undefined {
    try {
        if (view.mode === 'query' && view.dsl !== defaultDSL) return;
        return { body: compile(view), applied: view, id: 1 };
    } catch {
        return;
    }
}
export function Workspace({ stats, inspect, view, fields, edit, openDsl, record, open, explain }: Props) {
    const t = useText();
    function validationMessage(v: View) {
        try {
            compile(v);
        } catch (e) {
            if (v.mode === 'query') return t.invalid;
            if (e instanceof Error && e.message === 'INVALID_TIME') return t.invalidTime;
            if (v.agg.group === 'terms') return t.size + ' (1–100)';
            if (v.agg.group === 'histogram') return t.interval + ' > 0';
            if (v.agg.group === 'range') return t.bounds;
            return t.invalidQuery;
        }
    }
    const hint = validationMessage(view);
    const api = useDory(),
        client = useQueryClient();
    const [task, setTask] = useState<Task | undefined>(() => first(view));
    const [pages, setPages] = useState<Page[]>([]);
    const [at, seek] = useState(0);
    const [error, invalid] = useState<unknown>();
    const [refresh, setRefresh] = useState(0);

    const cursor = useRef<string | undefined>(undefined);
    const id = useRef(1);
    const [scope] = useState(() => Math.random().toString(36));
    const release = (key?: string) => {
        if (key) void api.driver.invoke('closeCursor', { cursor: key }).catch(() => {});
    };
    useEffect(
        () => () => {
            release(cursor.current);
            cursor.current = undefined;
        },
        [api],
    );
    const queryKey = ['page', scope, task?.id];
    const data = useQuery({
        queryKey,
        enabled: !!task,
        staleTime: Infinity,
        gcTime: 0,
        refetchOnReconnect: false,
        queryFn: async ({ signal }) => {
            if (!task) throw Error('INVALID_QUERY');
            const start = performance.now();
            const out = task.cursor
                ? await api.driver.invoke<Result>('nextPage', { cursor: task.cursor }, { signal })
                : await api.driver.invoke<Result>('search', { index: view.index, body: task.body }, { signal });
            if (signal.aborted) {
                release(out.cursor);
                signal.throwIfAborted();
            }
            cursor.current = out.cursor;
            return { out, elapsed: Math.round(performance.now() - start) };
        },
    });
    useEffect(() => {
        if (!data.data || !task) return;
        const result = data.data;
        setPages((prev) => {
            const last = task.cursor ? prev.at(-1) : undefined;
            const out = { ...result.out, aggregations: last?.out.aggregations ?? result.out.aggregations };
            const page = {
                out,
                elapsed: result.elapsed,
                page: last ? last.page + 1 : 1,
                offset: last ? last.offset + last.out.rows.length : 0,
            };
            return last ? [...prev.slice(-7), page] : [page];
        });
        seek(0);
    }, [data.data, task]);
    function execute(next: View, manual = true) {
        edit(next);
        if (validationMessage(next)) return;
        try {
            const body = compile(next);
            release(cursor.current);
            cursor.current = undefined;
            invalid(undefined);
            inspect(undefined);
            setPages([]);
            seek(0);
            setTask({ applied: next, body, id: ++id.current });
            if (manual) record(next);
        } catch (e) {
            invalid(e instanceof SyntaxError ? new Error(t.invalid) : e);
        }
    }
    const current = pages[pages.length - 1 - at];
    const cycle = useRef(() => {});
    const dirty = task && JSON.stringify({ ...view, columns: null }) !== JSON.stringify({ ...task.applied, columns: null });
    cycle.current = () => {
        if (!document.hidden && !data.isFetching && !dirty && current?.page === 1 && !error && !stats) execute(view, false);
    };
    useEffect(() => {
        if (!refresh) return;
        const timer = setInterval(() => cycle.current(), refresh * 1000);
        return () => clearInterval(timer);
    }, [refresh]);
    function toDsl() {
        if (hint) return;
        try {
            openDsl(compile(view));
            invalid(undefined);
        } catch (e) {
            invalid(e);
        }
    }
    function add(f: Filter) {
        const v = task?.applied ?? view;
        const next: View = { ...v, columns: view.columns, mode: 'documents', filters: [...v.filters, f] };
        if (view.mode === 'aggregate') open(next);
        else execute(next);
    }
    const props = { view, fields, edit, run: execute };
    const example = { size: 0, aggs: { by_field: { terms: { field: fields.find(isFacet)?.name ?? '_index' } } } };
    const field = fields.find((f) => f.type === 'text')?.name ?? 'message';
    const templates = {
        default: defaultDSL,
        example: pretty(example),
        match: pretty({ query: { match: { [field]: '' } }, highlight: { fields: { [field]: {} } }, size: 50 }),
        bool: pretty({ query: { bool: { must: [{ match_all: {} }], filter: [], must_not: [] } } }),
    };
    return (
        <section
            className="work"
            onKeyDownCapture={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    if (e.target instanceof Element && e.target.closest('.monaco-editor, .json-code')) return;
                    e.preventDefault();
                    e.stopPropagation();
                    execute(view);
                }
            }}
        >
            {view.mode === 'query' ? (
                <>
                    <Editor
                        fields={fields.map((f) => f.name)}
                        value={view.dsl}
                        onRun={() => execute(view)}
                        onChange={(dsl) => {
                            if (dsl !== view.dsl) edit({ ...view, dsl });
                        }}
                    />
                    <div className="filters">
                        <Select
                            aria-label={t.templates}
                            value=""
                            onChange={(e) => edit({ ...view, dsl: templates[e.target.value as keyof typeof templates] })}
                        >
                            <option value="" disabled>
                                {t.templates}
                            </option>
                            {Object.keys(templates).map((k) => (
                                <option key={k} value={k}>
                                    {t[k as keyof typeof templates]}
                                </option>
                            ))}
                        </Select>
                        <button
                            disabled={!!hint}
                            onClick={() => {
                                try {
                                    edit({ ...view, dsl: pretty(parseDSL(view.dsl)) });
                                    invalid(undefined);
                                } catch {
                                    invalid(new Error(t.invalid));
                                }
                            }}
                        >
                            {t.format}
                        </button>
                        <button onClick={() => edit({ ...view, dsl: templates.example })}>{t.example}</button>
                        <span className="flex" />
                        <small>Ctrl / ⌘ + Enter</small>
                        <Button disabled={!!hint || data.isFetching} onClick={() => execute(view)}>
                            {t.run}
                        </Button>
                    </div>
                </>
            ) : (
                <>
                    <Discovery
                        {...props}
                        refresh={refresh}
                        setRefresh={setRefresh}
                        fetching={data.isFetching}
                        invalid={!!hint}
                        toDsl={toDsl}
                    />
                    {view.mode === 'aggregate' && <Aggregator view={view} fields={fields} edit={edit} />}
                </>
            )}
            {hint ? (
                <small className="hint" role="status">
                    {hint}
                </small>
            ) : error ? (
                <Problem error={error} />
            ) : dirty && current ? (
                <small className="hint">{t.pending}</small>
            ) : null}
            {data.isFetching ? (
                <div className="row busy">
                    <Loading />
                    <Button
                        variant="outline"
                        onClick={() => {
                            void client.cancelQueries({ queryKey });
                            release(cursor.current);
                            cursor.current = undefined;
                            setRefresh(0);
                            invalid(Error('CANCELLED'));
                        }}
                    >
                        {t.cancel}
                    </Button>
                </div>
            ) : data.error ? (
                <Problem error={data.error} retry={() => execute(task?.applied ?? view)} />
            ) : current && task ? (
                <div className="work active" key={task.id + ':' + current.page}>
                    {view.mode === 'documents' && (
                        <Timeline body={task.body} out={current.out} view={task.applied} fields={fields} run={execute} />
                    )}
                    {view.mode === 'documents' && !current.out.rows.length && view.time.range !== 'all' && (
                        <div className="strip">
                            <small>{t.noRecent}</small>
                            <button onClick={() => execute({ ...view, time: { ...view.time, range: 'all' } })}>{t.all}</button>
                        </div>
                    )}
                    <Results
                        {...props}
                        body={task.body}
                        out={current.out}
                        applied={task.applied}
                        page={current.page}
                        offset={current.offset}
                        elapsed={current.elapsed}
                        add={add}
                        openContext={open}
                        stats={inspect}
                        explain={explain}
                        previous={at < pages.length - 1 ? () => seek(at + 1) : undefined}
                        next={
                            at > 0
                                ? () => seek(at - 1)
                                : current.out.cursor && cursor.current
                                  ? () => setTask({ ...task, id: ++id.current, cursor: cursor.current })
                                  : undefined
                        }
                    />
                    {stats && <Stats key={stats.name} view={task.applied} field={stats} add={add} close={() => inspect(undefined)} />}
                </div>
            ) : (
                !error && !hint && <small className="hint">{t.pending}</small>
            )}
        </section>
    );
}
