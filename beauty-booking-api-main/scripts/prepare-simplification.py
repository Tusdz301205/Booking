"""One-time authoring helper; no database connections or writes."""
from pathlib import Path
import re,json
root=Path(__file__).resolve().parents[1]
out=root.parent/'report-output/database-simplification'
schema=root/'prisma/schema.prisma'
s=schema.read_text(encoding='utf-8')
retired=['WaitlistEntry','LoyaltyRule','LoyaltyAccount','LoyaltyTransaction','Invoice','InvoiceInformationRequest','InvoiceLine','InvoiceEvent']
tables=['waitlist_entries','loyalty_rules','loyalty_accounts','loyalty_transactions','invoices','invoice_information_requests','invoice_lines','invoice_events']
for name in retired+['BookingContact']:
    s=re.sub(r'^model '+name+r' \{.*?^\}\s*\n','',s,flags=re.M|re.S)
    s=re.sub(r'^[ \t]+\w+[ \t]+'+name+r'(?:\[\]|\?)?[^\n]*\n','',s,flags=re.M)
for name in ['WaitlistStatus','LoyaltyTransactionType','InvoiceStatus','InvoiceRequestStatus']:
    s=re.sub(r'^enum '+name+r' \{.*?^\}\s*\n','',s,flags=re.M|re.S)
fields='''  // Guest details are a booking snapshot, never an account ownership proof.
  guestContactId        String?   @unique @map("guest_contact_id")
  guestContactFullName  String?   @map("guest_contact_full_name")
  guestContactPhone     String?   @map("guest_contact_phone")
  guestContactEmail     String?   @map("guest_contact_email")
  guestContactCreatedAt DateTime? @map("guest_contact_created_at")
  @@index([guestContactPhone])
'''
assert 'guestContactId' not in s
s=s.replace('model Booking {','model Booking {\n'+fields)
s=s.replace('/// Immutable contact snapshot for a guest or walk-in booking. A phone number\n/// here is contact data only; it never proves ownership of a registered User.\n','')
schema.write_text(s,encoding='utf-8')
inventory=json.loads((out/'inventory-before.json').read_text(encoding='utf-8'))
old=[(t['schemaname'],t['tablename']) for t in inventory['tables'] if not t['model'] and t['tablename']!='_prisma_migrations']
assert len(old)==47
sql=['-- Retired functionality cleanup. A verified external backup is required.',
     '-- New empty legacy feature tables must stay empty; never silently delete new data.',
     'DO $$ BEGIN']
for t in tables:
    sql.append(f'  IF EXISTS (SELECT 1 FROM public."{t}") THEN RAISE EXCEPTION \'Retired table {t} is no longer empty; review data before migration\'; END IF;')
sql+=['END $$;','', '-- RESTRICT rejects any dependency outside this explicit set.',
      'DROP TABLE '+',\n  '.join(f'"{ns}"."{t}"' for ns,t in old+[('public',t) for t in tables])+' RESTRICT;','']
sql+=['''-- Fold immutable guest contact snapshots into bookings without losing IDs/timestamps.
ALTER TABLE public.bookings
  ADD COLUMN guest_contact_id TEXT,
  ADD COLUMN guest_contact_full_name TEXT,
  ADD COLUMN guest_contact_phone TEXT,
  ADD COLUMN guest_contact_email TEXT,
  ADD COLUMN guest_contact_created_at TIMESTAMP(3);
UPDATE public.bookings b SET guest_contact_id=c.id,
  guest_contact_full_name=c.full_name, guest_contact_phone=c.phone,
  guest_contact_email=c.email, guest_contact_created_at=c.created_at
FROM public.booking_contacts c WHERE c.booking_id=b.id;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.booking_contacts c LEFT JOIN public.bookings b ON b.id=c.booking_id
 WHERE b.id IS NULL OR ROW(b.guest_contact_id,b.guest_contact_full_name,b.guest_contact_phone,b.guest_contact_email,b.guest_contact_created_at)
 IS DISTINCT FROM ROW(c.id,c.full_name,c.phone,c.email,c.created_at))
 THEN RAISE EXCEPTION 'Guest contact backfill mismatch'; END IF;
END $$;
CREATE UNIQUE INDEX bookings_guest_contact_id_key ON public.bookings(guest_contact_id);
CREATE INDEX bookings_guest_contact_phone_idx ON public.bookings(guest_contact_phone);
ALTER TABLE public.bookings ADD CONSTRAINT booking_guest_contact_complete CHECK (
 (guest_contact_id IS NULL AND guest_contact_full_name IS NULL AND guest_contact_phone IS NULL AND guest_contact_email IS NULL AND guest_contact_created_at IS NULL)
 OR (guest_contact_id IS NOT NULL AND guest_contact_full_name IS NOT NULL AND guest_contact_created_at IS NOT NULL));
DROP TABLE public.booking_contacts RESTRICT;
''']
(out/'retired-contact.sql').write_text('\n'.join(sql),encoding='utf-8')
print('Removed eight retired declarations and merged BookingContact; prepared SQL for 55 retired tables plus contact.')
