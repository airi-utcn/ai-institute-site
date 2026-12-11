module.exports = {
  async up(knex) {
    if (!(await knex.schema.hasTable('news_articles'))) return;

    // The canonical slug is shared by the draft, published and localized rows.
    await knex('news_articles')
      .where({ slug: 'adobe-phd-research-scholarship', category: 'announcement' })
      .update({ category: 'career' });
  },
};
