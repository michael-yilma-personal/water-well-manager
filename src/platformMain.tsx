import { createClient } from '@supabase/supabase-js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfirmDialog } from './saas/ConfirmDialog';
import PlatformApp, { type AppWords } from './platform/PlatformApp';
import { createPlatformApi } from './platform/api';
import { BrandLockup } from './ui/Brand';
import type { UserRole } from './types';
import './index.css';

// BoreRecord's wiring of the reusable platform console (`src/platform`), which
// names no product: the connection, the title, the logo, the administrator
// role's name and the application's own words are supplied here.
const ADMIN_ROLE: UserRole = 'Administrator';
const APP_WORDS: AppWords = {
  adminRight: { name: 'Records Manager', allows: 'delete and restore records in the office dashboard' },
  actions: {
    'super_admin.grant': 'Records Manager right given',
    'super_admin.revoke': 'Records Manager right removed',
    'record.office_delete': 'Record deleted in the office',
    'record.office_restore': 'Record restored in the office',
  },
};

// The console's own client and stored session: signing in or out here never
// touches the session of the dashboard or the field app on the same origin.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const client = url && key
  ? createClient(url, key, { auth: { storageKey: 'drill-platform-auth', detectSessionInUrl: false } })
  : null;

const api = createPlatformApi({
  getClient: () => client,
  fetch: (input, init) => fetch(input, init),
  functionsUrl: `${url}/functions/v1`,
  apiKey: key ?? '',
  adminRole: ADMIN_ROLE,
});

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <PlatformApp
        api={api}
        app={APP_WORDS}
        client={client}
        title="BoreRecord Console"
        logo={<BrandLockup product="Console" className="w-40" />}
      />
      <ConfirmDialog />
    </StrictMode>,
  );
}
