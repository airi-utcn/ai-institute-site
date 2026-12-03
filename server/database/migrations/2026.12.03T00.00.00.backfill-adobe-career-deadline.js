module.exports = {
  async up(knex) {
    const table = 'news_articles';
    const column = 'application_deadline';
    if (!(await knex.schema.hasTable(table))) return;

    const scholarship = knex(table).where({
      slug: 'adobe-phd-research-scholarship',
      category: 'career',
    });
    if (!(await scholarship.clone().first('id'))) return;

    // User migrations can run before Strapi adds the field from the schema.
    if (!(await knex.schema.hasColumn(table, column))) {
      await knex.schema.alterTable(table, (definition) => definition.date(column));
    }

    await scholarship.whereNull(column).update({ [column]: '2026-11-02' });
  },
};
