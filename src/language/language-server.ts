import { DefaultLanguageServer, type LangiumSharedServices } from 'langium/lsp';
import { ResponseError, ErrorCodes, type InitializeParams, type InitializeResult } from 'vscode-languageserver-protocol';
import { SWAML_IMPLEMENTATION_VERSION, SWAML_LANGUAGE_VERSION, SWAML_REFERENCE_PROFILE } from './edition.js';
export class SwamlLanguageServer extends DefaultLanguageServer {
    constructor(services: LangiumSharedServices) { super(services); }
    override async initialize(params: InitializeParams): Promise<InitializeResult> {
        const options = params.initializationOptions as {
            languageVersion?: string;
            swaml?: {
                languageVersion?: string;
            };
        } | undefined;
        for (const version of [options?.languageVersion, options?.swaml?.languageVersion])
            if (version !== undefined && version !== SWAML_LANGUAGE_VERSION)
                throw new ResponseError(ErrorCodes.InvalidParams, `Unsupported language version ${version}; this host selects swa.ml ${SWAML_LANGUAGE_VERSION}.${version === '2.3' ? ' The edition drafted as 2.3 is swa.ml 3.0, and swa.ml 3.1 and 3.2 add to it.' : version === '3.0' || version === '3.1' ? ` swa.ml 3.2 adds to ${version}, and every ${version} source is valid 3.2.` : ''}`);
        const result = await super.initialize(params);
        return { ...result, serverInfo: { name: 'swa.ml', version: SWAML_IMPLEMENTATION_VERSION }, capabilities: { ...result.capabilities, experimental: { swaml: { languageVersion: SWAML_LANGUAGE_VERSION, profile: SWAML_REFERENCE_PROFILE } } } };
    }
}
