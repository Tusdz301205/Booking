# Local deepmerge security patch

Upstream: deepmerge 4.3.1, MIT (license.txt), https://github.com/TehShrike/deepmerge.
Original published dist/cjs.js SHA-256: 2e5160f84a1141bd927264afe4d15766f1e6cf07daef182b37ff53fea121de7d.

GHSA-gcqx-w48m-w2h4 currently has no upstream fixed release. This local fork defines own data properties for every mergeObject destination write, so an enumerable __proto__ in either input cannot invoke the prototype setter. Ordinary string/symbol properties, clone and arrayMerge behavior remain available. This is a local mitigation, not an upstream security release.

Used only by the Nest CLI type-checking plugin. npm overrides resolves it from this checked-in directory; no postinstall scripts or live runtime interception. Regression tests: tests/backend/deepmerge-security.test.cjs. Remove the override when an upstream release with this fix becomes available and rerun build/tests.
