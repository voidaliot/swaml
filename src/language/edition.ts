/**
 * The swa.ml edition this host selects. It is never inferred from source; files are headerless. From release 0.4.0 the
 * edition is the MAJOR.MINOR of the release number (docs/RELEASE_NUMBERS.md): release 0.5.0 and its patch releases
 * implement the edition 0.5.
 */
export const SWAML_LANGUAGE_VERSION = '0.5' as const;
/** The execution profile of the reference interpreter for this edition. */
export const SWAML_REFERENCE_PROFILE = 'swaml-reference/0.5' as const;
/**
 * The reference implementation package revision (package.json), reported as the language server identity. From release
 * 0.3.3 on it is the release number (docs/RELEASE_NUMBERS.md); 0.5.0 implements the 0.5 language.
 */
export const SWAML_IMPLEMENTATION_VERSION = '0.5.0' as const;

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

/**
 * Why a host refuses a language version other than this edition, as one sentence to append to the refusal, or '' when
 * there is nothing to add. The editions before this one are rewritten by swaml migrate (docs/MIGRATION_0_5.md), the 0.4
 * edition by default and 3.2 and earlier with --from 3.2; a release number of this edition (0.5.0, 0.5.1) names the
 * edition 0.5.
 */
export function languageVersionHint(version: string | undefined): string {
    if (version === undefined)
        return '';
    if (new RegExp(`^${SWAML_LANGUAGE_VERSION.replace('.', '\\.')}\\.\\d+$`).test(version))
        return ` ${version} is a release of the edition ${SWAML_LANGUAGE_VERSION}: pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    // 4.0 was the planned name of the edition 0.4 (docs/RELEASE_NUMBERS.md), never an edition of its own (review A-1).
    // The 0.4 edition and its releases: swaml migrate reads 0.4 by default (VEW-M01).
    if (/^4\.0(?:\.0)?$/.test(version) || /^0\.4(?:\.\d+)?$/.test(version))
        return ` ${version === '0.4' ? '0.4 is the previous edition' : `${version} ${/^4/.test(version) ? 'was the planned name of' : 'is a release of'} the edition 0.4`}, whose views swa.ml ${SWAML_LANGUAGE_VERSION} keeps in the editor's side file: rewrite its sources with swaml migrate, then pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    // A release number from before 0.4 (0.3.3 implements 3.2, docs/RELEASE_NUMBERS.md) names the language it implements.
    const release = /^0\.([1-3])\.(\d+)$/.exec(version);
    if (release) {
        const language = release[1] === '3' ? `3.${Math.min(Number(release[2]), 2)}` : release[1] === '2' ? `2.${release[2]}` : '1.x';
        return ` ${version} is a release of the ${language} language, whose sources swa.ml ${SWAML_LANGUAGE_VERSION} changes: rewrite them with swaml migrate --from 3.2, then pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    }
    if (version === '2.3')
        return ` The edition drafted as 2.3 is swa.ml 3.0, and swa.ml ${SWAML_LANGUAGE_VERSION} follows 0.4 and 3.2: rewrite its sources with swaml migrate --from 3.2, then pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    const rank = editionRank(version);
    if (rank >= editionRank('2.2') && rank < editionRank(SWAML_LANGUAGE_VERSION))
        return ` swa.ml ${SWAML_LANGUAGE_VERSION} follows 0.4 and 3.2 and changes some ${version} sources: rewrite them with swaml migrate --from 3.2, then pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    return '';
}
