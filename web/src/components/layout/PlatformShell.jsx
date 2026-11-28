import React from 'react';
import { AppShell } from './AppShell';
export function PlatformShell({ children, availablePaths }) { return <AppShell zone="platform" availablePaths={availablePaths}>{children}</AppShell>; }
