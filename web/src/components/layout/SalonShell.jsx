import React from 'react';
import { AppShell } from './AppShell';
export function SalonShell({ children, availablePaths }) { return <AppShell zone="salon" availablePaths={availablePaths}>{children}</AppShell>; }
