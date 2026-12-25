/**
 * The usual React Native test environment, plus PGlite (Postgres in WebAssembly). PGlite loads its
 * files with import(), which Jest's sandbox doesn't allow, so it is loaded out here and handed in.
 */
const preset = require('jest-expo/jest-preset');
const Base = require(preset.testEnvironment);
const { PGlite, types } = require('@electric-sql/pglite');

module.exports = class PgEnvironment extends (Base.default ?? Base.TestEnvironment ?? Base) {
  async setup() {
    await super.setup();
    this.global.__pglite = { PGlite, types };
  }
};
