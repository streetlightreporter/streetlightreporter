-- ============================================================================
-- STREETLIGHT REPORTER - SUPABASE SQL SETUP
-- ============================================================================
-- Paste this entire file into your Supabase Dashboard -> SQL Editor -> New Query
-- and click "Run".
-- ============================================================================

-- 1. Create the "reports" table
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_name TEXT,
  mobile_number TEXT NOT NULL,
  fault_type TEXT NOT NULL,
  landmark TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  photo_url TEXT,
  status TEXT NOT NULL DEFAULT 'Reported'
    CHECK (status IN ('Reported', 'In Progress', 'Fixed')),
  confirmations INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Enable Row-Level Security (RLS) on "reports"
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- Allow anyone (anonymous visitors + admins) to read all reports
CREATE POLICY "Anyone can view reports"
  ON public.reports
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Allow anyone (anonymous visitors) to submit a new report
CREATE POLICY "Anyone can submit a report"
  ON public.reports
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- Allow only logged-in admins to update report status or details
CREATE POLICY "Only admins can update reports"
  ON public.reports
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Allow only logged-in admins to delete reports
CREATE POLICY "Only admins can delete reports"
  ON public.reports
  FOR DELETE
  TO authenticated
  USING (true);

-- 3. Safe helper function so anonymous citizens can increment "confirmations"
--    without being able to change the report's "status"
CREATE OR REPLACE FUNCTION public.increment_confirmations(report_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  new_count INTEGER;
BEGIN
  UPDATE public.reports
  SET confirmations = confirmations + 1
  WHERE id = report_id
  RETURNING confirmations INTO new_count;

  RETURN new_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_confirmations(UUID) TO anon, authenticated;

-- 4. Create the public storage bucket "streetlight-photos"
INSERT INTO storage.buckets (id, name, public)
VALUES ('streetlight-photos', 'streetlight-photos', true)
ON CONFLICT (id) DO NOTHING;

-- Allow anyone to view/download photos from "streetlight-photos"
CREATE POLICY "Public read access for streetlight photos"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'streetlight-photos');

-- Allow anyone (anonymous citizens) to upload photos to "streetlight-photos"
CREATE POLICY "Anyone can upload streetlight photos"
  ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'streetlight-photos');
