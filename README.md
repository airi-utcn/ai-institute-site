# AIRi@UTCN Institute Website

The official website for the Artificial Intelligence Research Institute (AIRI) at the Technical University of Cluj-Napoca. This platform showcases our research activities, team members, publications, and events while serving as a knowledge hub for students and researchers interested in AI.

## Overview

This project consists of two main components:

- **Frontend** (`web/`) — Next.js application with responsive design and interactive features
- **Backend** (`server/`) — Strapi v5 headless CMS managing all content

The architecture allows researchers and administrators to update content through Strapi's admin panel while the Next.js frontend delivers a fast, modern user experience.

## Tech Stack

**Frontend**

- Next.js 16 + React 19
- Tailwind CSS for styling
- Framer Motion for animations
- React Leaflet for interactive maps (used for the partners page)

**Backend**

- Strapi v5 (Headless CMS)
- PostgreSQL database
- Docker for containerization

## Quick Start

### Prerequisites

- Docker and Docker Compose
- Git (and `curl` for the smoke-test script)

### Running locally

```bash
git clone <repository-url>
cd ai-institute-site
./scripts/dev/setup.sh
```

That single command creates `.env` with local secrets, restores a sanitized
production-like content snapshot with starter media, provisions local Strapi and
Snipe-IT accounts, and starts the full development stack.

**Access the applications:**

- Frontend: http://localhost:3000
- Strapi Admin: http://localhost:1337/admin (`admin@example.test` / `DevAdmin123!`)
- Strapi API: http://localhost:1337/api
- Snipe-IT: http://localhost:8000 (`admin` / `DevAdmin123!`)
- Mailpit (local email inbox): http://localhost:8025

Check everything with `./scripts/dev/verify.sh`, and use
`./scripts/dev/setup.sh --reseed` to reset local content and media. See
[SETUP.md](./SETUP.md) for day-to-day workflows, testing production-like
behaviour, and troubleshooting.

### Local Development

See [SETUP.md](./SETUP.md) for detailed development instructions and troubleshooting.

## Contributing

We welcome contributions from students and researchers! Whether you're fixing a bug, adding a feature, or improving documentation, your help is appreciated.

Please read [CONTRIBUTING.md](./CONTRIBUTING.md) for:

- Git workflow and branching strategy
- Code standards and commit conventions
- How to submit pull requests
- Where tasks are tracked

## Project Structure

```
ai-institute-site/
├── web/                 # Next.js frontend application
│   ├── src/app/         # Page routes and components
│   ├── src/components/  # Reusable UI components
│   └── public/          # Static assets
├── server/              # Strapi CMS backend
│   ├── src/api/         # Content type definitions
│   ├── config/          # Strapi configuration
│   └── scripts/         # Utility scripts (provisioning, maintenance)
├── dev-seed/            # Committed sanitized content/media seed (see scripts/dev-seed/)
├── scripts/dev/         # One-command setup, verification scripts
├── compose.dev.yaml     # Hot-reloading development stack
├── compose.yaml         # Local production simulation
└── compose.prod.yaml    # Production server deployment
```

## Key Features

- **Dynamic Content Management** - Update research, news, and team info through Strapi
- **Responsive Design** - Mobile-friendly navigation and layouts
- **Interactive Elements** - Research unit explorer, timeline, collaboration map
- **Search Functionality** - Find publications, projects, and team members
- **Media Galleries** - Showcase events and institute activities

## Equipment Reservations

The platform includes an automated equipment reservation system. The equipment catalog is public, but creating a reservation requires an institutional login (Microsoft Entra ID or Keycloak). The authenticated email is stored on the reservation and used for confirmation emails. Requests sync through Strapi CMS into a self-hosted Snipe-IT instance. For setup, testing instructions, and architecture details - [SNIPEIT_DOCS.md](./SNIPEIT_DOCS.md). For login configuration - [docs/authentication.md](./docs/authentication.md).

## Documentation

- [Development Setup](./SETUP.md) - Local setup, seeded data, testing and troubleshooting
- [Dev seed maintenance](./scripts/dev-seed/README.md) - Refreshing the sanitized content snapshot
- [Traffic Analytics](./docs/analytics.md) - Privacy-friendly pageview collection
- [Contributing Guide](./CONTRIBUTING.md) - How to contribute to the project
- [Strapi Author Manual](./docs/StrapiAuthorDocs/) - Guides on using Strapi for content management
- [Strapi Documentation](https://docs.strapi.io/) - Official CMS docs

## Support

For questions or issues:

- Check existing [GitHub Issues](../../issues)
- Review the [SETUP.md](./SETUP.md) troubleshooting section
- Reach out to the project maintainers

## License

Unknown for the moment. Standby

---

Built with ❤️ by students and researchers at Technical University of Cluj-Napoca
