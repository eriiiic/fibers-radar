// The radar admin pages live in the shared admin kit (admin-kit/radar-admin.js), with this site's words in SITE.admin
// (radar/defaults.js). This file gives them the site's page shell.
import { page } from './ui.js';
import { useRadarAdmin } from '../admin-kit/radar-admin.js';

useRadarAdmin({ page });

export * from '../admin-kit/radar-admin.js';
