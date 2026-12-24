import { errors } from '@strapi/utils';

const START_DATE = 'visitStartDate';
const END_DATE = 'visitEndDate';

function fieldError(field: string, message: string) {
  return { path: [field], message, name: 'ValidationError' };
}

const orcidPattern = /^\d{4}-?\d{4}-?\d{4}-?\d{3}[\dX]$/i;
const scholarIdPattern = /^[A-Za-z0-9_-]+$/;

function profileProvider(value: string) {
  if (!URL.canParse(value)) return null;
  const { protocol, hostname, pathname, searchParams } = new URL(value);
  if (!/^https?:$/.test(protocol)) return null;

  if (/^(www\.)?orcid\.org$/.test(hostname) && orcidPattern.test(pathname.slice(1).replace(/\/$/, ''))) {
    return 'ORCID';
  }
  if (/^scholar\.google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(hostname) &&
      /^\/citations\/?$/.test(pathname) && scholarIdPattern.test(searchParams.get('user') || '')) {
    return 'Google Scholar';
  }
  if (/^(www\.)?scopus\.com$/.test(hostname)) {
    const authorId = pathname === '/authid/detail.uri' && searchParams.get('authorId');
    if (/^\d+$/.test(authorId || '') || /^\/pages\/authors\/\d+\/?$/.test(pathname)) return 'Scopus';
  }
  if (/^([a-z]+\.)?linkedin\.com$/.test(hostname) && /^\/in\/[^/]+\/?$/.test(pathname)) {
    return 'LinkedIn';
  }
  return null;
}

async function validateResearcher(data: {
  socialLinks?: { id: number }[];
  orcid?: string;
  scholarId?: string;
  wosCitationCount?: number;
  wosCitationCountExcludingSelf?: number;
  wosReportDate?: string;
}) {
  // At this point Strapi has saved the repeatable components and supplies their IDs.
  const ids = (data.socialLinks || []).map(({ id }) => id);
  const links = ids.length ? await strapi.db.query('shared.contact-link').findMany({
    where: { id: { $in: ids } }, select: ['url'],
  }) : [];
  const profiles = new Set<string>(links.map(({ url }) => profileProvider(url)));
  const orcid = data.orcid?.trim() || '';
  const scholarId = data.scholarId?.trim() || '';
  if (orcidPattern.test(orcid) || profileProvider(orcid) === 'ORCID') profiles.add('ORCID');
  if (scholarIdPattern.test(scholarId) || profileProvider(scholarId) === 'Google Scholar') profiles.add('Google Scholar');

  const invalid = [];
  const missing = ['ORCID', 'Scopus', 'Google Scholar', 'LinkedIn'].filter((name) => !profiles.has(name));
  if (missing.length) {
    invalid.push(fieldError('socialLinks', `Add researcher profiles for ${missing.join(', ')}.`));
  }
  const { wosCitationCount: total, wosCitationCountExcludingSelf: excludingSelf } = data;
  if (total != null && excludingSelf != null && Number(excludingSelf) > Number(total)) {
    invalid.push(fieldError('wosCitationCountExcludingSelf', 'Citations excluding self-citations cannot exceed the WoS total.'));
  }
  if (data.wosReportDate) {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format();
    if (data.wosReportDate > today) {
      invalid.push(fieldError('wosReportDate', 'The WoS report date cannot be in the future.'));
    } else if (total == null && excludingSelf == null) {
      invalid.push(fieldError('wosReportDate', 'Enter a citation count or clear the WoS report date.'));
    }
  }
  if (invalid.length) {
    throw new errors.ValidationError(invalid.map(({ message }) => message).join(' '), { errors: invalid });
  }
}

export default {
  async beforeCreate(event) {
    const { data } = event.params;

    // Strapi creates a new row on publish. Incomplete drafts can still be saved.
    if (!data.publishedAt) return;
    if (data.type === 'researcher') return validateResearcher(data);
    if (data.type !== 'visiting' || data.type_visiting !== 'visiting_researcher') {
      return;
    }

    const start = data[START_DATE];
    const end = data[END_DATE];
    const invalidDates = [];

    if (!start) invalidDates.push(fieldError(START_DATE, 'Visit start date is required.'));
    if (!end) invalidDates.push(fieldError(END_DATE, 'Visit end date is required.'));
    if (start && end && end < start) {
      invalidDates.push(fieldError(END_DATE, 'Visit end date must be on or after the start date.'));
    }

    if (invalidDates.length) {
      throw new errors.ValidationError('A visiting researcher needs a valid visit period.', {
        errors: invalidDates,
      });
    }
  },
};
