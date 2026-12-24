export default ({ env }) => {
	const smtpHost = env('SMTP_HOST', 'smtp.example.com');
	const smtpUser = env('SMTP_USERNAME', '');
	return {
	analytics: {
		enabled: env.bool('ANALYTICS_PLUGIN_ENABLED', true),
		resolve: './src/plugins/analytics',
	},
	'media-usage': {
		enabled: true,
	},
	i18n: {
		enabled: true,
	},
	upload: {
		config: {
			sizeLimit: 2 * 1024 * 1024 * 1024, // 2GB limit handled by upload plugin constraints
		},
	},
	email: {
		config: {
			provider: 'nodemailer',
			providerOptions: {
				host: smtpHost,
				port: env.int('SMTP_PORT', 587),
				// Local Mailpit has no authentication; omit the auth block when no
				// username is configured. Production SMTP still supplies both values.
				...(smtpUser
					? {
							auth: {
								user: smtpUser,
								pass: env('SMTP_PASSWORD'),
							},
						}
					: {}),
				// Do not let a slow or unavailable SMTP server block the
				// reservation request that triggered the email.
				connectionTimeout: 10_000,
				greetingTimeout: 10_000,
				socketTimeout: 20_000,
				// ... any custom nodemailer options
			},
			settings: {
				defaultFrom: env('SMTP_DEFAULT_FROM', 'alerts@yourdomain.com'),
				defaultReplyTo: env('SMTP_DEFAULT_REPLY_TO', 'alerts@yourdomain.com'),
			},
		},
	},
	};
};
