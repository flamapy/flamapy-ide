# Changelog

## [3.0.0](https://github.com/flamapy/flamapy-ide/compare/v2.6.0...v3.0.0) (2026-12-18)

Bundles flamapy 2.6.0. Releases 2.x were published from tags only and have no entries here; see the [GitHub releases](https://github.com/flamapy/flamapy-ide/releases).


### Features

* Plugin workbench: a versioned IDE plugin API (`@flamapy/ide-plugin-api`) with a plugin host, manifests (authors, repository, license, logo, citation), views, menu items and operations contributed by plugins ([4edeec3](https://github.com/flamapy/flamapy-ide/commit/4edeec33e4104dabe660eb5cddfc8d8860e4f6eb))
* Plugins view to browse, install and enable plugins, showing each plugin's version and attribution ([4edeec3](https://github.com/flamapy/flamapy-ide/commit/4edeec33e4104dabe660eb5cddfc8d8860e4f6eb), [b2ac1d8](https://github.com/flamapy/flamapy-ide/commit/b2ac1d8afb798327ae30efaf3b92ddba8ced7494))
* Flamapy plugins managed in the Plugins view; the SAT, BDD and Z3 solvers come preinstalled and work like any other plugin ([fbdfa58](https://github.com/flamapy/flamapy-ide/commit/fbdfa58a47ec503a58025a72e447a819161d4804))
* sharpSAT and SDD plugins, installable at runtime ([f9b9d65](https://github.com/flamapy/flamapy-ide/commit/f9b9d6567953bd2066957228d958f70db0cb5df3), [fad7290](https://github.com/flamapy/flamapy-ide/commit/fad7290eb2384ca799aa20defc57e309c3762192))
* Flamapy wheels downloaded from the flamapy release, so the bundled version is pinned in `flamapy.version` ([db55c9f](https://github.com/flamapy/flamapy-ide/commit/db55c9fafaef230a848a58a382a4296a1ba35a23))
* Side panels that plugins can fill, opened from the activity bar, one per side and movable by the user ([bc198b3](https://github.com/flamapy/flamapy-ide/commit/bc198b3bf7bdcc17d825d4ef19b5032ab01819c0))
* Operation results shown in the shell's result views (tables, configurations, copy to clipboard) ([e07156b](https://github.com/flamapy/flamapy-ide/commit/e07156b41e204287e58ad39c87815d501608e3fd))
* The analysis engine, graph view, charts, feature flow map and interactive configurator are now plugins ([8ede82a](https://github.com/flamapy/flamapy-ide/commit/8ede82a6223945b94007b3e480ef1899dc45dfce), [4e2d116](https://github.com/flamapy/flamapy-ide/commit/4e2d116ac0196d694a83a116a8e8b3a090606862), [76995ea](https://github.com/flamapy/flamapy-ide/commit/76995ea0747023fbc1b0818a70dc38e75b867af4), [8f55191](https://github.com/flamapy/flamapy-ide/commit/8f55191e2fe57bf929e9fee0c700e9727387c77f))
* Experimental loading of remote plugins from their own repositories ([c0a91fe](https://github.com/flamapy/flamapy-ide/commit/c0a91fe9759fbd022ebd6d4d65e72eb4348c9e65))
* Plugin authoring guide (`docs/plugin-authoring.md`) ([aaace57](https://github.com/flamapy/flamapy-ide/commit/aaace57be7368f76462826592349e514473c43d0))
* Ask before restoring the model cached by a previous session, with a preview of it ([599fc41](https://github.com/flamapy/flamapy-ide/commit/599fc41aa3a9a116291e406bee661231ecad74b9))


### Bug Fixes

* Keep open dropdown menus above other dropdown buttons ([1abf5e2](https://github.com/flamapy/flamapy-ide/commit/1abf5e21ad7f48c1fe69fa4dbe60415d47211710))
* Attribute optimization appears in the Analysis menu only while the Analysis Charts plugin is active, instead of failing with an unregistered command ([ae6a1af](https://github.com/flamapy/flamapy-ide/commit/ae6a1afb9cd165ade4824bc812fdceec75ced5ce))
* Activate the built-in plugins only once under React StrictMode ([26ade11](https://github.com/flamapy/flamapy-ide/commit/26ade118c00cf770385093bc900ac13c3432cebd))
* Docker image: copy the npm workspaces before `npm ci` ([3baf369](https://github.com/flamapy/flamapy-ide/commit/3baf369a8f031d35a588d5998c55ee16ffb28027))
* Resolve the open Dependabot alerts at the time ([d210e8b](https://github.com/flamapy/flamapy-ide/commit/d210e8b155ecdfacf7ce7023440c7a6c1dacd70a))

## [1.4.0](https://github.com/flamapy/flamapy-ide/compare/v1.3.0...v1.4.0) (2025-05-29)


### Features

* Download configurator for current feature model ([8ce85f1](https://github.com/flamapy/flamapy-ide/commit/8ce85f16f98e56c413ecf743a2f927dc0813b4ae))
* first attempt to autogenerate wheels for the dependencies. See issue [#26](https://github.com/flamapy/flamapy-ide/issues/26) ([507a790](https://github.com/flamapy/flamapy-ide/commit/507a790706b4eca0bbdcd3f218034db6c3cce314))
* Improve visualization component ([3f84b01](https://github.com/flamapy/flamapy-ide/commit/3f84b01de1c430749a244e37eb1cf83fb93e7614))
* Integrate flamapy.conf ([8a85bb8](https://github.com/flamapy/flamapy-ide/commit/8a85bb8bf2a63513255fa8ddba14da82077282a3)), closes [#33](https://github.com/flamapy/flamapy-ide/issues/33)
* show abstract features in italics in the diagram ([04e2217](https://github.com/flamapy/flamapy-ide/commit/04e22179d077cb33c29ca9d66697860d8c1b7f82))
* show cardinality groups in diagram ([34b4132](https://github.com/flamapy/flamapy-ide/commit/34b4132a403616ee71fbc13fdb4cb0a792f0e139))
* show feature cardinality in diagram ([c3af2f6](https://github.com/flamapy/flamapy-ide/commit/c3af2f615a1cd2a37391e67bf08166f7844385e1))
* show typed feature in diagram ([bd29433](https://github.com/flamapy/flamapy-ide/commit/bd29433b141440348be83a2677af7e792f629002))


### Bug Fixes

* Fix side pannel overflow ([54309df](https://github.com/flamapy/flamapy-ide/commit/54309dfe3fa377963b92b672c80d4a0224b8cbb9))

## [1.3.0](https://github.com/flamapy/flamapy-ide/compare/v1.2.1...v1.3.0) (2025-02-03)


### Features

* adding a strat from sample model feature ([f1694e8](https://github.com/flamapy/flamapy-ide/commit/f1694e8b799d24879b7871ae982abe3793e08de9))
* Import FM from URL ([f092c00](https://github.com/flamapy/flamapy-ide/commit/f092c000662e982baf3dfb9817d43ecaaafdd641))


### Bug Fixes

* Fix duplicated features validation ([8d1d276](https://github.com/flamapy/flamapy-ide/commit/8d1d2769475acb82258e0da82e4fba3b1e18d793))

## [1.2.1](https://github.com/sebasruii/flamapy-ide/compare/v1.2.0...v1.2.1) (2024-10-09)


### Bug Fixes

* Hide button when no constraints ([11010c9](https://github.com/sebasruii/flamapy-ide/commit/11010c92ec195ceba00a366c6547f12501d940a0))

## [1.2.0](https://github.com/sebasruii/flamapy-ide/compare/v1.1.1...v1.2.0) (2024-10-09)


### Features

* Add better error communication ([b564319](https://github.com/sebasruii/flamapy-ide/commit/b564319ee7edb7221c4ad30334bca06cbed2a466))
* Show/Hide constraints ([e923448](https://github.com/sebasruii/flamapy-ide/commit/e9234489b6109133d1998f77acebc4f1dd8116d7))

## [1.1.1](https://github.com/sebasruii/flamapy-ide/compare/v1.1.0...v1.1.1) (2024-10-06)


### Bug Fixes

* Fix feature inclusion probability ([686bf71](https://github.com/sebasruii/flamapy-ide/commit/686bf7136e69b56fc090b4e1fa9aadbacf577542))

## [1.1.0](https://github.com/sebasruii/flamapy-ide/compare/v1.0.0...v1.1.0) (2024-10-01)


### Features

* Show constraints when visualizing model ([064923f](https://github.com/sebasruii/flamapy-ide/commit/064923ff6cfcf541cc7fa72f4d28789981634355))

## 1.0.0 (2024-09-29)


### Features

* Add button to stop and restart WebWorker ([f36712d](https://github.com/sebasruii/flamapy-ide/commit/f36712d2ad8da60801db5d4bca8a17968871e7dd))
* Add button to validate model ([f403742](https://github.com/sebasruii/flamapy-ide/commit/f40374217db7a6510f22d4645beaea877f8c2247))
* Add docker deploy ([5505408](https://github.com/sebasruii/flamapy-ide/commit/550540846a1afc5b85ba327604cbebd2ff1d0112))
* Add suport for basic BDD operations ([65a9596](https://github.com/sebasruii/flamapy-ide/commit/65a9596fa8d6a04e14e52f334d149cc74cb1ba8c))
* Add support for basic SAT operations ([3790974](https://github.com/sebasruii/flamapy-ide/commit/37909748c04296c9e273e2099cb0c11dc7c9bc17))
* Add support for different export options ([95c955f](https://github.com/sebasruii/flamapy-ide/commit/95c955ffe4d88937d4dad9beb7de3d27bfa76a60))
* Import other extension FM to UVL ([2165177](https://github.com/sebasruii/flamapy-ide/commit/2165177df86c28bd8d26d76374a7853a0478cee5))
* Import UVL files into editor ([7ba4bd4](https://github.com/sebasruii/flamapy-ide/commit/7ba4bd43417bf54f5caaf9fa324edbff6111f2a1))
* Initial commit ([ef68e6d](https://github.com/sebasruii/flamapy-ide/commit/ef68e6de9aef4b598b394d2f2adbd5b352d408b6))
* Run Flamapy in a WebWorker ([8ecbbd4](https://github.com/sebasruii/flamapy-ide/commit/8ecbbd4e60cd4b5c796888ab1059a0d44433c2e1))
* Show model info ([ce46aa0](https://github.com/sebasruii/flamapy-ide/commit/ce46aa09fe02e8896589cc61921daf6c36cb3653))
* Validate configuration ([e9ba9a1](https://github.com/sebasruii/flamapy-ide/commit/e9ba9a140004a7357b9d854169d72cce4a65cdf0))
* View feature model tree ([441cd00](https://github.com/sebasruii/flamapy-ide/commit/441cd00aa302a833763248c8f8d34e42e8af71cf))


### Bug Fixes

* Export SVG shows edges correctly ([593a319](https://github.com/sebasruii/flamapy-ide/commit/593a319c2574d273bb0d23ddb555e7f829424d68))
* Restart tree status on model update ([1908be4](https://github.com/sebasruii/flamapy-ide/commit/1908be499ace45bd9e3beb003e491a433707667e))
