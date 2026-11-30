import { errors } from '@strapi/utils';

const START_DATE = 'visitStartDate';
const END_DATE = 'visitEndDate';

function dateError(field: string, message: string) {
  return { path: [field], message, name: 'ValidationError' };
}

export default {
  beforeCreate(event) {
    const { data } = event.params;

    // Strapi publishes by creating a row with publishedAt. Drafts can be saved
    // before the editor has entered the visit dates.
    if (!data.publishedAt || data.type !== 'visiting' || data.type_visiting !== 'visiting_researcher') {
      return;
    }

    const start = data[START_DATE];
    const end = data[END_DATE];
    const invalidDates = [];

    if (!start) invalidDates.push(dateError(START_DATE, 'Visit start date is required.'));
    if (!end) invalidDates.push(dateError(END_DATE, 'Visit end date is required.'));
    if (start && end && end < start) {
      invalidDates.push(dateError(END_DATE, 'Visit end date must be on or after the start date.'));
    }

    if (invalidDates.length) {
      throw new errors.ValidationError('A visiting researcher needs a valid visit period.', {
        errors: invalidDates,
      });
    }
  },
};
