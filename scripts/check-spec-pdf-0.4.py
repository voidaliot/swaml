"""Check the swa.ml 0.4 publication (release 0.4.0), its source bundle, navigation and page bounds.

By default every embedded source must equal the current workspace (the strict
current-source gate for preparing and releasing the edition). --archive checks
the published PDF against its own manifest after the maintained sources move on."""
import argparse, hashlib, json, re
from pathlib import Path
from pypdf import PdfReader
import pdfplumber
from publication_0_4_sources import verify_edition_sources
ROOT=Path(__file__).resolve().parents[1]
EDITION='0.4'
TAG='v0.4.0'  # the edition is MAJOR.MINOR of release 0.4.0 (docs/RELEASE_NUMBERS.md)
p=argparse.ArgumentParser();p.add_argument('--pdf',type=Path,default=ROOT/f'output/pdf/SWAML-{EDITION}-Specification.pdf')
p.add_argument('--archive',action='store_true',help='Verify the published edition against its embedded manifest only; default checks every current workspace source')
args=p.parse_args()
pdf=args.pdf;manifest=json.loads(pdf.with_suffix('.manifest.json').read_text(encoding='utf-8'));reader=PdfReader(pdf)
assert manifest['release']==manifest['specificationRevision']==manifest['languageVersion']==EDITION
assert manifest['simulationProfile']==f'swaml-reference/{EDITION}'
assert manifest['releaseNumber']=='0.4.0' and manifest['tag']==TAG and manifest['implementationRevision']=='0.4.0'
assert re.fullmatch(r'\d{4}-\d{2}-\d{2}',manifest['publicationDate'])
assert manifest['pdf']==pdf.name==f'SWAML-{EDITION}-Specification.pdf'
assert len(reader.pages)==manifest['pages'] and len(reader.pages)>50
assert hashlib.sha256(pdf.read_bytes()).hexdigest()==manifest['pdfSha256']==pdf.with_suffix('.sha256').read_text().split()[0]
assert pdf.with_suffix('.sha256').read_text()==manifest['pdfSha256']+'  '+pdf.name+'\n'
assert len(manifest['sourceBaseCommit'])==40
sources=manifest['sources']
verified=verify_edition_sources(manifest,reader.attachments,None if args.archive else ROOT,EDITION)
paths={s['path'] for s in sources}
assert {'docs/LANGUAGE_SPECIFICATION.md','docs/RELEASE_0_4_0.md','docs/MIGRATION_0_4.md','docs/MIGRATION_3_0.md','docs/decisions/0029-inline-parts-and-definitions.md','docs/decisions/0028-additive-usages.md','docs/decisions/0027-parallel.md','docs/decisions/0026-states-in-the-flow.md','docs/decisions/0019-package-context.md','docs/decisions/0020-associated-test-access.md','docs/decisions/0021-case-subject-calls.md','docs/SWAML-0.4-Reference.md',
        'src/language/swaml.langium','src/language/edition.ts','src/migrate/edition-0-4.ts','libraries/swaml-2.0.swaml','libraries/swaml-3.0.swaml','examples/62-door-self-test.swaml','examples/63-combined-schedule.swaml','examples/64-redefined-in-addition.swaml','examples/65-deeper-addition.swaml','examples/58-startup-checks.swaml','examples/59-charging-parts.swaml','examples/60-shared-message.swaml','examples/61-seat-heater.swaml','examples/55-window-auto-up.swaml','examples/29-executable-cases.swaml','examples/30-associated-integration.swaml','examples/31-case-subject-calls.swaml',
        'scripts/build-spec-pdf-0.4.py','scripts/check-spec-pdf-0.4.py','resources/fonts/DejaVuSans.ttf','examples/simulation/0.4/hello-trace.json'}.issubset(paths)
