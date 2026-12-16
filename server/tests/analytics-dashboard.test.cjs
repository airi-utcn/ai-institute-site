'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(
  path.resolve(__dirname, '../src/admin/analytics/analytics-dashboard.ts'),
  'utf8',
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const loaded = { exports: {} };
new Function('exports', 'module', 'require', js)(loaded.exports, loaded, require);
const dashboard = loaded.exports;

test('admin dashboard exposes the supported date ranges', () => {
  assert.deepEqual(
    dashboard.RANGE_OPTIONS.map((option) => option.value),
    ['7', '30', '90', '365'],
  );
  assert.equal(dashboard.DEFAULT_RANGE_DAYS, '30');
});

test('number, percentage and bar helpers handle empty data', () => {
  assert.equal(dashboard.formatNumber(1234567), '1,234,567');
  assert.equal(dashboard.formatNumber(Number.NaN), '0');

  assert.equal(dashboard.formatPercent(1, 4), '25%');
  assert.equal(dashboard.formatPercent(1, 1000), '0.1%');
  assert.equal(dashboard.formatPercent(0, 0), '0%');
  assert.equal(dashboard.formatPercent(5, 0), '0%');

  assert.equal(dashboard.barWidth(0, 10), '0%');
  assert.equal(dashboard.barWidth(1, 1000), '2%');
  assert.equal(dashboard.barWidth(5, 10), '50%');
  assert.equal(dashboard.barWidth(20, 10), '100%');
});

test('labelled helpers keep known names readable and fall back safely', () => {
  assert.equal(dashboard.botCategoryLabel('ai'), 'AI crawlers');
  assert.equal(dashboard.botCategoryLabel('search'), 'Search engines');
  assert.equal(dashboard.botCategoryLabel('unexpected_thing'), 'Unexpected thing');
  assert.equal(dashboard.botCategoryLabel(''), 'Other bots');
  assert.equal(dashboard.botCategoryShortLabel('ai'), 'AI');
  assert.equal(dashboard.botCategoryShortLabel('search'), 'Search');
  assert.equal(dashboard.botCategoryShortLabel(''), 'Other');

  assert.equal(dashboard.displayLabel('desktop'), 'Desktop');
  assert.equal(dashboard.displayLabel('iOS'), 'iOS');
  assert.equal(dashboard.displayLabel('Other'), 'Other');
  assert.equal(dashboard.displayLabel(''), 'Unknown');

  assert.equal(dashboard.countryName('ro'), 'Romania');
  assert.equal(dashboard.countryName(''), 'Unknown');
  assert.match(dashboard.languageName('ro'), /^Romanian \(RO\)$/);
  assert.equal(dashboard.languageName(''), 'Unknown');
});

test('campaign labels join only populated parts', () => {
  assert.equal(
    dashboard.campaignLabel({
      source: 'google',
      medium: 'cpc',
      campaign: 'winter',
      pageviews: 1,
      visitors: 1,
    }),
    'google / cpc / winter',
  );
  assert.equal(
    dashboard.campaignLabel({
      source: '',
      medium: 'newsletter',
      campaign: '',
      pageviews: 1,
      visitors: 1,
    }),
    'newsletter',
  );
});

test('date and chart scale helpers are stable', () => {
  assert.equal(dashboard.formatDay('2026-12-16'), 'Dec 16, 2026');
  assert.equal(dashboard.formatDay(''), '');
  assert.deepEqual(dashboard.chartScale(0), { max: 4, ticks: [4, 3, 2, 1, 0] });
  assert.deepEqual(dashboard.chartScale(3), { max: 4, ticks: [4, 3, 2, 1, 0] });
  assert.deepEqual(dashboard.chartScale(120), {
    max: 150,
    ticks: [150, 100, 50, 0],
  });
});
