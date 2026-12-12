// Run once on the release branch before the tag. The site reads the same ordered inventory.
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { canonicalDigest } from './check-frozen-publications.mjs';
import { releaseTag } from './release-tags.mjs';

const read = file => readFile(new URL('../' + file, import.meta.url));
const edition = JSON.parse(await read('spec/standard.json')).version;
const {tag, release} = releaseTag(edition);
const version = JSON.parse(await read('package.json')).version;
if (version !== edition + '.0' || release !== version) throw Error('Only an edition release has a new reference');
const day = (await read('CHANGELOG.md')).toString().split('\n').find(line => line.startsWith('## ' + version + ' — '))?.trim().slice(-10);
if (!day || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) throw Error('Date the release in CHANGELOG.md first');
const list = async (dir, pattern) => (await readdir(new URL('../' + dir + '/', import.meta.url))).filter(f => pattern.test(f)).sort().map(f => dir + '/' + f);
const number = edition.replace('.', '_');
const files = [
    'docs/LANGUAGE_SPECIFICATION.md', ...await list('docs/spec', /^\d+.*\.md$/u),
    'docs/GRAPHICAL_NOTATION.md', 'docs/GRAPHICAL_CATALOG.md',
    `docs/RELEASE_${number}_0.md`, `docs/MIGRATION_${number}.md`, 'docs/MIGRATION_0_5.md', 'docs/RELEASE_0_5_0.md', 'docs/MIGRATION_0_4.md', 'docs/MIGRATION_3_0.md',
    ...['QUICK_START','USER_GUIDE','AI_GUIDE','ARCHITECTURE_PATTERNS','ONTOLOGY_AND_VIEWS','SIMULATION',
        'REQUIREMENTS_AND_DOCUMENTATION','KEYWORD_REFERENCE','GRAPHICAL_EXAMPLES','IMPLEMENTATION_STATUS','TOOLING','RELEASE_NUMBERS']
        .map(name => 'docs/' + name + '.md'),
    ...await list('docs/decisions', /^(?:001[679]|002[012456789]|003\d)-.*\.md$/u),
    'src/language/swaml.langium', 'spec/kerml-mapping.json',
    ...await list('examples', /^\d+.*\.swaml$/u), ...await list('libraries', /\.swaml$/u), 'LICENSE',
    ...['REVIEW_2_0','RELEASE_2_0_0','RELEASE_2_1','RELEASE_2_2','RELEASE_3_0','RELEASE_3_1','RELEASE_3_2','RELEASE_0_4_0',
        'decisions/0018-cases-belong-to-their-subject'].map(name => 'docs/' + name + '.md'),
    `docs/SWAML-${edition}-Reference.md`, ...await list('spec', /\.json$/u),
    ...await list('docs/figures/' + edition, /\.(svg|png|json)$/u), ...await list('docs/notation/' + edition, /\.(svg|png|json)$/u)
];
const sources = await Promise.all([...new Set(files)].map(async path => ({path, sha256: canonicalDigest(path, await read(path))})));
const contents = JSON.stringify({release:edition, releaseNumber:release, tag, languageVersion:edition,
    simulationProfile:'swaml-reference/' + edition, implementationRevision:version, publicationDate:day, sources}, null, 2) + '\n';
const directory = new URL('../docs/publications/', import.meta.url);
await mkdir(directory, {recursive:true});
await writeFile(new URL(edition + '.json',directory), contents, {flag:'wx'});
console.log(canonicalDigest(edition + '.json', Buffer.from(contents)));
