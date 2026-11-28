// Requirement coverage is explicit; counts alone cannot prove a HUIT row.
const m=(...names)=>names.map(n=>`mobile/src/screens/${n}Screen.tsx`);
const mc=(...names)=>names.map(n=>`mobile/src/components/${n}.tsx`);
const w=(...names)=>names.map(n=>`beauty-booking-web-main/beauty-booking-web-main/src/pages/${n}.jsx`);
const wc=(...names)=>names.map(n=>`beauty-booking-web-main/beauty-booking-web-main/src/components/${n}.jsx`);
const tb=(...names)=>names.map(n=>`tests/backend/${n}.test.cjs`);
const tm=(...names)=>names.map(n=>`tests/mobile/${n}.test.cjs`);
const d=(...names)=>names.map(n=>`docs/beautybook-mvp48/${n}`);
const row=(id,controllers,ui,tests,gates,assertions)=>({id,controllers,ui,tests,gates,assertions});
export const requirements=[
 row('HUIT-W01',['businesses','branches','categories','services','variants','staff'],[...w('Salon/SalonProfile','Salon/SalonServices','Salon/SalonStaff'),...m('VenueDetail','ServiceDetail')],[...tb('web-catalog-adapters','web-branches-api','web-staff-adapters'),'tests/mobile/huit-web-mobile-live.cjs'],['web-business-branch-gate','web-catalog-gate','web-staff-gate','mobile-detail-gate','mobile-discovery-gate'],[
  'Owner Web creates/updates scoped Branch, Category, Service/Variant and Staff; the public catalog exposes eligible current values and hides inactive/unapproved or foreign resources.',
  'New HUIT-W01 proof records actual Web adapters creating then updating one fresh Service UUID; original Mobile ServiceDetail and anonymous adapter display the exact before/after name and Decimal price for that UUID. Separate Web browser and Mobile source-host proofs retain their scope; no single cross-app Chrome recording is claimed.'
 ]),
 row('HUIT-W02',['promotions','bookings'],[...w('Salon/SalonPromotions'),...mc('BranchPromotions','PricePreview'),...m('Booking')],tb('web-promotion-adapters','promotion-pricing','promotion-booking'),['web-promotion-gate','mobile-promotion-gate','mobile-single-booking-gate'],[
  'Fixed/percent Promotion targets, start/end boundaries, Business/optional Branch scope, Decimal limits and nonnegative totals are asserted against actual API/PostgreSQL.',
  'Original Web/Mobile UI shows base/discount/estimated price; booking/recurring preserve exact purchased price snapshots after catalog/Promotion edits; SELECTED cannot silently become ALL.'
 ]),
 row('HUIT-W03',['staff','bookings'],[...w('Salon/SalonStaff','Salon/StaffDetail'),...m('StaffDetail','ServiceDetail','Booking')],tb('web-staff-availability','booking-create','booking-idempotency'),['web-staff-gate','mobile-detail-gate','mobile-single-booking-gate','final-db-gate'],[
  'Staff is a Branch resource with qualification/hours/time off and no login. Customer selects qualified Staff or valid automatic allocation from actual availability.',
  'Command-time revalidation and actual concurrent SQL exclusion tests prevent overlapping Staff and Customer reservations; stale/foreign/unqualified selections fail without partial writes.'
 ]),
 row('HUIT-W04',['media','result-photos','gallery'],[...w('Salon/SalonMedia'),...m('ServiceDetail'),...mc('ResultPhotos')],tb('web-media-gallery-results','result-consent','result-publication'),['web-media-gate','result-photos-ui'],[
  'Actual Owner upload/result provenance/consent/publication commands and Mobile public gallery reads prove RESULT starts private, requires current consent plus explicit publication, and is distinct from promotional media.',
  'Withdrawal revokes public bytes on shared aliases; foreign/private/legal evidence and unconsented photos are hidden. Mobile renders only eligible results and handles denied/failed images.'
 ]),
 row('HUIT-W05',['reports'],[...w('Salon/SalonOverview'),...wc('reports/OwnerReportSummary')],tb('web-owner-report-adapters','owner-reports'),['web-owner-report-gate'],[
  'Owner date/Branch/day-week-month filters and paged top services/Staff/Combos match actual fixture counts; Booking totals differ from purchased units, root review differs from unit rating, NO_SHOW denominator is explicit.',
  'Original reports UI handles current scope, error/retry and stale results; operational counts contain no financial receipts/revenue.'
 ]),
 row('HUIT-W06',['notifications','bookings'],[...w('Salon/SalonAppointments'),...wc('notifications/NotificationCenter')],tb('web-inbox-review-adapters'),['web-inbox-review-gate'],[
  'Actual Customer Booking/change commands enqueue outbox rows in the transaction; worker delivers exactly four recorded notices to the correct Owner/Receptionist recipients.',
  'Original NotificationCenter browser proof covers recipient isolation, unread/read transitions, current session reload and correct owned Booking/request navigation. Synthetic pagination data is separate from worker delivery.'
 ]),
 row('HUIT-W07',['bookings','notifications'],[...w('Salon/SalonChangeRequests'),...m('Reschedule','ChangeRequests','ChangeRequestDetail','Messages')],tb('web-change-request-adapters','change-request-approve-races','change-request-reject-expiry'),['web-change-gate','web-inbox-review-gate','mobile-change-management-gate','mobile-account-gate'],[
  'Customer proposal/reason leaves the original Booking unchanged until scoped Owner/Receptionist approves or rejects with note; decision reads and notifications return the result to the owning Customer.',
  'Approval retains Booking ID, rechecks version/policy/deadline/slot after waits and rolls decision/history/outbox back together on late failure or deferred exclusion. Competing decisions cannot both succeed; no chat is introduced.'
 ]),
 row('HUIT-A01',['accounts','approvals'],w('Admin/AdminUsers','Admin/AdminSalons'),tb('web-admin-adapters'),['web-admin-gate'],[
  'Actual Platform Admin search/page/detail/status commands and current Business/Branch legal review approve/reject/resubmit use linked evidence and exact revision; status changes revoke relevant sessions.',
  'Current authority, self/foreign/Owner/Receptionist denial, receipt preservation and original Admin browser detail/legal viewer are asserted; Admin does not inherit salon Booking command privileges.'
 ]),
 row('HUIT-A02',['reports'],w('Admin/AdminReports'),tb('web-admin-report-adapters'),['web-admin-report-gate'],[
  'Current approved HCMC category labels, distinct Business counts and bounded matching salon list are asserted through actual Admin API and original report UI.',
  'Owner category rename changes the current category/salon report while purchased historical Booking labels remain unchanged.'
 ]),
 row('HUIT-A03',['accounts'],w('Admin/AdminUsers'),tb('web-admin-adapters'),['web-admin-gate'],[
  'Actual Admin user search/status/server paging20+1/detail/current revision and session revocation are asserted; original table/detail/current-role guards work.',
  'Synthetic pagination rows are explicitly identified; foreign role/self restrictions and uncertain mutation acknowledgement do not become unguarded retries.'
 ]),
 row('HUIT-A04',['reports'],w('Admin/AdminReports'),tb('web-admin-report-adapters','admin-reports'),['web-admin-report-gate'],[
  'Purchased category drilldown preserves overlapping categories and exact Unicode/+ labels: fixture22Bookings30units, grouped overlap27 differs from22; exact category22Bookings25units.',
  'Cancelled status/date/HCMC/query identity and group5+1/Booking20+1 pagination are checked through actual Admin adapter/API and browser, not current catalog label guesses.'
 ]),
 row('HUIT-A05',['reports'],w('Admin/AdminReports'),tb('web-admin-report-adapters','admin-reports'),['web-admin-report-gate'],[
  'Admin Business/Branch UUID drilldowns return the expected1Booking3units, reject invalid filters and give zero for intersected foreign Branch/Business.',
  'Original date/HCMC/day-week-month/report navigation retains current query/scope and distinguishes Booking count from purchased units.'
 ]),
 row('HUIT-A06',['reports'],w('Admin/AdminReports'),tb('web-admin-report-adapters','admin-reports'),['web-admin-report-gate'],[
  'Admin CustomerProfile-ID drilldown differs from User-ID; fixture22Bookings30units includes21cancelled with bounded20+1 server paging and exact filters.',
  'Original report UI guards current query/session/role and preserves privacy; the report is read-only and contains operational data.'
 ]),
 row('HUIT-M01',['auth'],m('Register','Login','ForgotPassword','ResetPassword'),tm('auth-screens-integration','auth-provider'),['customer-shell-auth','mobile-acceptance'],[
  'Actual mounted original App Auth in Chrome/API: Owner denied Customer workspace403, Register creates a real Customer, correct/wrong login and context work, logout is acknowledged and sessions are revoked.',
  'Refresh/session-generation/password adapters and negative tests prevent stale authority; browser tokens are not stored in localStorage/sessionStorage. Native keychain remains NOT_RUN.'
 ]),
 row('HUIT-M02',['locations','categories','services'],m('Home','Search'),tm('discovery-controls','discovery-resource-proof'),['mobile-discovery-gate','mobile-acceptance'],[
  'Home category IDs and District picker use current server IDs, with real anonymous public HCMC category/location filters; unapproved catalog is hidden.',
  'Mounted Root navigation preserves current Guest/Customer context; loading, error, true empty, pagination and stale delivery are distinct states.'
 ]),
 row('HUIT-M03',['businesses','branches','services','staff','promotions','gallery','result-photos'],[...m('VenueDetail','ServiceDetail','StaffDetail','ComboDetail'),...mc('BranchPromotions','ResultPhotos')],tm('venue-detail','staff-detail','service-detail','promotions','result-photos-ui'),['mobile-detail-gate','mobile-promotion-gate','result-photos-ui','mobile-acceptance'],[
  'Original detail source/UI hosts and actual public API agree on Branch identity/address/hours/public images, Service/Variant/Combo prices, qualified Staff and Promotion eligibility.',
  'Foreign/private/inactive/unapproved IDs and late old-resource responses cannot masquerade as current details; result consent/publication remains enforced at byte delivery.'
 ]),
 row('HUIT-M04',['services','locations','categories'],m('Home','Search'),tm('discovery-controls','discovery-resource-proof'),['mobile-discovery-gate','mobile-acceptance'],[
  'Actual search matches service and salon names plus Decimal min/max, category/district intersection, sort and explicit bounded pagination27results20+7.',
  'Invalid bounds and unapproved resources are rejected/empty as contracted; source UI singleflight/current-query and mounted Root flows are tested without inventing a native run.'
 ]),
 row('HUIT-M05',['bookings','recurring','combos'],[...m('Booking','AddService','RecurringPlans','RecurringPlanDetail'),...mc('BookingRecurrence')],tb('booking-create','recurring-create'),['mobile-single-booking-gate','mobile-combo-booking','mobile-recurring-ui','mobile-booking-management-gate','final-db-gate'],[
  'Original single/Combo/recurring source/UI flows submit actual API commands; per-item qualified Staff/slots/prices and ordered purchased units are verified, with real persisted plans/Bookings/occurrences.',
  'Recurring initial creation is all-or-nothing, idempotent and rollback-safe under conflict; pause/resume/cancel plan and occurrence/Booking lifecycles remain independent. Root journey itself does not claim to submit Booking.'
 ]),
 row('HUIT-M06',['bookings'],m('AppointmentDetail','Reschedule'),tb('booking-cancellation'),['mobile-booking-management-gate','mobile-change-management-gate'],[
  'Original own Booking detail cancellation validates current version, owner and cutoff; actual successful cancellation preserves status history and notification/outbox effects.',
  'Foreign/version/duplicate/late failures and lost acknowledgement leave explicit UNKNOWN until owned-read reconciliation; change requests do not silently cancel or move Booking.'
 ]),
 row('HUIT-M07',['reviews'],[...m('AppointmentDetail'),...mc('WriteReviewSheet','DiscoveryReviews')],tb('review-create','review-items','review-reads'),['mobile-review-gate'],[
  'Actual original review sheet/API submits root Review and per-purchased-unit ReviewServiceRating only for own COMPLETED Booking; Staff is derived from the purchased item.',
  'Fixture perBooking2units yields2reviews4unitratings across2Bookings; duplicate201/201/409, immutable purchased display, foreign/not-completed denial and late rating rollback are asserted.'
 ]),
 row('HUIT-M08',['bookings','profile','saved-services'],m('LichHen','AppointmentCalendar','AppointmentDetail','Account'),tb('customer-booking-reads'),['mobile-booking-management-gate','mobile-account-gate','mobile-acceptance'],[
  'Original own history/calendar/detail/profile uses server-filtered status counts, HCMC dates, Branch and explicit pagination; totals are not inferred from a loaded page or replaced with0 on error.',
  'Private membership, purchased historical labels, current resource/session fences, updated profile/name and own Favorites are covered; cross-Customer logout/login does not reuse old data.'
 ]),
 row('HUIT-C01',['auth'],[...m('Login','ChangePassword'),...w('Login/LoginScreen','ProfileSettings')],tb('password-change','web-auth'),['backend-acceptance','web-acceptance','mobile-acceptance','mobile-account-gate'],[
  'JWT access/refresh/current session, logout revocation, password change/reset and current role/grant/tenant checks are asserted by Backend HTTP/PG and Web/Mobile adapters/UI.',
  'Actual final Chrome actor/context/reload/logout and Customer Auth/Root gates complement historical domain/password proofs; native secure storage and external SMTP remain explicit NOT_RUN.'
 ]),
 row('HUIT-C02',[],d('USECASES_MVP48.md','diagrams/USECASES_MVP48.svg','diagrams/USECASES_MVP48.png','diagrams/USECASE_RELATIONS.json','CLASS_DESIGN_MVP48.md','ERD_MVP48.md','API_REFERENCE_MVP48.md','API_SCOPE.md'),['tools/mvp48/implementation-reference.test.mjs'],['design-docs-acceptance','web-acceptance','mobile-acceptance'],[
  'Actual Usecase and class-responsibility diagrams, full frozen48model declarations/all115neutral physical FK edges,191expanded routes/DTO/decorators/inheritance/defaults and current UI evidence reflect implementation.',
  '125source pins/214AST classes and exact model/edge/route binding verifier including negative cases prevent reusing the old123model ERD or inventing OpenAPI runtime response schemas. P08-T007 amendment delivers and independently reviews actual UML Usecase5actors16ellipses27associations, with a fourth negative group rejecting missing diagram or wrong actor relationships.'
 ]),
 row('HUIT-C03',[],d('FINAL_HANDOFF.md','MIGRATION_ROLLBACK.md','deliverables/BeautyBook_MVP48_BaoCao.docx','deliverables/BeautyBook_MVP48_TrinhBay.pptx'),['tools/mvp48/verify-controls.mjs'],['backend-acceptance','web-acceptance','mobile-acceptance','final-db-gate','handoff-acceptance'],[
  'Actual Backend196 plus separate first-role1/Web336/Mobile1148 and replay380+restore380 gates, explicit Linux/env/build/run walkthrough and safe backup/restore handoff are delivered.',
  'Word17pages and editablePowerPoint15slides were rendered/inspected, fields and package checked; native/export/production/externalSMTP limitations and unsupplied academic metadata are explicit. Deployment instructions do not claim production commissioning.'
 ])
];
