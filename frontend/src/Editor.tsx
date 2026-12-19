import { useMessages } from '@getdory/app-ui';
import { QueryEditor } from '@getdory/app-ui/monaco';
import { messages } from './messages';

const ops = [
    'query',
    'match',
    'match_all',
    'multi_match',
    'simple_query_string',
    'term',
    'terms',
    'range',
    'bool',
    'should',
    'must',
    'filter',
    'must_not',
    'exists',
    'field',
    'fields',
    'aggs',
    'date_histogram',
    'histogram',
    'size',
    '_source',
    'sort',
    'track_total_hits',
    'highlight',
    'post_filter',
    'min_score',
    'gt',
    'gte',
    'lt',
    'lte',
    'sum',
    'avg',
    'min',
    'max',
    'cardinality',
    'percentiles',
];
export default function Editor({
    value,
    onChange,
    fields,
    onRun,
}: {
    value: string;
    onChange: (s: string) => void;
    fields: string[];
    onRun: () => void;
}) {
    const t = useMessages(messages);
    return (
        <div className="dsl-editor">
            <QueryEditor ariaLabel={t.query} value={value} onChange={onChange} onRun={onRun} suggestions={[...fields, ...ops]} />
        </div>
    );
}
