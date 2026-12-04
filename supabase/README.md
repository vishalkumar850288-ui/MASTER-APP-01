# Supabase backend

Project linked for development: `zpmujiezbqbzxlpbgnhh` (`master-app`, ap-south-1).

The existing database has legacy tables and security-definer RPCs. It has been inspected but not destructively changed. Before new app integration, review and harden existing RPC grants, admin role authorization, key-redemption semantics, RLS, storage policies, and the active-access/key-record separation.

Never put a Supabase service-role key or provider secret in a client app. Use the publishable key in clients and Edge Functions for privileged operations.

No schema migration has been applied as part of this starter commit.