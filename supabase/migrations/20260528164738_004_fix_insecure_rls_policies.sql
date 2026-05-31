/*
  # Fix Insecure RLS Policies

  1. Security Issue
    - Existing policies use `USING (true)` and `WITH CHECK (true)` 
    - This allows ALL authenticated users to access ALL data
    - Effectively bypasses row-level security completely

  2. Fix Applied
    - Drop all insecure "Authenticated users can manage *" policies
    - Keep only the secure policies that check auth.uid() = user_id
    - Ensure all tables have proper user isolation

  3. Tables Fixed
    - ai_actions
    - contacts  
    - conversations
    - messages
    - negotiations
    - websites
*/

-- Drop insecure policies from ai_actions
DROP POLICY IF EXISTS "Authenticated users can manage ai_actions" ON ai_actions;

-- Drop insecure policies from contacts
DROP POLICY IF EXISTS "Authenticated users can manage contacts" ON contacts;

-- Drop insecure policies from conversations
DROP POLICY IF EXISTS "Authenticated users can manage conversations" ON conversations;

-- Drop insecure policies from messages
DROP POLICY IF EXISTS "Authenticated users can manage messages" ON messages;

-- Drop insecure policies from negotiations
DROP POLICY IF EXISTS "Authenticated users can manage negotiations" ON negotiations;

-- Drop insecure policies from websites
DROP POLICY IF EXISTS "Authenticated users can manage websites" ON websites;

-- Verify RLS is enabled (should already be enabled)
ALTER TABLE ai_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE negotiations ENABLE ROW LEVEL SECURITY;
ALTER TABLE websites ENABLE ROW LEVEL SECURITY;

-- Recreate secure policies for ai_actions (if they don't exist)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_actions' AND policyname = 'Users can view own ai_actions') THEN
    CREATE POLICY "Users can view own ai_actions" ON ai_actions FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_actions' AND policyname = 'Users can insert own ai_actions') THEN
    CREATE POLICY "Users can insert own ai_actions" ON ai_actions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_actions' AND policyname = 'Users can update own ai_actions') THEN
    CREATE POLICY "Users can update own ai_actions" ON ai_actions FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_actions' AND policyname = 'Users can delete own ai_actions') THEN
    CREATE POLICY "Users can delete own ai_actions" ON ai_actions FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- Recreate secure policies for contacts
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'contacts' AND policyname = 'Users can view own contacts') THEN
    CREATE POLICY "Users can view own contacts" ON contacts FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'contacts' AND policyname = 'Users can insert own contacts') THEN
    CREATE POLICY "Users can insert own contacts" ON contacts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'contacts' AND policyname = 'Users can update own contacts') THEN
    CREATE POLICY "Users can update own contacts" ON contacts FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'contacts' AND policyname = 'Users can delete own contacts') THEN
    CREATE POLICY "Users can delete own contacts" ON contacts FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- Recreate secure policies for conversations
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'conversations' AND policyname = 'Users can view own conversations') THEN
    CREATE POLICY "Users can view own conversations" ON conversations FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'conversations' AND policyname = 'Users can insert own conversations') THEN
    CREATE POLICY "Users can insert own conversations" ON conversations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'conversations' AND policyname = 'Users can update own conversations') THEN
    CREATE POLICY "Users can update own conversations" ON conversations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'conversations' AND policyname = 'Users can delete own conversations') THEN
    CREATE POLICY "Users can delete own conversations" ON conversations FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- Recreate secure policies for messages
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'messages' AND policyname = 'Users can view own messages') THEN
    CREATE POLICY "Users can view own messages" ON messages FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'messages' AND policyname = 'Users can insert own messages') THEN
    CREATE POLICY "Users can insert own messages" ON messages FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'messages' AND policyname = 'Users can update own messages') THEN
    CREATE POLICY "Users can update own messages" ON messages FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'messages' AND policyname = 'Users can delete own messages') THEN
    CREATE POLICY "Users can delete own messages" ON messages FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- Recreate secure policies for negotiations
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'negotiations' AND policyname = 'Users can view own negotiations') THEN
    CREATE POLICY "Users can view own negotiations" ON negotiations FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'negotiations' AND policyname = 'Users can insert own negotiations') THEN
    CREATE POLICY "Users can insert own negotiations" ON negotiations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'negotiations' AND policyname = 'Users can update own negotiations') THEN
    CREATE POLICY "Users can update own negotiations" ON negotiations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'negotiations' AND policyname = 'Users can delete own negotiations') THEN
    CREATE POLICY "Users can delete own negotiations" ON negotiations FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;

-- Recreate secure policies for websites
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'websites' AND policyname = 'Users can view own websites') THEN
    CREATE POLICY "Users can view own websites" ON websites FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'websites' AND policyname = 'Users can insert own websites') THEN
    CREATE POLICY "Users can insert own websites" ON websites FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'websites' AND policyname = 'Users can update own websites') THEN
    CREATE POLICY "Users can update own websites" ON websites FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'websites' AND policyname = 'Users can delete own websites') THEN
    CREATE POLICY "Users can delete own websites" ON websites FOR DELETE TO authenticated USING (auth.uid() = user_id);
  END IF;
END $$;