# The published 3.2, 3.1 and 3.0 books, their release notes, figures and tools belong to their own publications.
for old in ('3.2','3.1','3.0'):
    u=old.replace('.','_');d=old.replace('.','-')
    assert not any(path in (f'docs/SWAML-{old}-Reference.md',f'docs/RELEASE_{u}.md') or path.startswith((f'docs/figures/{old}/',f'docs/notation/{old}/',f'examples/simulation/{old}/')) or path.endswith((f'-{old}.py',f'_{u}_sources.py',f'-{d}.py')) for path in paths),old
# The frozen 2.0 reference and its pointer belong to the 2.0 publication, not to this edition.
assert not any(path.startswith('history/') or path=='docs/SWAML-2.0.0-Reference.md' for path in paths)
edition=verified['src/language/edition.ts'].decode()
assert f"SWAML_LANGUAGE_VERSION = '{EDITION}'" in edition and f"SWAML_REFERENCE_PROFILE = 'swaml-reference/{EDITION}'" in edition
assert f"SWAML_IMPLEMENTATION_VERSION = '{manifest['implementationRevision']}'" in edition
def destinations(items):
    for item in items:
        if isinstance(item,list):yield from destinations(item)
        else:yield item
outlines=list(destinations(reader.outline));assert len(outlines)>100
for item in outlines:assert reader.get_destination_page_number(item) is not None
titles={str(item.title) for item in outlines}
assert {'Keyword: '+e['keyword'] for e in json.loads(verified['spec/keywords.json'])['entries']}.issubset(titles)
assert {c['title'] for c in json.loads(verified['spec/notation.json'])['concepts']}.issubset(titles)
assert {'swa.ml 0.4.0 release','States rest (issue #77)','Removed words (issue #80)','Migrating swa.ml 3.2 sources to 0.4','ADR 0029: Inline parts, and where a definition is required','ADR 0028: Additive usages','ADR 0027: Parallel','A. Complete concrete grammar','B. Grammar-to-semantics inventory','C. Model and library sources'}.issubset(titles)
page_ids={page.indirect_reference.idnum for page in reader.pages};links=internal=0
for page in reader.pages:
    for ref in page.get('/Annots',[]):
        links+=1;annotation=ref.get_object()
        if '/Dest' in annotation:internal+=1;assert annotation['/Dest'][0].idnum in page_ids
        uri=annotation.get('/A',{}).get('/URI')
        if uri and 'github.com/voidaliot/swaml/blob/' in uri:assert f'/blob/{TAG}/' in uri,uri
assert links>100 and internal>100
text='\n'.join(page.extract_text() or '' for page in reader.pages)
for fragment in ['Package context','States in the flow','swaml migrate','Accepted behaviour differences','PAR-R01','PAR-D01','ADD-S01','ADD-D01','ADD-D03','SW2023','UNR-D01','SW2022','memberOrigins','unreachableStatements',
                 'RST-S01','RST-D01','SW2024','KWR-G01','KWR-S02','KWR-D01','KWR-M01','INL-S01','INL-D04','SW2025','hasNothingToLookAt','recordTypes',
                 'A caught expression failure remains trace evidence and does not fail a case','swaml-reference/0.4']:
    assert fragment in text.replace('\n',' '),fragment
with pdfplumber.open(pdf) as doc:
    for i,page in enumerate(doc.pages,1):
        assert len(page.chars)>30,('Empty page',i)
        for c in page.chars:
            if c['text'].strip():
                assert c['x0']>=34 and c['x1']<=page.width-34 and c['top']>=8 and c['bottom']<=page.height-8,(i,c['text'],c['x0'],c['x1'],c['top'])
                # Readable text: the smallest typography is the 6.3 pt code line number.
                assert c['size']>=6.2,('Tiny text',i,c['text'],c['size'])
mode='published edition' if args.archive else 'current workspace'
print(f'{EDITION} PDF checked against the {mode}: {len(reader.pages)} pages, {len(sources)} exact canonical sources, {len(outlines)} bookmarks, {links} links ({internal} internal).')
