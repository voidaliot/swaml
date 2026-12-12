# Opening models in swa.ml 0.6

**From 0.5** open the same project. Keep the existing diagram JSON files with the model. There is no conversion step. In scripts, remove a pinned `--language-version 0.5` option or use `--language-version 0.6`.

**From 0.4** open the project in the matching editor and run **swa.ml: Migrate Project to swa.ml 0.6** from the Command Palette. Save the model and diagram files together. For a terminal workflow the [view importer](TOOLING.md#importing-04-views) shows proposed changes before writing. Review scheduling notes and run the project's cases. The scheduling changes occurred between 0.4 and 0.5.

**For older sources or diagram files before version 12** first use editor 0.23.0 with [swa.ml 0.5.0](https://github.com/voidaliot/swaml/releases/tag/v0.5.0) on a copy. Remove the old language selection, run **swa.ml: Migrate Project to swa.ml 0.5**, review the results and save the diagrams in that editor. Check the saved files before switching to 0.6. The current importer refuses layouts it cannot preserve.
