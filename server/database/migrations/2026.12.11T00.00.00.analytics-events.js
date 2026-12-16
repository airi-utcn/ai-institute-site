'use strict';

/**
 * Raw, cookieless traffic events. No IP address or User-Agent is stored: the
 * ingest service hashes the former and keeps only coarse UA-derived fields.
 */
module.exports = {
  async up(knex) {
    if (await knex.schema.hasTable('analytics_events')) return;

    await knex.schema.createTable('analytics_events', (table) => {
      table.bigIncrements('id').primary();
      table.string('event_id', 64).notNullable().unique();
      table.timestamp('occurred_at', { useTz: true }).notNullable();
      table.date('day').notNullable();
      table.string('path', 512).notNullable();
      table.string('section', 100).notNullable().defaultTo('');
      table.string('referrer_host', 255).notNullable().defaultTo('');
      table.string('utm_source', 100).notNullable().defaultTo('');
      table.string('utm_medium', 100).notNullable().defaultTo('');
      table.string('utm_campaign', 100).notNullable().defaultTo('');
      table.string('country', 2).notNullable().defaultTo('');
      table.string('device', 20).notNullable().defaultTo('unknown');
      table.string('browser', 50).notNullable().defaultTo('Other');
      table.string('os', 50).notNullable().defaultTo('Other');
      table.string('locale', 10).notNullable().defaultTo('');
      table.string('visitor_hash', 64).notNullable();
      table.string('session_hash', 64).notNullable();
      table.boolean('is_bot').notNullable().defaultTo(false);
      table.string('bot_name', 100).notNullable().defaultTo('');
      table.string('bot_category', 30).notNullable().defaultTo('');
      table.boolean('is_rsc').notNullable().defaultTo(false);
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());

      table.index(['day', 'is_bot'], 'analytics_events_day_bot_idx');
      table.index(['day', 'path'], 'analytics_events_day_path_idx');
      table.index(['day', 'visitor_hash'], 'analytics_events_day_visitor_idx');
      table.index(['day', 'session_hash'], 'analytics_events_day_session_idx');
    });
  },

  async down(knex) {
    await knex.schema.dropTableIfExists('analytics_events');
  },
};
