/** The swa.ml edition this host selects. It is never inferred from source; files are headerless. */
export const SWAML_LANGUAGE_VERSION = '3.2' as const;
/** The execution profile of the reference interpreter for this edition. */
export const SWAML_REFERENCE_PROFILE = 'swaml-reference/3.2' as const;
/**
 * The reference implementation package revision (package.json), reported as the language server identity. From release
 * 0.3.3 on it is the release number (docs/RELEASE_NUMBERS.md); 0.3.3 implements the 3.2 language, as 4.2.0 did.
 */
export const SWAML_IMPLEMENTATION_VERSION = '0.3.3' as const;
