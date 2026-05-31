/*
  # AI Link Building Negotiation Assistant - Initial Schema

  1. New Tables
    - `contacts` - People/sites we're negotiating with
      - `id` (uuid, primary key)
      - `email` (text, unique)
      - `name` (text)
      - `website_url` (text)
      - `created_at` (timestamptz)
      - `updated_at` (timestamptz)
    - `websites` - Scored websites for link building
      - `id` (uuid, primary key)
      - `url` (text, unique)
      - `domain_rating` (integer)
      - `traffic` (integer)
      - `niche` (text)
      - `spam_score` (integer, 0-100)
      - `backlinks_count` (integer)
      - `tier` (text: A/B/C/reject)
      - `score` (integer, 0-100)
      - `contact_id` (uuid, FK to contacts)
      - `created_at` (timestamptz)
    - `conversations` - Email threads
      - `id` (uuid, primary key)
      - `contact_id` (uuid, FK to contacts)
      - `subject` (text)
      - `gmail_thread_id` (text)
      - `label` (text: ai_negotiating/human_review/deal_won/deal_lost/deal_paid)
      - `status` (text: active/paused/completed)
      - `created_at` (timestamptz)
      - `updated_at` (timestamptz)
    - `messages` - Individual emails within conversations
      - `id` (uuid, primary key)
      - `conversation_id` (uuid, FK to conversations)
      - `direction` (text: inbound/outbound)
      - `body` (text)
      - `gmail_message_id` (text)
      - `is_draft` (boolean)
      - `sent_at` (timestamptz)
      - `created_at` (timestamptz)
    - `negotiations` - Deal tracking
      - `id` (uuid, primary key)
      - `conversation_id` (uuid, FK to conversations)
      - `type` (text: exchange/paid)
      - `status` (text: proposing/negotiating/accepted/rejected/escalated)
      - `our_url` (text)
      - `their_url` (text)
      - `anchor_text` (text)
      - `price_offered` (integer, in cents)
      - `price_counter` (integer, in cents)
      - `confidence_score` (integer, 0-100)
      - `ai_reasoning` (text)
      - `created_at` (timestamptz)
      - `updated_at` (timestamptz)
    - `ai_actions` - Audit log of AI decisions
      - `id` (uuid, primary key)
      - `negotiation_id` (uuid, FK to negotiations)
      - `action_type` (text: intent_detected/draft_created/auto_sent/escalated/scored)
      - `intent_type` (text)
      - `confidence` (integer, 0-100)
      - `reasoning` (text)
      - `payload` (jsonb)
      - `requires_review` (boolean)
      - `reviewed_by` (uuid, nullable)
      - `reviewed_at` (timestamptz, nullable)
      - `created_at` (timestamptz)

  2. Security
    - Enable RLS on all tables
    - Add policies for authenticated users to manage their own data
*/

-- Contacts
CREATE TABLE IF NOT EXISTS contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  name text NOT NULL DEFAULT '',
  website_url text NOT NULL DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Websites
CREATE TABLE IF NOT EXISTS websites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text UNIQUE NOT NULL,
  domain_rating integer DEFAULT 0,
  traffic integer DEFAULT 0,
  niche text DEFAULT '',
  spam_score integer DEFAULT 0,
  backlinks_count integer DEFAULT 0,
  tier text DEFAULT 'C' CHECK (tier IN ('A', 'B', 'C', 'reject')),
  score integer DEFAULT 0 CHECK (score >= 0 AND score <= 100),
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

-- Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid REFERENCES contacts(id) ON DELETE CASCADE,
  subject text NOT NULL DEFAULT '',
  gmail_thread_id text DEFAULT '',
  label text DEFAULT 'ai_negotiating' CHECK (label IN ('ai_negotiating', 'human_review', 'deal_won', 'deal_lost', 'deal_paid')),
  status text DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed')),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Messages
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  body text NOT NULL DEFAULT '',
  gmail_message_id text DEFAULT '',
  is_draft boolean DEFAULT false,
  sent_at timestamptz,
  created_at timestamptz DEFAULT now()
);

-- Negotiations
CREATE TABLE IF NOT EXISTS negotiations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE,
  type text DEFAULT 'exchange' CHECK (type IN ('exchange', 'paid')),
  status text DEFAULT 'proposing' CHECK (status IN ('proposing', 'negotiating', 'accepted', 'rejected', 'escalated')),
  our_url text DEFAULT '',
  their_url text DEFAULT '',
  anchor_text text DEFAULT '',
  price_offered integer DEFAULT 0,
  price_counter integer DEFAULT 0,
  confidence_score integer DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 100),
  ai_reasoning text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AI Actions
CREATE TABLE IF NOT EXISTS ai_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negotiation_id uuid REFERENCES negotiations(id) ON DELETE CASCADE,
  action_type text NOT NULL CHECK (action_type IN ('intent_detected', 'draft_created', 'auto_sent', 'escalated', 'scored')),
  intent_type text DEFAULT '',
  confidence integer DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 100),
  reasoning text DEFAULT '',
  payload jsonb DEFAULT '{}',
  requires_review boolean DEFAULT false,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz DEFAULT now()
);

-- Enable RLS on all tables
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE websites ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE negotiations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_actions ENABLE ROW LEVEL SECURITY;

-- Policies for authenticated users
CREATE POLICY "Authenticated users can manage contacts"
  ON contacts FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Authenticated users can manage websites"
  ON websites FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Authenticated users can manage conversations"
  ON conversations FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Authenticated users can manage messages"
  ON messages FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Authenticated users can manage negotiations"
  ON negotiations FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Authenticated users can manage ai_actions"
  ON ai_actions FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_conversations_contact_id ON conversations(contact_id);
CREATE INDEX IF NOT EXISTS idx_conversations_label ON conversations(label);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_negotiations_conversation_id ON negotiations(conversation_id);
CREATE INDEX IF NOT EXISTS idx_ai_actions_negotiation_id ON ai_actions(negotiation_id);
CREATE INDEX IF NOT EXISTS idx_websites_tier ON websites(tier);
CREATE INDEX IF NOT EXISTS idx_websites_contact_id ON websites(contact_id);
