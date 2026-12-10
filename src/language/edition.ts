/**
 * The swa.ml edition this host selects. It is never inferred from source; files are headerless. From release 0.4.0 the
 * edition is the MAJOR.MINOR of the release number (docs/RELEASE_NUMBERS.md): release 0.4.0 and its patch releases
 * implement the edition 0.4.
 */
export const SWAML_LANGUAGE_VERSION = '0.4' as const;
/** The execution profile of the reference interpreter for this edition. */
export const SWAML_REFERENCE_PROFILE = 'swaml-reference/0.4' as const;
/**
 * The reference implementation package revision (package.json), reported as the language server identity. From release
 * 0.3.3 on it is the release number (docs/RELEASE_NUMBERS.md); 0.4.0 implements the 0.4 language.
 */
export const SWAML_IMPLEMENTATION_VERSION = '0.4.0' as const;

/**
 * The position of an edition in the order the editions were published, for comparisons such as "before 3.0". The
 * editions 1.x, 2.x and 3.x came first; the releases were then renumbered to 0.x, and the editions from 0.4 on follow
 * 3.2 (docs/RELEASE_NUMBERS.md). The prototype edition 0.1 comes before 1.0. An edition that is not MAJOR.MINOR (or
 * MAJOR.MINOR.PATCH, as the 1.x and 2.0.0 editions were written) ranks as NaN, which compares false with every rank.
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
 * there is nothing to add. The editions before 0.4 are rewritten by swaml migrate (docs/MIGRATION_0_4.md); a release
 * number of this edition (0.4.0, 0.4.1) names the edition 0.4.
 */
export function languageVersionHint(version: string | undefined): string {
    if (version === undefined)
        return '';
    if (new RegExp(`^${SWAML_LANGUAGE_VERSION.replace('.', '\\.')}\\.\\d+$`).test(version))
        return ` ${version} is a release of the edition ${SWAML_LANGUAGE_VERSION}: pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    if (version === '2.3')
        return ` The edition drafted as 2.3 is swa.ml 3.0, and swa.ml ${SWAML_LANGUAGE_VERSION} follows 3.2: rewrite its sources with swaml migrate, then pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    const rank = editionRank(version);
    if (rank >= editionRank('2.2') && rank < editionRank(SWAML_LANGUAGE_VERSION))
        return ` swa.ml ${SWAML_LANGUAGE_VERSION} follows 3.2 and changes some ${version} sources: rewrite them with swaml migrate, then pass --language-version ${SWAML_LANGUAGE_VERSION}.`;
    return '';
}
