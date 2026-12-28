import type { Features } from '@getdory/app-protocol';
export const features: Features = {
    methods: [
        'listResources',
        'getMapping',
        'getSettings',
        'search',
        'nextPage',
        'closeCursor',
        'fieldCaps',
        'clusterHealth',
        'clusterNodes',
        'clusterShards',
        'compareSearch',
        'explainHit',
        'analyzeText',
        'profileSearch',
        'getDocument',
        'workWrite_insert',
        'workWrite_update',
        'workWrite_delete',
        'workVerify_insert',
        'workVerify_update',
        'workVerify_delete',
    ],
    capabilities: ['catalog.list', 'schema.read', 'data.scan'],
};
export const hello = () => ({ protocolVersion: 1 as const, ...features });
