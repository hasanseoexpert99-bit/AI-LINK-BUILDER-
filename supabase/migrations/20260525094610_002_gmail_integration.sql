/*
  # Gmail Integration Tables

  1. New Tables
    - `gmail_connections` - Stores OAuth tokens for connected Gmail accounts
      - `id` (uuid, primary key)
      - `user_id` (uuid, FK to auth.users)
      - `email` (text, the Gmail address)
      - `access_token` (text, encrypted OAuth access token)
      - `refresh_token` (text, encrypted OAuth refresh token)
      - `token_expiry` (timestamptz, when access token expires)
      - `scope` (text, granted OAuth scopes)
      - `is_active` (boolean, whether sync is active)
      - `last_sync_at` (timestamptz, last successful sync time)
      - `last_history_id` (text, Gmail history ID for incremental sync)
      - `created_at` (timestamptz)
      - `updated_at` (timestamptz)
    - `sync_logs` - Audit trail for email sync operations
      - `id` (uuid, primary key)
      - `gmail_connection_id` (uuid, FK to gmail_connections)
      - `status` (text: success/partial/failed)
      - `messages_processed` (integer)
      - `messages_added` (integer)
      - `error_message` (text, nullable)
      - `started_at` (timestamptz)
      - `completed_at` (timestamptz, nullable)
    - `email_templates` - Reusable reply templates
      - `id` (uuid, primary key)
      - `user_id` (uuid, FK to auth.users)
      - `name` (text)
      - `type` (text: exchange_offer/paid_offer/counter_offer/follow_up/rejection)
      - `subject_template` (text)
      - `body_template` (text)
      - `is_default` (boolean)
      - `created_at` (timestamptz)
      - `updated_at` (timestamptz)

  2. Security
    - Enable RLS on all tables
    - Users can only manage their own Gmail connections and templates
    - Sync logs are read-only for the connection owner
*/

-- Gmail Connections
CREATE TABLE IF NOT EXISTS gmail_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  email text NOT NULL,
  access_token text NOT NULL DEFAULT '',
  refresh_token text NOT NULL DEFAULT '',
  token_expiry timestamptz,
  scope text DEFAULT '',
  is_active boolean DEFAULT true,
  last_sync_at timestamptz,
  last_history_id text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(user_id, email)
);

-- Sync Logs
CREATE TABLE IF NOT EXISTS sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gmail_connection_id uuid REFERENCES gmail_connections(id) ON DELETE CASCADE NOT NULL,
  status text NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'partial', 'failed')),
  messages_processed integer DEFAULT 0,
  messages_added integer DEFAULT 0,
  error_message text,
  started_at timestamptz DEFAULT now(),
  completed_at timestamptz
);

-- Email Templates
CREATE TABLE IF NOT EXISTS email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name text NOT NULL,
  type text NOT NULL DEFAULT 'exchange_offer' CHECK (type IN ('exchange_offer', 'paid_offer', 'counter_offer', 'follow_up', 'rejection')),
  subject_template text DEFAULT '',
  body_template text NOT NULL DEFAULT '',
  is_default boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Enable RLS
ALTER TABLE gmail_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_templates ENABLE ROW LEVEL SECURITY;

-- Policies: Users can only access their own data
CREATE POLICY "Users can manage own gmail connections"
  ON gmail_connections FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can read own sync logs"
  ON sync_logs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM gmail_connections
      WHERE gmail_connections.id = sync_logs.gmail_connection_id
      AND gmail_connections.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can manage own email templates"
  ON email_templates FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_gmail_connections_user_id ON gmail_connections(user_id);
CREATE INDEX IF NOT EXISTS idx_sync_logs_connection_id ON sync_logs(gmail_connection_id);
CREATE INDEX IF NOT EXISTS idx_email_templates_user_id ON email_templates(user_id);
CREATE INDEX IF NOT EXISTS idx_email_templates_type ON email_templates(type);
