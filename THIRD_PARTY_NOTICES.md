# Third-party notices

The [MIT license](LICENSE) covers original SheetRecon code. These bundled files retain their respective notices and terms.

| Component | Local asset | License and attribution |
| --- | --- | --- |
| [SheetJS Community Edition](https://sheetjs.com/) 0.20.3 | [xlsx.full.min.js](web/vendor/xlsx.full.min.js) | [Apache-2.0](web/vendor/SHEETJS-LICENSE.txt), copyright 2013–present SheetJS |
| [Lucide](https://lucide.dev/) icon paths | [icons.js](web/assets/icons.js) | [ISC and MIT notices](web/vendor/LUCIDE-LICENSE.txt), Lucide contributors and Cole Bemis |
| [Inter](https://github.com/rsms/inter) | [Inter.woff2](web/assets/Inter.woff2) | [SIL OFL 1.1](web/assets/INTER-OFL.txt), The Inter Project Authors |
| [Manrope](https://github.com/googlefonts/manrope) | [Manrope.woff2](web/assets/Manrope.woff2) | [SIL OFL 1.1](web/assets/MANROPE-OFL.txt), The Manrope Project Authors |

The local SheetJS bundle has SHA-256 `cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41`. The browser loads these files from the application directory. The Node tests use this same SheetJS bundle.
