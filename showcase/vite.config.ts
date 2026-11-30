import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { releaseTagName } from '../scripts/release-tags.mjs';

// Front-page links name the release tag of the published edition, resolved in this checkout as the specification reader
// resolves it (scripts/release-tags.mjs).
const root = new URL('../', import.meta.url);
const { publishedEdition } = JSON.parse(readFileSync(new URL('src/generated/model.json', import.meta.url), 'utf8'));

// Relative assets work at /swaml/, on custom domains and in a local preview.
export default defineConfig({ plugins: [react()], base: './', define: { __SWAML_RELEASE_TAG__: JSON.stringify(releaseTagName(root, publishedEdition)) } });
