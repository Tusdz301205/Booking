BEGIN;
CREATE TABLE waitlist_entries (
 id uuid PRIMARY KEY, customer_id uuid NOT NULL REFERENCES customer_profiles(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 date date NOT NULL, from_minute integer NOT NULL, to_minute integer NOT NULL,
 selections jsonb NOT NULL, label text NOT NULL, key_hash varchar(64) NOT NULL, fingerprint varchar(64) NOT NULL,
 status text NOT NULL DEFAULT 'WAITING', version integer NOT NULL DEFAULT 0,
 next_scan_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz(3) NOT NULL,
 CONSTRAINT waitlist_window CHECK (from_minute>=0 AND to_minute<=1440 AND from_minute<to_minute),
 CONSTRAINT waitlist_status CHECK (status IN ('WAITING','OFFERED','BOOKED','CANCELLED','EXPIRED','UNAVAILABLE')),
 CONSTRAINT waitlist_recipe CHECK (jsonb_typeof(selections)='array' AND jsonb_array_length(selections) BETWEEN 1 AND 100),
 CONSTRAINT waitlist_version CHECK (version>=0)
);
CREATE UNIQUE INDEX waitlist_entries_customer_id_key_hash_key ON waitlist_entries(customer_id,key_hash);
CREATE UNIQUE INDEX waitlist_active_request ON waitlist_entries(customer_id,fingerprint) WHERE status IN ('WAITING','OFFERED');
CREATE INDEX waitlist_entries_customer_id_created_at_idx ON waitlist_entries(customer_id,created_at);
CREATE INDEX waitlist_entries_status_next_scan_at_idx ON waitlist_entries(status,next_scan_at);
CREATE INDEX waitlist_entries_branch_id_date_created_at_idx ON waitlist_entries(branch_id,date,created_at);
CREATE TABLE waitlist_offers (
 id uuid PRIMARY KEY, entry_id uuid NOT NULL REFERENCES waitlist_entries(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 status text NOT NULL DEFAULT 'PENDING', start_at timestamptz(3) NOT NULL, end_at timestamptz(3) NOT NULL,
 expires_at timestamptz(3) NOT NULL, assignments jsonb NOT NULL,
 booking_id uuid REFERENCES bookings(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz(3) NOT NULL,
 CONSTRAINT waitlist_offer_status CHECK (status IN ('PENDING','ACCEPTED','DECLINED','EXPIRED','UNAVAILABLE','CANCELLED')),
 CONSTRAINT waitlist_offer_times CHECK (start_at<end_at AND created_at<expires_at AND expires_at<=start_at),
 CONSTRAINT waitlist_offer_booking CHECK ((status='ACCEPTED')=(booking_id IS NOT NULL)),
 CONSTRAINT waitlist_offer_assignments CHECK (jsonb_typeof(assignments)='array' AND jsonb_array_length(assignments) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX waitlist_offers_booking_id_key ON waitlist_offers(booking_id);
CREATE UNIQUE INDEX waitlist_one_pending_offer ON waitlist_offers(entry_id) WHERE status='PENDING';
CREATE INDEX waitlist_offers_entry_id_created_at_idx ON waitlist_offers(entry_id,created_at);
CREATE INDEX waitlist_offers_status_expires_at_idx ON waitlist_offers(status,expires_at);
COMMIT;
