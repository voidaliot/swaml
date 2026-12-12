/**
 * The swa.ml edition this host selects. It is never inferred from source; files are headerless. From release 0.4.0 the
 * edition is the MAJOR.MINOR of the release number (docs/RELEASE_NUMBERS.md): release 0.7.0 and its patch releases
 * implement the edition 0.7.
 */
export const SWAML_LANGUAGE_VERSION = '0.7' as const;
/** The execution profile of the reference interpreter for this edition. */
export const SWAML_REFERENCE_PROFILE = 'swaml-reference/0.7' as const;
/**
 * The reference implementation package revision (package.json), reported as the language server identity. From release
 * 0.3.3 on it is the release number (docs/RELEASE_NUMBERS.md); 0.7.0 implements the 0.7 language.
 */
export const SWAML_IMPLEMENTATION_VERSION = '0.7.0' as const;

/**
 * The position of an edition in the order the editions were published, for comparisons such as "before 3.0". The
 * editions 1.x, 2.x and 3.x came first; the releases were then renumbered to 0.x, and the editions from 0.4 on follow
 * 3.2 (docs/RELEASE_NUMBERS.md). The prototype edition 0.1 comes before 1.0. An edition that is not MAJOR.MINOR (or
 * MAJOR.MINOR.PATCH, as the 1.x and 2.0.0 editions were written) ranks as NaN, which compares false with every rank.
 * Whoever allocates an edition 1.0 or later of the 0.x line must change this rank: 1.0 here is the old 1.0 (review A-2).
 */
export function editionRank(edition: string): number {
    const m = /^(\d+)\.(\d+)(?:\.\d+)?$/.exec(edition);
    if (!m)
        return NaN;
    const major = Number(m[1]), minor = Number(m[2]);
    return major === 0 && minor >= 4 ? 4000 + minor : major * 1000 + minor;
}

export function languageVersionHint(version: string | undefined): string {
    if (!version) return '';
    if (version === '0.5' || version === '0.6') return ' Use duration for times and now(), and period and responseBound on Task. Then use --language-version 0.7.';
    if (version === '0.4') return ' Move source views to diagram files with swaml migrate. Check time values separately before using --language-version 0.7.';
    return ' This host accepts only --language-version 0.7.';
}
