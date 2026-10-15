# Remaining conversion limits in Local Overleaf Desktop 0.1.9

Template conversion prepares an editable manuscript; it does not certify journal submission compliance. A successful PDF and “No automatic changes needed” do not establish that all author information, declarations, scientific material, or submission requirements are complete.

This document describes product behavior using synthetic examples only. It contains no material or identifying information from private manuscript testing.

## Intentional manual-conversion limits

| Remaining issue | Effect and warning | Workaround |
| --- | --- | --- |
| Citations or class-specific commands inside `\input` / `\include` files | Only the main document is converted. Included files are shared with the original manuscript and remain unchanged. Commands such as AGU's `\citeA` can fail under Copernicus, and natbib commands can fail under AGU. The dialog names included paths and warns that compilation may fail, including on reopening and no-op requests. | Back up or copy the project before manually adapting the included files for the selected journal. Check citation pre/post notes and recompile. |
| Copernicus chemistry, unit, table and reaction constructs | Commands such as `\chem`, `\unit`, `\tophline`, `\middlehline`, `\bottomhline`, `\belowtable`, and reaction environments can remain undefined after conversion to article/AGU. Persistent warnings identify recognized constructs. | Replace them with suitable commands supported by the target template, preserving scientific meaning and inspecting the PDF. There is no general chemistry or table-layout translator. |
| A section boundary crosses an included file | The converter cannot know whether the included content continues a statement or starts an appendix. It leaves the ambiguous ordinary section intact and reports that its boundary needs review. | Move the complete statement into the target's markup after inspecting the included content. Confirm availability, appendix, declaration and acknowledgement order. |

The first two limits are explicitly accepted scope boundaries for this release. Tests must distinguish their expected compiler failures from successful conversions. Synthetic manually corrected controls demonstrate a working path; they do not prove that every unsupported command has a mechanical equivalent.

Other inclusion forms such as `\subfile`, `\import` and `\subimport` are not parsed as file boundaries or enumerated in the included-file warning. Review their containing sections manually before moving end matter.

## Information that still needs author review

- **Correspondence:** exact author-name matches use Copernicus author-email fields. Unmatched supplied correspondence is retained visibly in a title footnote instead of being assigned to an inferred author. The author must associate it with the correct author before submission. After manually adding the correct author-email field, remove any obsolete fallback footnote; this edit is not inferred automatically. A footnote is a preservation fallback, not a claim of final journal metadata compliance.
- **Names and affiliations:** simple given/family names can be split; complex or unresolved names remain intact and are identified for review. No missing name, address, email, contribution, or conflict declaration is invented. Fill every placeholder and verify accented names, suffixes, affiliations and author notes in the PDF.
- **AGU sections in Copernicus:** populated Key Points and Plain Language Summary are retained as numbered body sections before Conclusions, or before end matter if Conclusions is absent. Decide whether to integrate or remove this material for the destination journal. It is not automatically GMD's separate submission summary.
- **Single-file submission export:** Tools > Export with inline bibliography writes in only the compiled BibTeX bibliography. `\input`/`\include` files stay separate (AGU also asks for one `.tex` file), and biblatex bibliographies are not supported. Compile first, since it uses the last compile's `.bbl`. Exactly one active `\bibliography` command is supported (it may name multiple `.bib` files). An identical export is reused; rename a different existing submission file or folder before exporting again. This preserves any edits to the previous export.
- **Additional packages and custom commands:** supplied constructs are preserved unless a known conflict is handled by existing conversion rules. Warnings identify packages outside the bundled template/class list and recognized custom definitions or unsupported sectioning. These checks are deliberately conservative; they do not evaluate arbitrary TeX expansion, custom class implementations, or every package interaction.
- **Numbering and layout:** existing unnumbered main headings require review. Also inspect figures, tables, multi-panel artwork, captions, labels, equation references, page/line numbering, and appendix numbering. Structural conversion does not validate scientific content or artwork quality.
- **Citation fidelity:** citation notes and keys are supported, but some natbib capitalization and full-author-list variants have no exact equivalent in the supported AGU mapping. Review the warning and rendered citations after switching. Unsupported bibliography constructs may need manual editing.
- **Project-owned class/style files:** existing files are preserved rather than replaced. If a project supplies a different or modified class, its behavior can differ from the bundled package tested here.
- **Formatting round trips:** cross-template conversion can change whitespace and supported citation presentation. Use History/revert when the exact previous source is required; content-preservation checks do not imply byte-identical round trips.

For GMD, retain the combined **Code and data availability** heading. The [dedicated code/data policy](https://www.geoscientific-model-development.net/policies/code_and_data_policy.html) requires it; archive citations must identify the actual versions used and explain access/licence restrictions. The [manuscript-type guidance](https://www.geoscientific-model-development.net/about/manuscript_types.html) recommends availability after conclusions and before appendices/acknowledgements. Check title/model-version requirements, manuscript composition and the separate 500-character summary against the [submission instructions](https://www.geoscientific-model-development.net/submission.html#manuscriptcomposition).

## Validation boundaries

The original 25-case synthetic audit is expected to produce 23 successful PDFs and two explicit manual-conversion failures. Compiler success is checked separately from visible correspondence, source-content retention, section placement, warnings and History/revert. Final counts and packaged-app evidence are recorded in `VALIDATION.md` and the release validation record beside the installer.

Full backend ESLint cannot currently run against the recovered checkout because `upstream/tsconfig.backend.json` is absent. Focused frontend lint, standalone converter type checking, unit tests, production build and application checks provide narrower evidence; they are not described as a complete backend lint pass. Existing upstream optional-settings React warnings can appear during successful editor tests.

Windows and Debian package verification results, including any unavailable checks, are recorded beside the release artifacts. Private manuscript evidence, when produced, is kept outside the application repository and distribution.
