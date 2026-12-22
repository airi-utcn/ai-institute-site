# Documentation

Guides for developing, running, and maintaining the AIRi@UTCN website.

## Getting started

- [Development setup](../SETUP.md) — local stack, seeded data, testing and troubleshooting
- [Contributing guide](../CONTRIBUTING.md) — Git workflow, code standards and pull requests
- [Dev seed maintenance](../scripts/dev-seed/README.md) — maintainer workflow for refreshing the sanitized seed

## Content authoring (Strapi)

- [Strapi author guides](./StrapiAuthorDocs/README.md) — content manager basics, news/events, people/teams, publications, research content, engagement, regulations, email lists and previews

## Features and integrations

- [Institutional login](./authentication.md) — OIDC configuration for equipment reservations
- [Snipe-IT integration](./snipeit-integration.md) — reservation architecture, setup and local testing
- [Snipe-IT user manual](./snipeit-user-manual.md) — inventory and reservation administration
- [Traffic analytics](./analytics.md) — privacy-friendly pageview collection and admin dashboard
- [Paper graph operations](./paper-graph-operations.md) — research paper import and graph runbook
- [Single-type document repair](./strapi-single-type-documents.md) — fixing duplicated Strapi single-type locales

## Operations and components

- [Production operations](./operations.md) — database backup/restore and image rollback
- [Server (Strapi)](../server/README.md) — backend commands and layout
- [Research paper graph](../research-paper-graph/README.md) — package setup and commands
- [PDF acknowledgment pipeline](../services/pdf-ack-pipeline/README.md) — acknowledgment extraction service
- [CI workflows](../.github/workflows/README.md) — image builds, mirrors and deployment pipeline
- [GeoIP data](../server/data/geoip/README.md) — analytics country database notes
