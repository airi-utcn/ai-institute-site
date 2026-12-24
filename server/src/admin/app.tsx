/**
 * Admin panel customisation: register the "Pending review" homepage widget.
 *
 * Registered at application level (no plugin needed), see:
 * https://docs.strapi.io/cms/admin-panel-customization/homepage
 */

import { Eye, Image, Mail, PresentationChart } from '@strapi/icons';
import { DoiAutofillPanel } from './publications/DoiAutofillPanel';
import { AuthorProfilesPanel } from './publications/AuthorProfilesPanel';

export default {
  register(app: any) {
    app.addMenuLink({
      to: 'analytics',
      icon: PresentationChart,
      intlLabel: {
        id: 'admin.analytics.title',
        defaultMessage: 'Traffic analytics',
      },
      // The report endpoint only requires an authenticated Strapi admin, so
      // every admin role can open the page.
      permissions: [],
      Component: () => import('./analytics/AnalyticsPage'),
    });

    app.addMenuLink({
      to: 'email-lists',
      icon: Mail,
      intlLabel: {
        id: 'admin.email-lists.title',
        defaultMessage: 'Email lists',
      },
      // Same permission the server endpoint requires: read access to People.
      permissions: [
        {
          action: 'plugin::content-manager.explorer.read',
          subject: 'api::person.person',
        },
      ],
      Component: () => import('./email-lists/EmailListsPage'),
    });

    app.addMenuLink({
      to: 'media-usage',
      icon: Image,
      intlLabel: {
        id: 'admin.media-usage.title',
        defaultMessage: 'Media usage',
      },
      // The lookup endpoint only requires an authenticated Strapi admin.
      permissions: [],
      Component: () => import('./media-usage/MediaUsagePage'),
    });

    // Widgets API requires Strapi >= 5.13. Guard so older versions do not crash.
    if (!app.widgets) {
      return;
    }

    app.widgets.register({
      id: 'pending-review',
      icon: Eye,
      title: {
        id: 'admin.widgets.pending-review.title',
        defaultMessage: 'Pending review',
      },
      component: async () => {
        const module = await import('./widgets/PendingReviewWidget');
        return module.default;
      },
    });
  },
  bootstrap(app: any) {
    app.getPlugin('content-manager').apis.addEditViewSidePanel([DoiAutofillPanel, AuthorProfilesPanel]);
  },
};
