import { readFileSync } from 'node:fs';

// Local, versioned data: normal operation never fetches an external address API.
export const regions = JSON.parse(readFileSync(new URL('./data/regions.json', import.meta.url), 'utf8'));
export const regionMetadata = JSON.parse(readFileSync(new URL('./data/region-metadata.json', import.meta.url), 'utf8'));
