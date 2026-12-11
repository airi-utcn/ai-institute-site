'use strict';

const { isbot } = require('isbot');

/**
 * Known crawler families. Order matters: the first match wins, so the more
 * specific AI/search entries must come before the generic isbot fallback.
 *
 * This list is intentionally data-only so adding a new crawler is a one-line
 * change.
 */
const SIGNATURES = [
  // AI / model crawlers
  { name: 'GPTBot', category: 'ai', pattern: /GPTBot/i },
  { name: 'OAI-SearchBot', category: 'ai', pattern: /OAI-SearchBot/i },
  { name: 'ChatGPT-User', category: 'ai', pattern: /ChatGPT-User/i },
  { name: 'ClaudeBot', category: 'ai', pattern: /ClaudeBot/i },
  { name: 'Claude-Web', category: 'ai', pattern: /Claude-Web/i },
  { name: 'anthropic-ai', category: 'ai', pattern: /anthropic-ai/i },
  { name: 'PerplexityBot', category: 'ai', pattern: /PerplexityBot/i },
  { name: 'Perplexity-User', category: 'ai', pattern: /Perplexity-User/i },
  { name: 'Google-Extended', category: 'ai', pattern: /Google-Extended/i },
  { name: 'GoogleOther', category: 'ai', pattern: /GoogleOther/i },
  { name: 'CCBot', category: 'ai', pattern: /CCBot/i },
  { name: 'Bytespider', category: 'ai', pattern: /Bytespider/i },
  { name: 'Amazonbot', category: 'ai', pattern: /Amazonbot/i },
  { name: 'Applebot-Extended', category: 'ai', pattern: /Applebot-Extended/i },
  { name: 'Meta-ExternalAgent', category: 'ai', pattern: /Meta-ExternalAgent/i },
  { name: 'cohere-ai', category: 'ai', pattern: /cohere-ai/i },
  { name: 'Diffbot', category: 'ai', pattern: /Diffbot/i },
  { name: 'YouBot', category: 'ai', pattern: /YouBot/i },
  { name: 'Timpibot', category: 'ai', pattern: /Timpibot/i },
  { name: 'AI2Bot', category: 'ai', pattern: /AI2Bot/i },
  { name: 'ImagesiftBot', category: 'ai', pattern: /ImagesiftBot/i },
  { name: 'Omgilibot', category: 'ai', pattern: /Omgili/i },
  { name: 'Webzio-Extended', category: 'ai', pattern: /Webzio-Extended/i },
  { name: 'FriendlyCrawler', category: 'ai', pattern: /FriendlyCrawler/i },
  { name: 'PanguBot', category: 'ai', pattern: /PanguBot/i },
  { name: 'PetalBot', category: 'ai', pattern: /PetalBot/i },

  // Search engines
  { name: 'Googlebot', category: 'search', pattern: /Googlebot/i },
  { name: 'Bingbot', category: 'search', pattern: /Bingbot/i },
  { name: 'DuckDuckBot', category: 'search', pattern: /DuckDuckBot/i },
  { name: 'YandexBot', category: 'search', pattern: /YandexBot/i },
  { name: 'Baiduspider', category: 'search', pattern: /Baiduspider/i },
  { name: 'Applebot', category: 'search', pattern: /Applebot/i },

  // Link previews / social
  { name: 'FacebookBot', category: 'social', pattern: /facebookexternalhit|FacebookBot/i },
  { name: 'Twitterbot', category: 'social', pattern: /Twitterbot/i },
  { name: 'LinkedInBot', category: 'social', pattern: /LinkedInBot/i },
  { name: 'Slackbot', category: 'social', pattern: /Slackbot/i },
  { name: 'Discordbot', category: 'social', pattern: /Discordbot/i },
  { name: 'TelegramBot', category: 'social', pattern: /TelegramBot/i },

  // Uptime / monitoring
  { name: 'UptimeRobot', category: 'monitor', pattern: /UptimeRobot/i },
  { name: 'Pingdom', category: 'monitor', pattern: /Pingdom/i },
  { name: 'Better Uptime', category: 'monitor', pattern: /Better ?Uptime/i },
  { name: 'StatusCake', category: 'monitor', pattern: /StatusCake/i },
  { name: 'Datadog Synthetics', category: 'monitor', pattern: /Datadog.*Synthetic/i },
];

function classifyBot(userAgent) {
  const ua = typeof userAgent === 'string' ? userAgent : '';
  if (!ua.trim()) return { isBot: false, name: '', category: '' };

  for (const signature of SIGNATURES) {
    if (signature.pattern.test(ua)) {
      return { isBot: true, name: signature.name, category: signature.category };
    }
  }

  if (isbot(ua)) {
    return { isBot: true, name: 'Other bot', category: 'other' };
  }

  return { isBot: false, name: '', category: '' };
}

module.exports = {
  SIGNATURES,
  classifyBot,
};
