import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSidebarNavigation, useDory, useDoryContext, Button, EmptyState, Input, Loading } from '@getdory/app-ui';
import {
    modes,
    initial,
    pretty,
    readFields,
    isRow,
    type Mode,
    type View,
    type Field,
    type Resource,
    type Snapshot,
    type Row,
} from './model';
import { Problem, SearchFilter, useCall, useCan, useText } from './Shared';
import { Workspace } from './Workspace';
import { Lab } from './Lab';
import { Overview, Indices } from './Metadata';
import icon from './icon.png';

type Tab = { id: number; name: string; title?: string; pinned?: boolean; view?: View };
type Pane = { tabs: Tab[]; active: number };
type Library = { name?: string; favorites: string[]; recent: string[]; saved: Snapshot[] };
function restore(data: Row): Library {
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []);
    const saved = Array.isArray(data.saved)
        ? data.saved.filter(
              (s): s is Snapshot =>
                  isRow(s) &&
                  typeof s.label === 'string' &&
                  isRow(s.view) &&
                  typeof s.view.index === 'string' &&
                  isRow(s.view.time) &&
                  Array.isArray(s.view.filters) &&
                  isRow(s.view.lab) &&
                  isRow(s.view.agg) &&
                  typeof s.view.dsl === 'string' &&
                  modes.some((k) => k === asMode(s.view)),
          )
        : [];
    return {
        name: typeof data.name === 'string' ? data.name : undefined,
        favorites: strings(data.favorites),
        recent: strings(data.recent),
        saved,
    };
}
const asMode = (v: unknown) => (isRow(v) ? v.mode : null);
function Desk({ resources, first, library, udError }: { resources: Resource[]; first: string; library: Library; udError: unknown }) {
    const api = useDory();
    const ctx = useDoryContext();
    const t = useText();
    const client = useQueryClient();
    const [hidden, hide] = useState(false);
    const [stats, inspect] = useState<Field>();
    const [fieldFilter, searchField] = useState('');
    const [group, setGroup] = useState<'resources' | 'favorites' | 'recent'>('resources');
    const [filter, search] = useState('');
    const [data, replace] = useState(library);
    const [error, report] = useState<unknown>(udError);
    const [history, addHistory] = useState<Snapshot[]>([]);
    const [panel, show] = useState<'save' | 'saved' | 'history' | 'rename'>();
    const [label, setLabel] = useState('');
    const [mode, setMode] = useState<Mode>('documents');
    const [panes, setPanes] = useState<Partial<Record<Mode, Pane>>>({ documents: { tabs: [{ id: 1, name: first }], active: 1 } });
    const counter = useRef(1);
    const { tabs, active } = panes[mode]!;
    function select(id: number) {
        setPanes((prev) => ({ ...prev, [mode]: { ...prev[mode]!, active: id } }));
    }
    function setTabs(update: (list: Tab[]) => Tab[]) {
        setPanes((prev) => ({ ...prev, [mode]: { ...prev[mode]!, tabs: update(prev[mode]!.tabs) } }));
    }
    const tab = tabs.find((k) => k.id === active) ?? tabs[0];
    const current = resources.find((r) => r.name === tab.name);
    const [revision, bump] = useState(0);
    const caps = useCan('fieldCaps') && mode !== 'overview';
    const lab = useCan('compareSearch');
    const overview = useCan('clusterHealth');
    const meta = useCall('fieldCaps', { index: tab.name }, caps && !!current);
    const fallback = useCall('getMapping', { index: tab.name }, mode !== 'overview' && (!caps || !!meta.error) && !!current);
    const fields = readFields(meta.data, fallback.data);
    const loading = (caps && meta.isLoading) || ((!caps || !!meta.error) && fallback.isLoading);
    const view = tab.view ?? { ...initial(tab.name, fields, ctx.connectionId === 'sample' || ctx.connectionId === 'preview'), mode };
    const matches = (v: string) => v.toLowerCase().includes(filter.toLowerCase());
    const visible =
        group === 'resources'
            ? resources.filter((v) => matches(v.name))
            : data[group].flatMap((name) => resources.filter((v) => v.name === name && matches(name)));
    const writes = useRef(Promise.resolve());
    function store(next: Library) {
        if (udError) {
            report(udError);
            return;
        }
        if (new TextEncoder().encode(JSON.stringify(next)).length >= 65536) {
            report(Error(t.storageFull));
            return;
        }
        replace(next);
        writes.current = writes.current.then(() => api.storage.set(next)).catch((e) => report(e));
    }
    function visit(name: string) {
        store({ ...data, name, recent: [name, ...data.recent.filter((k) => k !== name)].slice(0, 12) });
    }
    function patch(update: Partial<Tab>) {
        setTabs((list) =>
            list.map((k) => (k.id === active ? { ...k, ...update } : k)).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)),
        );
    }
    const edit = (v: View) => patch({ view: { ...v, mode } });
    useEffect(() => {
        inspect(undefined);
        searchField('');
    }, [active, view.mode]);
    function navigate(next: Mode) {
        show(undefined);
        if (!panes[next]) {
            const id = ++counter.current;
            const firstTab = { id, name: tab.name, view: mode === 'overview' ? undefined : { ...view, mode: next } };
            setPanes((prev) => ({ ...prev, [next]: { tabs: [firstTab], active: id } }));
        }
        setMode(next);
    }
    function open(name: string, v?: View, title?: string) {
        const next = v?.mode ?? mode;
        if (!sections.includes(next)) return;
        const list = panes[next]?.tabs ?? [];
        const id = ++counter.current;
        const base = title ?? name;
        let label = base;
        for (let n = 2; list.some((k) => (k.title ?? k.name) === label); n++) label = base + ' (' + n + ')';
        const created = { name, id, view: v, title: label === name ? undefined : label };
        setPanes((prev) => ({ ...prev, [next]: { tabs: [...list, created], active: id } }));
        setMode(next);
        show(undefined);
        visit(name);
    }
    function choose(r: Resource) {
        const found = tab.name === r.name ? tab : tabs.find((k) => k.name === r.name);
        if (found) {
            select(found.id);
            visit(r.name);
            show(undefined);
        } else open(r.name);
    }
    function close(id: number) {
        const left = tabs.filter((v) => v.id !== id);
        if (!left.length) return;
        setTabs(() => left);
        if (active === id) select(left[Math.max(0, tabs.findIndex((v) => v.id === id) - 1)].id);
        show(undefined);
    }
    const record = (v: View) =>
        addHistory((prev) => [{ label: v.index + ' · ' + t[v.mode] + (v.term ? ' · ' + v.term : ''), view: v }, ...prev].slice(0, 30));
    function openDsl(body: Row) {
        const dsl = pretty(body);
        const existing = panes.query?.tabs.find((k) => k.name === view.index && k.view?.dsl === dsl);
        if (!existing) return open(view.index, { ...view, mode: 'query', dsl });
        setPanes((prev) => ({ ...prev, query: { ...prev.query!, active: existing.id } }));
        setMode('query');
    }
    const save = (action: 'rename' | 'save') => {
        setLabel(tab.title ?? tab.name + ' · ' + t[view.mode]);
        show(action);
    };
    function confirmName() {
        const name = label.trim();
        if (!name) return;
        if (panel === 'rename') patch({ title: name });
        else store({ ...data, saved: [{ label: name, view }, ...data.saved.filter((s) => s.label !== name)] });
        show(undefined);
    }
    const refresh = () => {
        bump((n) => n + 1);
        void client.invalidateQueries({ predicate: (q) => q.queryKey[0] === ctx.connectionId });
    };
    useEffect(() => {
        document.querySelector('.tabs [aria-pressed="true"]')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
    }, [active]);
    const icons = { documents: 'search', lab: 'lab', query: 'code', aggregate: 'chart', indices: 'indexes', overview: 'overview' } as const;
    const sections = modes.filter((k) => (k === 'lab' ? lab : k === 'overview' ? overview : true));
    const hosted = useSidebarNavigation<(typeof modes)[number]>(
        {
            active: mode,
            disabled: loading,
            items: sections.map((id) => ({ id, title: t[id], icon: icons[id] })),
        },
        navigate,
    );
    const cluster = mode === 'overview';
    const snapshots = panel === 'history' ? history : data.saved;
    return (
        <main className={hidden || cluster ? 'studio hidden' : 'studio'}>
            <header>
                {!cluster && (
                    <button aria-label={t.menu} title={t.menu} onClick={() => hide(!hidden)}>
                        ☰
                    </button>
                )}
                <img src={icon} alt="" />
                <h1>Elasticsearch Studio</h1>
                <small>{ctx.connectionId === 'sample' ? t.preview : ctx.connectionName}</small>
                <small className="pill">{t.readOnly}</small>
                <span className="flex" />
                <button aria-pressed={panel === 'history'} onClick={() => show(panel === 'history' ? undefined : 'history')}>
                    {t.history}
                </button>
                <button aria-pressed={panel === 'saved'} onClick={() => show(panel === 'saved' ? undefined : 'saved')}>
                    {t.saved}
                </button>
                <Button variant="outline" onClick={() => save('save')}>
                    {t.save}
                </Button>
                <button onClick={refresh} aria-label={t.refresh} title={t.refresh}>
                    ↻
                </button>
            </header>
            {!hidden && !cluster && (
                <aside className="explorer">
                    <SearchFilter value={filter} change={search} placeholder={t.search} />
                    <div className="row">
                        {(['resources', 'favorites', 'recent'] as const).map((k) => (
                            <button key={k} aria-pressed={group === k} onClick={() => setGroup(k)}>
                                {t[k]}
                            </button>
                        ))}
                    </div>
                    {(['indices', 'aliases', 'data_streams'] as const).map((kind) => {
                        const items = visible.filter((v) => v.kind === kind);
                        return items.length ? (
                            <details key={kind} open>
                                <summary>
                                    {t[kind]} <small>{items.length}</small>
                                </summary>
                                {items.map((r) => {
                                    const fav = data.favorites.includes(r.name);
                                    return (
                                        <div className="resource" key={r.name} data-selected={tab.name === r.name}>
                                            <button title={r.name} aria-pressed={tab.name === r.name} onClick={() => choose(r)}>
                                                <span>{kind === 'indices' ? '▤' : kind === 'aliases' ? '↳' : '≈'}</span>
                                                {r.name}
                                            </button>
                                            <button
                                                aria-label={t.favorites + ' ' + r.name}
                                                aria-pressed={fav}
                                                title={t.favorites}
                                                onClick={() =>
                                                    store({
                                                        ...data,
                                                        favorites: fav
                                                            ? data.favorites.filter((k) => k !== r.name)
                                                            : [...data.favorites, r.name],
                                                    })
                                                }
                                            >
                                                {fav ? '★' : '☆'}
                                            </button>
                                        </div>
                                    );
                                })}
                            </details>
                        ) : null;
                    })}
                    {!visible.length && <EmptyState>{t.empty}</EmptyState>}
                    {view.mode === 'documents' && !!fields.length && (
                        <details className="field-list" open>
                            <summary>
                                {t.fields}
                                <small>{fields.length}</small>
                            </summary>
                            <SearchFilter value={fieldFilter} change={searchField} placeholder={t.fieldFilter} />
                            {fields
                                .filter((f) => f.name.toLowerCase().includes(fieldFilter.toLowerCase()))
                                .slice(0, 200)
                                .map((f) => (
                                    <button
                                        key={f.name}
                                        className="row"
                                        aria-pressed={stats?.name === f.name}
                                        title={t.stats + ' · ' + f.name}
                                        disabled={loading}
                                        onClick={() => inspect(f.name === stats?.name ? undefined : f)}
                                    >
                                        <small>
                                            {f.type === 'text'
                                                ? 'T'
                                                : f.type === 'keyword'
                                                  ? 'K'
                                                  : f.type.startsWith('date')
                                                    ? '◷'
                                                    : f.type === 'boolean'
                                                      ? '✓'
                                                      : '#'}
                                        </small>
                                        <span className="grow">{f.name}</span>
                                        <small>{f.type}</small>
                                    </button>
                                ))}
                        </details>
                    )}
                </aside>
            )}
            <section
                className="main"
                onKeyDown={(e) => {
                    if (e.key === 'Escape') show(undefined);
                }}
            >
                {!hosted && (
                    <nav>
                        {sections.map((k) => (
                            <button key={k} aria-pressed={view.mode === k} disabled={loading} onClick={() => navigate(k)}>
                                {t[k]}
                            </button>
                        ))}
                        <span className="flex" />
                        {!cluster && <small title={view.index}>{view.index}</small>}
                    </nav>
                )}
                {!cluster && (
                    <div className="tabs">
                        <div className="tab-list">
                            {tabs.map((k) => (
                                <div className="row" key={k.id} data-active={k.id === active}>
                                    <button
                                        title={k.title ?? k.name}
                                        aria-pressed={k.id === active}
                                        onClick={() => {
                                            select(k.id);
                                            show(undefined);
                                        }}
                                    >
                                        {k.pinned ? '◆ ' : ''}
                                        {k.title ?? k.name}
                                    </button>
                                    {!k.pinned && tabs.length > 1 && (
                                        <button aria-label={t.close + ' ' + (k.title ?? k.name)} onClick={() => close(k.id)}>
                                            ×
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                        <button aria-label={t.newTab} title={t.newTab} onClick={() => open(tab.name)}>
                            ＋
                        </button>
                        <span className="flex" />
                        <button onClick={() => patch({ pinned: !tab.pinned })}>{tab.pinned ? t.unpin : t.pin}</button>
                        <button onClick={() => save('rename')}>{t.rename}</button>
                        <button onClick={() => open(tab.name, view, tab.title)}>{t.duplicate}</button>
                    </div>
                )}
                {panel && (
                    <div className="panel">
                        <div className="strip">
                            <strong>{t[panel]}</strong>
                            <button aria-label={t.close} onClick={() => show(undefined)}>
                                ×
                            </button>
                        </div>
                        {panel === 'save' || panel === 'rename' ? (
                            <div className="row">
                                <Input
                                    autoFocus
                                    maxLength={90}
                                    aria-label={t.name}
                                    value={label}
                                    onChange={(e) => setLabel(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) confirmName();
                                    }}
                                />
                                <Button disabled={!label.trim()} onClick={confirmName}>
                                    {panel === 'save' && data.saved.some((s) => s.label === label.trim()) ? t.replace : t.save}
                                </Button>
                            </div>
                        ) : (
                            <>
                                {snapshots.map((s, i) => (
                                    <div className="row" key={i}>
                                        <button
                                            className="grow left"
                                            disabled={!resources.some((r) => r.name === s.view.index)}
                                            onClick={() => open(s.view.index, s.view, s.label)}
                                        >
                                            {s.label}
                                            <br />
                                            <small>
                                                {s.view.index} · {t[s.view.mode]}
                                            </small>
                                        </button>
                                        {panel === 'saved' && (
                                            <button
                                                aria-label={t.remove + ' ' + s.label}
                                                onClick={() => store({ ...data, saved: data.saved.filter((v) => v !== s) })}
                                            >
                                                ×
                                            </button>
                                        )}
                                    </div>
                                ))}
                                {!snapshots.length && <EmptyState />}
                                {panel === 'history' && history.length > 0 && <button onClick={() => addHistory([])}>{t.clear}</button>}
                            </>
                        )}
                    </div>
                )}
                {error ? (
                    <div className="row">
                        <Problem error={error} />
                        <button onClick={() => report(undefined)}>×</button>
                    </div>
                ) : null}
                {meta.error || fallback.error ? <small className="hint">{t.metaError}</small> : null}
                {!current && !cluster ? (
                    <EmptyState>{t.empty}</EmptyState>
                ) : loading ? (
                    <Loading />
                ) : (
                    <div className="work" key={tab.id + ':' + view.mode + ':' + revision}>
                        {view.mode === 'overview' ? (
                            <Overview />
                        ) : view.mode === 'indices' ? (
                            <Indices index={view.index} resources={resources} fields={fields} choose={choose} />
                        ) : view.mode === 'lab' ? (
                            <Lab
                                view={view}
                                fields={fields}
                                edit={edit}
                                openDsl={openDsl}
                                record={record}
                                explain={current?.kind === 'indices'}
                            />
                        ) : (
                            <Workspace
                                stats={stats}
                                inspect={inspect}
                                view={view}
                                fields={fields}
                                edit={edit}
                                openDsl={openDsl}
                                record={record}
                                open={(v) => open(v.index, v)}
                                explain={current?.kind === 'indices'}
                            />
                        )}
                    </div>
                )}
            </section>
        </main>
    );
}
export default function App() {
    const api = useDory();
    const t = useText();
    const saved = useQuery({ queryKey: ['selection'], staleTime: Infinity, queryFn: ({ signal }) => api.storage.get({ signal }) });
    const catalog = useCall<{ resources: Resource[]; preferred?: string }>('listResources', {});
    if (catalog.error) return <Problem error={catalog.error} retry={() => void catalog.refetch()} />;
    if (catalog.isLoading || saved.isLoading) return <Loading />;
    const library = restore(saved.data ?? {});
    const resources = catalog.data?.resources ?? [];
    const first =
        resources.find((r) => r.name === library.name)?.name ??
        resources.find((r) => r.name === catalog.data?.preferred)?.name ??
        resources[0]?.name;
    return first ? (
        <Desk first={first} resources={resources} library={library} udError={saved.error} />
    ) : (
        <EmptyState>
            {t.empty}{' '}
            <Button variant="outline" onClick={() => void catalog.refetch()}>
                {t.refresh}
            </Button>
        </EmptyState>
    );
}
